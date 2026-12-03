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
  terlambat?: boolean;
  menitTerlambat?: number;
};

export type AttendanceResult =
  | { ok: true; record: Attendance; fine?: Fine | null }
  | {
      ok: false;
      reason:
        | 'SESI_BELUM_DIBUKA'
        | 'SESI_DITUTUP'
        | 'SUDAH_PRESENSI'
        | 'SUDAH_IZIN'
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
// fines/{sessionId}_{uid}           -> Fine (tagihan denda; ditulis billingService P2)
// payments/{orderId}                -> Payment (transaksi Midtrans; HANYA ditulis server P3)
// config/payment                    -> PaymentConfig (URL backend; HANYA ditulis server P3)

export const COLLECTIONS = {
  users: 'users',
  sessions: 'sessions',
  attendances: 'attendances',
  permissions: 'permissions',
  reviews: 'reviews',
  labs: 'labs',
  labSchedule: 'labSchedule',
  labMembers: 'labMembers',
  fines: 'fines',
  payments: 'payments',
  config: 'config',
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
  nama: string;          // nama lokasi lab (Lab A, Lab AP, Lab B, Lab C, Lab D); sama dengan "ruang" pada sesi
  gedung: string;
  deskripsi: string;
  latitude: number;
  longitude: number;
  radius: number;
  diperbaruiOleh: string;
  diperbaruiPada: string;
  // Sprint 4 (Aslab). Lab lama belum punya field ini; labService mengisi nilai bawaan.
  mataKuliah: string;      // mata kuliah bawaan yang memakai lab ini (boleh kosong jika lab dipakai bersama)
  kelas: string;           // kelas bawaan pada lab ini, mis. "A" (tampil "Kelas A"); boleh kosong jika lab dipakai banyak kelas
  toleransiMenit: number;  // batas toleransi keterlambatan presensi, menit setelah jamMulai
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
  email: string;
  kelas: string;           // kelas anggota, mis. "A" (Kelas A..D), boleh kosong pada data lama
  mataKuliah: string;
  // Slot kelas = kelasSlot(mataKuliah, kelas), mis. "pemrograman-web--a".
  // Id dokumen = {labId}_{slot}_{uid}, jadi satu orang bisa punya banyak kelas di satu lab.
  slot: string;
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

// ===== Sprint 4: Denda & Pembayaran =====

// Status tagihan denda.
// BELUM_DIBAYAR        : dibuat P2 saat praktikan terlambat (status awal)
// MENUNGGU_PEMBAYARAN  : server P3 sudah membuat transaksi Midtrans, belum ada hasil akhir
// LUNAS                : webhook Midtrans terverifikasi settlement/capture
// Pembayaran gagal/kedaluwarsa mengembalikan status ke BELUM_DIBAYAR agar bisa dibayar ulang.
// Status tagihan TIDAK PERNAH mengubah data presensi (attendances).
export type FineStatus = 'BELUM_DIBAYAR' | 'MENUNGGU_PEMBAYARAN' | 'LUNAS';

// Tagihan denda keterlambatan. id = `${sessionId}_${praktikanId}` sehingga
// satu kejadian terlambat = satu tagihan (tidak bisa dobel).
export type Fine = {
  id: string;
  praktikanId: string;
  nama: string;
  nim: string;
  sessionId: string;
  attendanceId: string;          // = `${sessionId}_${praktikanId}` (id dokumen attendances)
  praktikum: string;             // disalin dari sesi agar riwayat tetap terbaca
  pertemuan: number;
  nominal: number;               // rupiah, bilangan bulat
  menitTerlambat: number;
  status: FineStatus;
  dibuatPada: string;            // ISO
  dibayarPada: string | null;    // ISO, diisi server saat LUNAS
  paymentOrderId: string | null; // order_id transaksi terakhir, diisi server
};

// Status transaksi yang ditampilkan di aplikasi (hasil pemetaan status Midtrans).
export type PaymentStatus = 'PENDING' | 'SUCCESS' | 'FAILED';

// Satu percobaan pembayaran di Midtrans. id = order_id (unik per percobaan).
export type Payment = {
  id: string;
  fineId: string;
  praktikanId: string;
  sessionId: string;
  praktikum: string;
  pertemuan: number;
  nominal: number;
  status: PaymentStatus;
  midtransStatus: string;        // transaction_status asli, mis. pending/settlement/expire
  paymentType: string | null;    // mis. qris, bank_transfer, gopay
  snapToken: string;
  redirectUrl: string;
  tagihanPada: string;           // ISO, salinan Fine.dibuatPada
  dibuatPada: string;            // ISO, saat transaksi dibuat
  transaksiPada: string | null;  // ISO, transaction_time dari Midtrans
  diperbaruiPada: string;        // ISO, update terakhir dari webhook
};

// Dokumen config/payment: alamat backend pembayaran yang sedang aktif.
export type PaymentConfig = {
  apiUrl: string;
  diperbaruiPada: string;
};