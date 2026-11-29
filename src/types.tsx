export type SessionStatus = 'BELUM_DIBUKA' | 'DIBUKA' | 'DITUTUP';

export type Session = {
  id: string;
  praktikum: string;
  kelas: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  ruang: string;
  pertemuan: number;
  materi: string;
  status: SessionStatus;
  dibukaPada: string | null;
  ditutupPada: string | null;
  dibukaOleh: string | null;
  dibuatOleh: string;
  enrolledStudents: string[];
  // Sprint 3: id dokumen di koleksi labs. Sesi lama (sprint 2) belum punya,
  // jadi dicocokkan lewat nama ruang (lihat findLabForSession di labService).
  labId?: string | null;
};

// Sprint 4: ASLAB = asisten laboratorium (kelola lab, bulk insert, dashboard).
// ASISTEN tetap dipakai sebagai asprak (asisten praktikum) yang mengajar sesi.
export type Role = 'PRAKTIKAN' | 'ASISTEN' | 'ASLAB';

export type User = {
  id: string;
  nama: string;
  nim: string;
  email: string;
  role: Role;
};

export type Attendance = {
  id: string;
  sessionId: string;
  praktikanId: string;
  nama: string;
  nim: string;
  waktu: string;
  catatan: string;
  jarakMeter: number | null; // jarak user ke lab saat presensi; null jika lab/koordinat tidak tersedia
};

export type AttendanceResult = 
  | { ok: true; record: Attendance }
  | {
      ok: false;
      reason:
        | 'SESI_BELUM_DIBUKA'
        | 'SESI_DITUTUP'
        | 'SUDAH_PRESENSI'
        | 'LUAR_RADIUS'
        | 'LOKASI_TIDAK_VALID';
    };  
// ===== Skema Firestore (Sprint 2) =====
// Semua id pengguna memakai uid dari Firebase Authentication.
// users/{uid}                       -> User (tanpa field id)
// sessions/{sessionId}              -> Session (tanpa field id)
// attendances/{sessionId}_{uid}     -> Attendance
// permissions/{permissionId}        -> Permission
// reviews/{reviewId}                -> Review
// ===== Tambahan Sprint 3 =====
// labs/{labId}                      -> Lab (lokasi & radius acuan presensi)
// labSchedule/{sessionId}           -> LabScheduleEntry (salinan jadwal tanpa data peserta)
// ===== Tambahan Sprint 4 =====
// labMembers/{labId}_{uid}          -> LabMember (praktikan & asprak yang terdaftar di sebuah lab)

export const COLLECTIONS = {
  users: 'users',
  sessions: 'sessions',
  attendances: 'attendances',
  permissions: 'permissions',
  reviews: 'reviews',
  labs: 'labs',
  labSchedule: 'labSchedule',
  labMembers: 'labMembers',
} as const;

export type PermissionStatus = 'MENUNGGU' | 'DITERIMA' | 'DITOLAK';

export type Permission = {
  id: string;
  sessionId: string;
  praktikanId: string;
  nama: string;
  nim: string;
  alasan: string;
  status: PermissionStatus;
  diajukanPada: string;
  diputuskanOleh: string | null;
  diputuskanPada: string | null;
};

export type Review = {
  id: string;
  sessionId: string;
  praktikanId: string;
  nama: string;
  nim: string;
  teks: string;
  sentimen: string;
  dibuatPada: string;
};

// Laboratorium beserta titik koordinat dan radius presensi.
// radius dalam meter; batasnya RADIUS_MIN..RADIUS_MAX di labService (sama dengan rules).
export type Lab = {
  id: string;
  nama: string;          // harus sama dengan nilai "ruang" pada sesi, mis. "Lab Komputer 1"
  gedung: string;
  deskripsi: string;
  latitude: number;
  longitude: number;
  radius: number;
  // Sprint 4 (Aslab). Lab lama belum punya dua field ini; labService mengisi nilai bawaan.
  mataKuliah: string;      // mata kuliah yang memakai lab ini (boleh kosong)
  toleransiMenit: number;  // batas toleransi keterlambatan presensi, menit setelah jamMulai
  diperbaruiOleh: string;
  diperbaruiPada: string;
};

// Keanggotaan sebuah lab (Sprint 4). Satu dokumen = satu orang di satu lab.
// Dokumen berid {labId}_{uid}. Memindah praktikan = hapus dokumen lab asal, buat dokumen lab tujuan.
// Jadwal/sesi TIDAK ikut berpindah.
export type LabMemberRole = 'PRAKTIKAN' | 'ASPRAK';

export type LabMember = {
  id: string;
  labId: string;
  uid: string;
  peran: LabMemberRole;
  nama: string;
  nim: string;
  mataKuliah: string;
  ditambahkanOleh: string;
  ditambahkanPada: string;
};

// Salinan publik jadwal sesi untuk peta laboratorium. Bisa dibaca semua pengguna,
// jadi sengaja TIDAK memuat enrolledStudents, materi, atau data pribadi lain.
// Ditulis otomatis dari perangkat asisten (useLabScheduleSync), id = id sesi.
export type LabScheduleEntry = {
  id: string;
  labId: string | null;
  ruang: string;
  praktikum: string;
  kelas: string;
  pertemuan: number;
  tanggal: string;     // YYYY-MM-DD
  jamMulai: string;    // HH:MM
  jamSelesai: string;  // HH:MM
  status: SessionStatus;
};
