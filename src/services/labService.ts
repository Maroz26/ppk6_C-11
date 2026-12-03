// src/services/labService.ts
// Data laboratorium (lokasi, koordinat, radius) di koleksi Firestore "labs".
// Dipakai halaman peta (Programmer 2), validasi presensi (Programmer 1),
// dan form jadwal saat asisten memilih ruang.
import {
  addDoc,
  collection,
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
import { findKelasConflict, kelasLabel, kelasSlot, normalizeKelas } from '../utils/kelas';

export type Unsubscribe = () => void;

// Data yang diisi asisten. Pencatat perubahan diisi otomatis oleh service.
export type LabInput = {
  nama: string;
  gedung: string;
  deskripsi: string;
  latitude: number;
  longitude: number;
  radius: number; // meter
  // Sprint 4
  mataKuliah: string;
  kelas: string; // mis. "A"; kosong untuk lab lama. Kelas pada satu mata kuliah hanya boleh di satu lab.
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
    mataKuliah: input.mataKuliah.trim(),
    kelas: normalizeKelas(input.kelas),
    toleransiMenit: Math.round(input.toleransiMenit),
  };
}

// Pesan kesalahan kalau kelas pada mata kuliah itu sudah dipakai lab lain, atau null.
export function kelasConflictMessage(
  input: Pick<LabInput, 'nama' | 'mataKuliah' | 'kelas'>,
  labs: Lab[],
  editingId?: string | null,
): string | null {
  const clash = findKelasConflict(
    { id: editingId ?? undefined, mataKuliah: input.mataKuliah, kelas: input.kelas, nama: input.nama },
    labs,
  );
  return clash
    ? `${kelasLabel(input.kelas)} pada ${input.mataKuliah.trim()} sudah berada di ${clash.nama}. Satu kelas tidak boleh di dua lab.`
    : null;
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
    mataKuliah: asText(d.mataKuliah),
    kelas: normalizeKelas(d.kelas),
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

// Memindah praktikan ke lab lain. Hanya keanggotaan yang berpindah;
// sesi/jadwal tidak diubah sama sekali.
export async function moveMember(
  member: LabMember,
  targetLab: Lab,
  aslabUid: string,
): Promise<void> {
  if (member.peran !== 'PRAKTIKAN') throw new Error('Hanya praktikan yang dapat dipindahkan.');
  if (member.labId === targetLab.id) throw new Error('Praktikan sudah berada di lab tersebut.');

  // Mata kuliah tetap milik praktikan; kelas mengikuti kelas bawaan lab tujuan bila ada.
  const mataKuliah = member.mataKuliah || targetLab.mataKuliah;
  const kelas = targetLab.kelas || member.kelas;
  const slot = kelasSlot(mataKuliah, kelas);
  if (!slot) throw new Error('Mata kuliah dan kelas praktikan harus terisi sebelum dipindahkan.');

  const targetRef = doc(db, COLLECTIONS.labMembers, memberDocId(targetLab.id, slot, member.uid));
  const exists = await getDoc(targetRef);
  if (exists.exists()) {
    throw new Error(`${member.nama} sudah terdaftar di ${targetLab.nama} (${mataKuliah}, ${kelasLabel(kelas)}).`);
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, COLLECTIONS.labMembers, member.id));
  batch.set(targetRef, {
    labId: targetLab.id,
    uid: member.uid,
    peran: member.peran,
    nama: member.nama,
    nim: member.nim,
    email: member.email,
    kelas: normalizeKelas(kelas),
    mataKuliah: mataKuliah.trim(),
    slot,
    ditambahkanOleh: aslabUid,
    ditambahkanPada: new Date().toISOString(),
  });
  await batch.commit();
}

// Mengeluarkan satu anggota dari lab (mis. salah input saat bulk insert).
export async function removeMember(memberId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, COLLECTIONS.labMembers, memberId));
  await batch.commit();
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