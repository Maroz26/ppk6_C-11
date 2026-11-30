// src/services/dashboardService.ts
// Bacaan tambahan untuk dashboard Aslab: riwayat tagihan denda.
// Koleksi tagihan (fines) dibuat & dikelola Programmer 2 (billingService) dan Programmer 3 (webhook Midtrans).
// Di sini HANYA dibaca. Pembacaan sengaja longgar (nama field alternatif, Timestamp atau ISO)
// supaya tidak crash kalau skema final sedikit berbeda. Kalau nama koleksinya berubah,
// cukup ubah DENDA_COLLECTION di bawah.
import { collection, onSnapshot } from '@react-native-firebase/firestore';
import { db } from '../config/firebase';
import { DendaItem } from '../utils/aslabDashboard';

export const DENDA_COLLECTION = 'fines'; // sesuai koleksi di Firestore (dibuat tim Denda/Payment)

type Unsubscribe = () => void;

const text = (v: unknown) => (v == null ? '' : String(v));

function toDate(v: unknown): Date | null {
  if (!v) return null;
  if (typeof v === 'object' && typeof (v as { toDate?: () => Date }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate();
  }
  const d = new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

function first(d: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (d[k] != null && d[k] !== '') return d[k];
  return undefined;
}

function toDenda(snapshot: { id: string; data: () => unknown }): DendaItem {
  const d = (snapshot.data() ?? {}) as Record<string, unknown>;
  const nominal = Number(first(d, ['nominal', 'jumlah', 'amount', 'total']) ?? 0);
  return {
    id: snapshot.id,
    nominal: Number.isFinite(nominal) ? nominal : 0,
    status: text(first(d, ['status', 'statusPembayaran', 'paymentStatus'])),
    praktikan: text(first(d, ['praktikanNama', 'nama', 'praktikanNim', 'nim', 'praktikanId'])) || '-',
    labId: first(d, ['labId']) ? text(d.labId) : null,
    sessionId: text(first(d, ['sessionId', 'sesiId'])),
    dibuatPada: toDate(first(d, ['dibuatPada', 'createdAt', 'tanggalTagihan', 'waktu'])),
    praktikum: text(d.praktikum) || undefined,
    pertemuan: d.pertemuan != null && Number.isFinite(Number(d.pertemuan)) ? Number(d.pertemuan) : undefined,
    menitTerlambat: d.menitTerlambat != null && Number.isFinite(Number(d.menitTerlambat)) ? Number(d.menitTerlambat) : undefined,
  };
}

// Semua tagihan denda realtime. Aturan Firestore mengizinkan Aslab membaca koleksi ini.
export function listenDenda(
  onData: (items: DendaItem[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, DENDA_COLLECTION),
    (snapshot) => onData(snapshot.docs.map(toDenda)),
    (error) => onError?.(error),
  );
}