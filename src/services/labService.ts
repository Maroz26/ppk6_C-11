// src/services/labService.ts
// Data laboratorium (lokasi, koordinat, radius) di koleksi Firestore "labs".
// Dipakai halaman peta (Programmer 2), validasi presensi (Programmer 1),
// dan form jadwal saat asisten memilih ruang.
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import { db } from '../config/firebase';
import { COLLECTIONS, Lab, LabMember, LabMemberRole, Session } from '../types';
import { isValidCoordinate } from '../utils/geo';
import { kelasLabel, kelasSlot, normalizeKelas } from '../utils/kelas';

export type Unsubscribe = () => void;

// Data yang diisi asisten. Pencatat perubahan diisi otomatis oleh service.
export type LabInput = {
  nama: string;
  gedung: string;
  deskripsi: string;
  latitude: number;
  longitude: number;
  radius: number; // meter
  // Sprint 4. Mata kuliah & kelas tidak lagi disimpan di lab (lihat labMembers).
  toleransiMenit: number; // menit setelah jamMulai sebelum presensi dihitung terlambat
};

// Batas radius yang diizinkan. Harus sama dengan firestore.rules.
export const RADIUS_MIN = 10;
export const RADIUS_MAX = 500;
export const RADIUS_DEFAULT = 50;

// Batas toleransi keterlambatan (menit). Harus sama dengan firestore.rules.
// Nilai ini dibaca Programmer 2 (attendanceService) untuk menghitung terlambat/denda.
export const TOLERANSI_MIN = 0;
export const TOLERANSI_MAX = 120;
export const TOLERANSI_DEFAULT = 15;

// Mengembalikan pesan kesalahan, atau null kalau semua input valid.
export function validateLab(input: LabInput): string | null {
  if (!input.nama.trim()) return 'Nama lokasi lab wajib diisi.';
  if (!input.gedung.trim()) return 'Gedung wajib diisi.';
  if (!isValidCoordinate({ latitude: input.latitude, longitude: input.longitude })) {
    return 'Koordinat tidak valid. Lintang -90 s.d. 90, bujur -180 s.d. 180.';
  }
  if (!Number.isFinite(input.radius) || input.radius < RADIUS_MIN || input.radius > RADIUS_MAX) {
    return `Radius harus antara ${RADIUS_MIN} dan ${RADIUS_MAX} meter.`;
  }
  if (
    !Number.isInteger(input.toleransiMenit) ||
    input.toleransiMenit < TOLERANSI_MIN ||
    input.toleransiMenit > TOLERANSI_MAX
  ) {
    return `Batas toleransi keterlambatan harus bilangan bulat ${TOLERANSI_MIN}-${TOLERANSI_MAX} menit.`;
  }
  return null;
}

// Dipakai juga oleh bulkInsertService supaya data bulk dan manual dibersihkan sama persis.
export function cleanLabInput(input: LabInput) {
  return {
    nama: input.nama.trim(),
    gedung: input.gedung.trim(),
    deskripsi: input.deskripsi.trim(),
    latitude: input.latitude,
    longitude: input.longitude,
    radius: Math.round(input.radius),
    toleransiMenit: Math.round(input.toleransiMenit),
  };
}

// Dokumen bisa saja diisi manual lewat Firebase Console dengan tipe yang keliru
// (misalnya angka tersimpan sebagai string). Semua field dinormalkan di sini
// supaya layar tidak crash saat memanggil .trim() atau .toFixed().
const asText = (value: unknown) => (value == null ? '' : String(value));
const asNumber = (value: unknown) =>
  typeof value === 'number' ? value : Number(String(value ?? '').trim().replace(',', '.'));

function toLab(snapshot: { id: string; data: () => unknown }): Lab {
  const d = (snapshot.data() ?? {}) as Record<string, unknown>;
  const tolerance = d.toleransiMenit == null || String(d.toleransiMenit).trim() === ''
    ? NaN
    : asNumber(d.toleransiMenit);
  return {
    id: snapshot.id,
    nama: asText(d.nama),
    gedung: asText(d.gedung),
    deskripsi: asText(d.deskripsi),
    latitude: asNumber(d.latitude),
    longitude: asNumber(d.longitude),
    radius: asNumber(d.radius),
    // Lab sprint 3 belum punya field ini -> pakai nilai bawaan, bukan NaN.
    toleransiMenit: Number.isFinite(tolerance) ? tolerance : TOLERANSI_DEFAULT,
    diperbaruiOleh: asText(d.diperbaruiOleh),
    diperbaruiPada: asText(d.diperbaruiPada),
  };
}

// true kalau koordinat dan radius lab bisa dipakai untuk peta & validasi presensi.
export function isLabUsable(lab: Lab): boolean {
  return isValidCoordinate(lab) && Number.isFinite(lab.radius) && lab.radius > 0;
}

// Semua laboratorium realtime, urut nama. Bisa dibaca semua pengguna yang login.
export function listenLabs(
  onData: (labs: Lab[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, COLLECTIONS.labs),
    (snapshot) => onData(
      snapshot.docs.map(toLab).sort((a, b) => a.nama.localeCompare(b.nama)),
    ),
    (error) => onError?.(error),
  );
}

// Satu laboratorium realtime. Mengirim null kalau sudah dihapus.
export function listenLabById(
  labId: string,
  onData: (lab: Lab | null) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, COLLECTIONS.labs, labId),
    (snapshot) => onData(snapshot.exists() ? toLab(snapshot) : null),
    (error) => onError?.(error),
  );
}

// Ambil satu laboratorium sekali baca (dipakai saat validasi presensi).
export async function getLabById(labId: string): Promise<Lab | null> {
  const snapshot = await getDoc(doc(db, COLLECTIONS.labs, labId));
  return snapshot.exists() ? toLab(snapshot) : null;
}

// Mencari laboratorium sebuah sesi. Sesi baru memakai labId;
// sesi lama (sprint 2) belum punya labId sehingga dicocokkan lewat nama ruang.
export function findLabForSession(
  session: Pick<Session, 'labId' | 'ruang'>,
  labs: Lab[],
): Lab | undefined {
  if (session.labId) {
    const byId = labs.find((lab) => lab.id === session.labId);
    if (byId) return byId;
  }
  const ruang = String(session.ruang ?? '').trim().toLowerCase();
  return labs.find((lab) => lab.nama.trim().toLowerCase() === ruang);
}

export async function createLab(input: LabInput, asistenUid: string): Promise<string> {
  const created = await addDoc(collection(db, COLLECTIONS.labs), {
    ...cleanLabInput(input),
    diperbaruiOleh: asistenUid,
    diperbaruiPada: new Date().toISOString(),
  });
  return created.id;
}

export async function updateLab(labId: string, input: LabInput, asistenUid: string): Promise<void> {
  await updateDoc(doc(db, COLLECTIONS.labs, labId), {
    ...cleanLabInput(input),
    // Data lab lama masih menyimpan mata kuliah/kelas; dibuang saat lab disimpan ulang.
    mataKuliah: deleteField(),
    kelas: deleteField(),
    diperbaruiOleh: asistenUid,
    diperbaruiPada: new Date().toISOString(),
  });
}

// Menghapus lab beserta keanggotaannya (labMembers) supaya tidak ada data yatim.
// Sesi yang memakai lab ini tidak dihapus (lihat peringatan di layar Kelola Lab).
export async function deleteLab(labId: string): Promise<void> {
  const members = await getDocs(query(collection(db, COLLECTIONS.labMembers), where('labId', '==', labId)));
  const refs = [...members.docs.map((d) => d.ref), doc(db, COLLECTIONS.labs, labId)];
  for (let i = 0; i < refs.length; i += 450) {
    const batch = writeBatch(db);
    refs.slice(i, i + 450).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

// ===== Keanggotaan lab (Sprint 4) =====

const PERAN: LabMemberRole[] = ['PRAKTIKAN', 'ASPRAK'];

// Id keanggotaan: {labId}_{slot}_{uid}. Slot = kelasSlot(mataKuliah, kelas).
// Harus sama dengan aturan /labMembers di firestore.rules.
export function memberDocId(labId: string, slot: string, uid: string) {
  return `${labId}_${slot}_${uid}`;
}

function toMember(snapshot: { id: string; data: () => unknown }): LabMember {
  const d = (snapshot.data() ?? {}) as Record<string, unknown>;
  return {
    id: snapshot.id,
    labId: asText(d.labId),
    uid: asText(d.uid),
    peran: PERAN.includes(d.peran as LabMemberRole) ? (d.peran as LabMemberRole) : 'PRAKTIKAN',
    nama: asText(d.nama),
    nim: asText(d.nim),
    email: asText(d.email),
    kelas: normalizeKelas(d.kelas),
    mataKuliah: asText(d.mataKuliah),
    // Data lama belum punya slot -> dihitung dari mata kuliah + kelas.
    slot: asText(d.slot) || kelasSlot(d.mataKuliah, d.kelas),
    ditambahkanOleh: asText(d.ditambahkanOleh),
    ditambahkanPada: asText(d.ditambahkanPada),
  };
}

// Semua anggota semua lab, realtime (dipakai Aslab untuk dashboard & kelola lab).
export function listenLabMembers(
  onData: (members: LabMember[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, COLLECTIONS.labMembers),
    (snapshot) => onData(
      snapshot.docs.map(toMember).sort((a, b) => a.nama.localeCompare(b.nama)),
    ),
    (error) => onError?.(error),
  );
}

// Lab-lab yang menjadi tanggung jawab seorang asprak (dipakai Programmer 2 untuk
// membatasi kelas/sesi Asprak). Hanya membaca dokumen miliknya sendiri, jadi lolos rules.
export function listenMemberships(
  uid: string,
  peran: LabMemberRole,
  onData: (members: LabMember[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, COLLECTIONS.labMembers),
      where('uid', '==', uid),
      where('peran', '==', peran),
    ),
    (snapshot) => onData(snapshot.docs.map(toMember)),
    (error) => onError?.(error),
  );
}

// ===== Pindah praktikan antar kelas/lab =====
// Tujuan pindah = kelas lain pada MATA KULIAH YANG SAMA (bisa di lab lain), mis.
// "Pemrograman Web Kelas A (Lab B)" -> "Pemrograman Web Kelas B (Lab C)".
export type MoveTarget = { key: string; lab: Lab; mataKuliah: string; kelas: string; slot: string };

const mkKey = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Kelas tujuan yang tersedia: dikumpulkan dari keanggotaan yang sudah ada (asprak/praktikan)
// dengan mata kuliah sama, selain kelas praktikan saat ini.
export function listMoveTargets(member: LabMember, labs: Lab[], members: LabMember[]): MoveTarget[] {
  const map = new Map<string, MoveTarget>();
  members.forEach((m) => {
    if (!m.slot || mkKey(m.mataKuliah) !== mkKey(member.mataKuliah)) return;
    if (m.labId === member.labId && m.slot === member.slot) return;
    const lab = labs.find((l) => l.id === m.labId);
    if (!lab) return;
    const key = `${m.labId}::${m.slot}`;
    if (!map.has(key)) map.set(key, { key, lab, mataKuliah: m.mataKuliah, kelas: m.kelas, slot: m.slot });
  });
  return [...map.values()].sort((a, b) => `${a.kelas} ${a.lab.nama}`.localeCompare(`${b.kelas} ${b.lab.nama}`));
}

// Sesi kelas yang BELUM DIBUKA pada (labId, slot). Sesi yang sudah dibuka/ditutup tidak
// disentuh supaya riwayat presensi dan denda tetap utuh.
async function upcomingClassSessions(labId: string, slot: string) {
  const snap = await getDocs(query(collection(db, COLLECTIONS.sessions), where('labId', '==', labId)));
  return snap.docs.filter((d: any) => {
    const s = d.data() as Session;
    return s.status === 'BELUM_DIBUKA' && kelasSlot(s.praktikum, s.kelas) === slot;
  });
}

// Menyelaraskan enrolledStudents: keluarkan uid dari sesi kelas asal, masukkan ke sesi kelas tujuan.
// Gagal sinkron tidak membatalkan perpindahan keanggotaan; jumlah sesi yang gagal dikembalikan.
export async function syncUpcomingSessions(
  uid: string,
  from: { labId: string; slot: string } | null,
  to: { labId: string; slot: string } | null,
): Promise<{ removed: number; added: number }> {
  let removed = 0;
  let added = 0;
  if (from?.slot) {
    for (const d of await upcomingClassSessions(from.labId, from.slot)) {
      if (!((d.data() as Session).enrolledStudents ?? []).includes(uid)) continue;
      await updateDoc(d.ref, { enrolledStudents: arrayRemove(uid) });
      removed += 1;
    }
  }
  if (to?.slot) {
    for (const d of await upcomingClassSessions(to.labId, to.slot)) {
      if (((d.data() as Session).enrolledStudents ?? []).includes(uid)) continue;
      await updateDoc(d.ref, { enrolledStudents: arrayUnion(uid) });
      added += 1;
    }
  }
  return { removed, added };
}

// Memindah praktikan ke kelas/lab lain. Keanggotaan berpindah, lalu sesi kelas yang
// belum dibuka ikut diselaraskan (sesi yang sudah berjalan tidak diubah).
export async function moveMember(
  member: LabMember,
  target: MoveTarget,
  aslabUid: string,
): Promise<void> {
  if (member.peran !== 'PRAKTIKAN') throw new Error('Hanya praktikan yang dapat dipindahkan.');
  if (member.labId === target.lab.id && member.slot === target.slot) {
    throw new Error('Praktikan sudah berada di kelas tersebut.');
  }

  const targetRef = doc(db, COLLECTIONS.labMembers, memberDocId(target.lab.id, target.slot, member.uid));
  const exists = await getDoc(targetRef);
  if (exists.exists()) {
    throw new Error(`${member.nama} sudah terdaftar di ${target.mataKuliah} ${kelasLabel(target.kelas)} (${target.lab.nama}).`);
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, COLLECTIONS.labMembers, member.id));
  batch.set(targetRef, {
    labId: target.lab.id,
    uid: member.uid,
    peran: member.peran,
    nama: member.nama,
    nim: member.nim,
    email: member.email,
    kelas: normalizeKelas(target.kelas),
    mataKuliah: target.mataKuliah.trim(),
    slot: target.slot,
    ditambahkanOleh: aslabUid,
    ditambahkanPada: new Date().toISOString(),
  });
  await batch.commit();
  await syncUpcomingSessions(
    member.uid,
    { labId: member.labId, slot: member.slot },
    { labId: target.lab.id, slot: target.slot },
  );
}

// Mengeluarkan satu anggota dari kelas (mis. salah input saat bulk insert).
// Praktikan juga dikeluarkan dari sesi kelas itu yang belum dibuka.
export async function removeMember(member: LabMember): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, COLLECTIONS.labMembers, member.id));
  await batch.commit();
  if (member.peran === 'PRAKTIKAN') {
    await syncUpcomingSessions(member.uid, { labId: member.labId, slot: member.slot }, null);
  }
}

// Mengubah kode error Firestore menjadi pesan yang bisa dibaca pengguna.
export function labErrorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'firestore/permission-denied':
      return 'Akses ditolak. Hanya Aslab yang dapat mengubah data laboratorium.';
    case 'firestore/unavailable':
      return 'Server tidak dapat dihubungi. Periksa koneksi internet.';
    case 'firestore/not-found':
      return 'Laboratorium tidak ditemukan. Mungkin sudah dihapus.';
    default:
      return 'Terjadi kesalahan saat mengakses data laboratorium. Coba lagi.';
  }
}