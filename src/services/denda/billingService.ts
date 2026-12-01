// src/services/denda/billingService.ts
// Layanan tagihan denda keterlambatan (Sprint 4 - Programmer 2).
// - Menghitung keterlambatan terhadap jamMulai + toleransiMenit lab (konfigurasi Aslab).
// - Membuat tagihan denda tetap di koleksi `fines` dengan id `{sessionId}_{praktikanId}`
//   agar satu kejadian terlambat hanya menghasilkan tepat satu tagihan.
// - Pembayaran denda dikelola Programmer 3 via Midtrans dan tidak pernah mengubah data presensi.
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from '@react-native-firebase/firestore';
import { db } from '../../config/firebase';
import { COLLECTIONS, Fine, FineStatus } from '../../types';
import {
  buildFinePayload,
  calculateLateness,
  DEFAULT_GRACE_MINUTES,
  fineDocId,
  FIXED_FINE_NOMINAL,
  getLabGraceMinutes,
  LatenessResult,
  parseSessionStartLocal,
} from './dendaCore';

export {
  buildFinePayload,
  calculateLateness,
  DEFAULT_GRACE_MINUTES,
  fineDocId,
  FIXED_FINE_NOMINAL,
  getLabGraceMinutes,
  parseSessionStartLocal,
};
export type { LatenessResult };

export type Unsubscribe = () => void;

type Snapshot = { docs: { id: string; data: () => unknown }[] };

function toFine(id: string, raw: unknown): Fine {
  const d = (raw ?? {}) as Record<string, unknown>;
  return {
    id,
    praktikanId: String(d.praktikanId ?? ''),
    nama: String(d.nama ?? ''),
    nim: String(d.nim ?? ''),
    sessionId: String(d.sessionId ?? ''),
    attendanceId: String(d.attendanceId ?? id),
    praktikum: String(d.praktikum ?? ''),
    pertemuan: Number(d.pertemuan ?? 1),
    nominal: Number(d.nominal ?? FIXED_FINE_NOMINAL),
    menitTerlambat: Number(d.menitTerlambat ?? 0),
    status: (d.status as FineStatus) || 'BELUM_DIBAYAR',
    dibuatPada: String(d.dibuatPada ?? ''),
    dibayarPada: d.dibayarPada ? String(d.dibayarPada) : null,
    paymentOrderId: d.paymentOrderId ? String(d.paymentOrderId) : null,
  };
}

function toFines(snapshot: Snapshot): Fine[] {
  return snapshot.docs
    .map((d) => toFine(d.id, d.data()))
    .sort((a, b) => b.dibuatPada.localeCompare(a.dibuatPada));
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export function formatRupiah(nominal: number): string {
  return `Rp${Math.round(Number(nominal) || 0).toLocaleString('id-ID')}`;
}

export function fineStatusLabel(status: FineStatus): string {
  switch (status) {
    case 'LUNAS':
      return 'Lunas';
    case 'MENUNGGU_PEMBAYARAN':
      return 'Menunggu bayar';
    default:
      return 'Belum dibayar';
  }
}

// Tagihan denda pada satu sesi (untuk tampilan Asprak di Detail Sesi & Kontrol Sesi).
export function listenFinesBySession(
  sessionId: string,
  onData: (fines: Fine[]) => void,
  onError?: (e: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, COLLECTIONS.fines), where('sessionId', '==', sessionId)),
    (snapshot) => onData(toFines(snapshot)),
    (error) => onError?.(toError(error)),
  );
}

// Semua tagihan denda milik satu praktikan (query aman dengan rules praktikan).
export function listenFinesByPraktikan(
  praktikanId: string,
  onData: (fines: Fine[]) => void,
  onError?: (e: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, COLLECTIONS.fines), where('praktikanId', '==', praktikanId)),
    (snapshot) => onData(toFines(snapshot)),
    (error) => onError?.(toError(error)),
  );
}

// Semua tagihan denda (khusus staf / Asprak).
export function listenAllFines(
  onData: (fines: Fine[]) => void,
  onError?: (e: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, COLLECTIONS.fines),
    (snapshot) => onData(toFines(snapshot)),
    (error) => onError?.(toError(error)),
  );
}

// Jika izin diterima dan ternyata ada tagihan denda BELUM_DIBAYAR untuk sesi tersebut,
// hapus tagihan agar izin tetap bebas denda. Tidak menyentuh tagihan LUNAS atau presensi.
export async function waiveUnpaidFineForPermission(
  sessionId: string,
  praktikanId: string,
): Promise<boolean> {
  const ref = doc(db, COLLECTIONS.fines, fineDocId(sessionId, praktikanId));
  const snap = await getDoc(ref);
  if (!snap.exists()) return false;
  const data = snap.data() as Partial<Fine> | undefined;
  if (data?.status !== 'BELUM_DIBAYAR') return false;
  await deleteDoc(ref);
  return true;
}
