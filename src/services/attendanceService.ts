// src/services/attendanceService.ts
// Presensi disimpan di koleksi attendances Firestore dengan id {sessionId}_{uid},
// sehingga satu praktikan hanya bisa punya satu presensi per sesi.
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  where,
} from '@react-native-firebase/firestore';
import { db } from '../config/firebase';
import { Attendance, AttendanceResult, COLLECTIONS, Fine, Lab, Session, User } from '../types';
import { Coordinate, distanceMeters, isWithinRadius } from '../utils/geo';
import {
  buildFinePayload,
  calculateLateness,
  fineDocId,
} from './denda/billingService';
import { isLabUsable } from './labService';

export type Praktikan = { id: string; nama: string; nim: string };
export type Unsubscribe = () => void;

export const attendanceId = (sessionId: string, uid: string) => `${sessionId}_${uid}`;

type Snapshot = { docs: { id: string; data: () => unknown }[] };

function toAttendances(snapshot: Snapshot): Attendance[] {
  return snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Attendance, 'id'>) }));
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

// Kesalahan aturan presensi yang sudah punya pesan sendiri di PresensiScreen.
class AttendanceRuleError extends Error {
  constructor(public reason: 'SESI_BELUM_DIBUKA' | 'SESI_DITUTUP' | 'SUDAH_PRESENSI' | 'SUDAH_IZIN') {
    super(reason);
  }
}

async function hasApprovedPermission(sessionId: string, praktikanId: string): Promise<boolean> {
  const snapshot = await getDocs(
    query(collection(db, COLLECTIONS.permissions), where('praktikanId', '==', praktikanId)),
  );
  return snapshot.docs.some((d) => {
    const data = d.data() as { sessionId?: string; status?: string };
    return data.sessionId === sessionId && data.status === 'DITERIMA';
  });
}

export async function submitAttendance(
  session: Session,
  user: Praktikan,
  catatan: string,
  lab: Lab | null,
  coords: Coordinate,
  kode: string, // kode dari qr asprak, dicocokkan rules dengan sessionSecrets/{sessionId}
): Promise<AttendanceResult> {
  if (!kode) throw new Error('Kode QR kosong. Pindai QR presensi dari Asprak.');
  // Lokasi divalidasi SEBELUM menulis ke Firestore, jadi presensi di luar
  // radius atau tanpa lab acuan tidak pernah tercatat sebagai kehadiran berhasil.
  if (!lab || !isLabUsable(lab)) {
    return { ok: false, reason: 'LOKASI_TIDAK_VALID' };
  }
  const labCoord = { latitude: lab.latitude, longitude: lab.longitude };
  const jarak = distanceMeters(coords, labCoord);
  if (!isWithinRadius(coords, labCoord, lab.radius)) {
    return { ok: false, reason: 'LUAR_RADIUS' };
  }

  // Izin yang sudah diterima Asprak menjaga status tetap "tidak hadir dengan izin"
  // dan bebas denda, tanpa mengubah status kehadiran menjadi hadir.
  if (await hasApprovedPermission(session.id, user.id)) {
    return { ok: false, reason: 'SUDAH_IZIN' };
  }

  const id = attendanceId(session.id, user.id);
  const fineId = fineDocId(session.id, user.id);
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();

  try {
    // Semua bacaan (sesi, presensi, denda, lab terbaru) dilakukan di dalam satu
    // transaksi agar status sesi, presensi ganda, keterlambatan, dan tagihan denda
    // konsisten secara atomik.
    let savedRecord: Attendance | null = null;
    let savedFine: Fine | null = null;

    await runTransaction(db, async (transaction) => {
      const sessionRef = doc(db, COLLECTIONS.sessions, session.id);
      const attendanceRef = doc(db, COLLECTIONS.attendances, id);
      const fineRef = doc(db, COLLECTIONS.fines, fineId);

      const sessionSnap = await transaction.get(sessionRef);
      const liveSession = sessionSnap.exists()
        ? ({ ...session, ...(sessionSnap.data() as Partial<Session>) } as Session)
        : null;
      const status = liveSession?.status ?? 'DITUTUP';
      if (status === 'BELUM_DIBUKA') throw new AttendanceRuleError('SESI_BELUM_DIBUKA');
      if (status === 'DITUTUP') throw new AttendanceRuleError('SESI_DITUTUP');

      const existingAttendance = await transaction.get(attendanceRef);
      if (existingAttendance.exists()) throw new AttendanceRuleError('SUDAH_PRESENSI');

      const existingFine = await transaction.get(fineRef);
      const targetLabId = liveSession?.labId || lab.id;
      const labSnap = targetLabId
        ? await transaction.get(doc(db, COLLECTIONS.labs, targetLabId))
        : null;
      const freshLab: Lab = labSnap && labSnap.exists()
        ? ({ ...lab, ...(labSnap.data() as Partial<Lab>), id: labSnap.id } as Lab)
        : lab;

      const lateness = calculateLateness({
        tanggal: liveSession?.tanggal ?? session.tanggal,
        jamMulai: liveSession?.jamMulai ?? session.jamMulai,
        lab: freshLab,
        checkInTime: nowDate,
      });

      const recordData: Omit<Attendance, 'id'> = {
        sessionId: session.id,
        praktikanId: user.id,
        nama: user.nama,
        nim: user.nim,
        waktu: nowIso,
        catatan,
        jarakMeter: Math.round(jarak),
        terlambat: lateness.isLate,
        menitTerlambat: lateness.menitTerlambat,
      };
      // kode disimpan di dokumen presensi supaya rules bisa mencocokkannya dengan sessionSecrets
      transaction.set(attendanceRef, { ...recordData, kode });
      savedRecord = { id, ...recordData };

      if (lateness.isLate && !existingFine.exists()) {
        const fineBuilt = buildFinePayload({
          session: liveSession ?? session,
          user,
          attendanceId: id,
          menitTerlambat: lateness.menitTerlambat,
          createdAtIso: nowIso,
        });
        transaction.set(fineRef, fineBuilt.data);
        savedFine = { id: fineBuilt.id, ...fineBuilt.data };
      }
    });

    return { ok: true, record: savedRecord!, fine: savedFine };
  } catch (error) {
    if (error instanceof AttendanceRuleError) return { ok: false, reason: error.reason };
    throw error;
  }
}

// Daftar hadir satu sesi untuk asisten, realtime (urut dari yang paling awal hadir).
export const subscribeAttendanceBySession = (
  sessionId: string,
  onData: (rows: Attendance[]) => void,
  onError: (e: Error) => void,
): Unsubscribe =>
  onSnapshot(
    query(collection(db, COLLECTIONS.attendances), where('sessionId', '==', sessionId)),
    (snapshot) => onData(toAttendances(snapshot).sort((a, b) => a.waktu.localeCompare(b.waktu))),
    (error) => onError(toError(error)),
  );

// Semua presensi, khusus asisten (rules mengizinkan asisten membaca semua).
// Dipakai halaman Rekap Hadir untuk menghitung jumlah hadir per sesi.
export const subscribeAllAttendances = (
  onData: (rows: Attendance[]) => void,
  onError: (e: Error) => void,
): Unsubscribe =>
  onSnapshot(
    collection(db, COLLECTIONS.attendances),
    (snapshot) => onData(toAttendances(snapshot)),
    (error) => onError(toError(error)),
  );

// Riwayat presensi milik praktikan, realtime (terbaru di atas).
// Filter praktikanId wajib: rules menolak praktikan membaca presensi orang lain.
export const subscribeAttendanceByPraktikan = (
  uid: string,
  onData: (rows: Attendance[]) => void,
  onError: (e: Error) => void,
): Unsubscribe =>
  onSnapshot(
    query(collection(db, COLLECTIONS.attendances), where('praktikanId', '==', uid)),
    (snapshot) => onData(toAttendances(snapshot).sort((a, b) => b.waktu.localeCompare(a.waktu))),
    (error) => onError(toError(error)),
  );

// Daftar praktikan yang terdaftar pada sesi, diambil dari profil di koleksi users.
export async function fetchRoster(session: Session): Promise<Praktikan[]> {
  const uids = session.enrolledStudents ?? [];
  const profiles = await Promise.all(
    uids.map(async (uid) => {
      const snapshot = await getDoc(doc(db, COLLECTIONS.users, uid));
      if (!snapshot.exists()) return null;
      const data = snapshot.data() as Omit<User, 'id'>;
      return { id: snapshot.id, nama: data.nama, nim: data.nim };
    }),
  );
  return profiles
    .filter((p): p is Praktikan => p !== null)
    .sort((a, b) => a.nama.localeCompare(b.nama));
}
