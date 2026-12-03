// src/utils/aslabDashboard.ts
// Perhitungan dashboard Aslab (fungsi murni, tanpa Firestore supaya mudah dites).
// Sumber data: labs, labMembers, labSchedule (jadwal & riwayat), dan tagihan denda.
import { Lab, LabMember, LabScheduleEntry } from '../types';
import { getLabActivity, LabActivity, toDateTime } from './labActivity';

export type Period = 'HARI' | 'MINGGU' | 'BULAN';

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'HARI', label: 'Hari ini' },
  { value: 'MINGGU', label: 'Minggu ini' },
  { value: 'BULAN', label: 'Bulan ini' },
];

export type Range = { start: Date; end: Date }; // end tidak termasuk

// Minggu dimulai hari Senin (sama seperti kalender di halaman Jadwal).
export function periodRange(period: Period, now: Date): Range {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  if (period === 'HARI') return { start: new Date(y, m, d), end: new Date(y, m, d + 1) };
  if (period === 'MINGGU') {
    const offset = (now.getDay() + 6) % 7;
    return { start: new Date(y, m, d - offset), end: new Date(y, m, d - offset + 7) };
  }
  return { start: new Date(y, m, 1), end: new Date(y, m + 1, 1) };
}

export function inRange(date: Date | null, range: Range): boolean {
  return !!date && date >= range.start && date < range.end;
}

// ===== Denda (dibaca dari koleksi tagihan milik Programmer 2) =====

export type DendaTone = 'success' | 'warning' | 'danger';

export type DendaItem = {
  id: string;
  nominal: number;
  status: string;      // teks status apa adanya dari dokumen
  praktikan: string;   // nama, atau NIM/uid kalau nama tidak ada
  labId: string | null;
  sessionId: string;
  dibuatPada: Date | null;
  // Opsional: ada di koleksi fines, dipakai untuk keterangan tambahan di dashboard.
  praktikum?: string;
  pertemuan?: number;
  menitTerlambat?: number;
};

export function dendaTone(status: string): DendaTone {
  if (/lunas|success|sukses|paid|settle|capture/i.test(status)) return 'success';
  if (/gagal|failed|fail|expire|kedaluwarsa|cancel|batal|deny/i.test(status)) return 'danger';
  return 'warning'; // belum dibayar / pending
}

export function dendaLabel(status: string): string {
  const text = status.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Tanpa status';
}

export function formatRupiah(value: number): string {
  const n = Math.round(Number.isFinite(value) ? value : 0);
  return `Rp ${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

// ===== Agregasi =====

export type LabStatusRow = {
  lab: Lab;
  activity: LabActivity;
  praktikan: number;
  asprak: number;
};

export type ScheduleRow = {
  entry: LabScheduleEntry;
  start: Date;
  end: Date;
  berlangsung: boolean;
  labNama: string;
};

export type DashboardData = {
  labCount: number;
  praktikanCount: number; // orang unik, bukan jumlah baris keanggotaan
  asprakCount: number;
  labTerpakai: number;    // lab yang sedang dipakai sekarang
  labStatus: LabStatusRow[];
  jadwal: ScheduleRow[];  // sedang berlangsung + akan datang pada periode
  riwayat: ScheduleRow[]; // sudah selesai/ditutup pada periode, terbaru dulu
  denda: { items: DendaItem[]; total: number; belumLunas: number };
};

function labNameOf(entry: LabScheduleEntry, labs: Lab[]): string {
  const byId = entry.labId ? labs.find((l) => l.id === entry.labId) : undefined;
  return byId?.nama ?? entry.ruang;
}

export function buildDashboard(input: {
  labs: Lab[];
  members: LabMember[];
  entries: LabScheduleEntry[];
  denda: DendaItem[];
  now: Date;
  period: Period;
}): DashboardData {
  const { labs, members, entries, denda, now, period } = input;
  const range = periodRange(period, now);

  const praktikanIds = new Set(members.filter((m) => m.peran === 'PRAKTIKAN').map((m) => m.uid));
  const asprakIds = new Set(members.filter((m) => m.peran === 'ASPRAK').map((m) => m.uid));

  const labStatus: LabStatusRow[] = labs.map((lab) => ({
    lab,
    activity: getLabActivity(lab, entries, now),
    // Orang unik per lab (satu orang bisa punya beberapa kelas di lab yang sama).
    praktikan: new Set(members.filter((m) => m.labId === lab.id && m.peran === 'PRAKTIKAN').map((m) => m.uid)).size,
    asprak: new Set(members.filter((m) => m.labId === lab.id && m.peran === 'ASPRAK').map((m) => m.uid)).size,
  }));

  const rows: ScheduleRow[] = [];
  entries.forEach((entry) => {
    const start = toDateTime(entry.tanggal, entry.jamMulai);
    const end = toDateTime(entry.tanggal, entry.jamSelesai);
    if (!start || !end || !inRange(start, range)) return;
    const sameDay = start.getFullYear() === now.getFullYear() && start.getMonth() === now.getMonth() && start.getDate() === now.getDate();
    const berlangsung = (start <= now && now < end) || (entry.status === 'DIBUKA' && sameDay && now < end);
    rows.push({ entry, start, end, berlangsung, labNama: labNameOf(entry, labs) });
  });

  const selesai = (r: ScheduleRow) => r.entry.status === 'DITUTUP' || r.end <= now;
  const jadwal = rows
    .filter((r) => !selesai(r) || r.berlangsung)
    .filter((r) => r.entry.status !== 'DITUTUP')
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const riwayat = rows
    .filter((r) => selesai(r) && !r.berlangsung)
    .sort((a, b) => b.start.getTime() - a.start.getTime());

  const dendaInRange = denda
    .filter((d) => inRange(d.dibuatPada, range))
    .sort((a, b) => (b.dibuatPada?.getTime() ?? 0) - (a.dibuatPada?.getTime() ?? 0));

  return {
    labCount: labs.length,
    praktikanCount: praktikanIds.size,
    asprakCount: asprakIds.size,
    labTerpakai: labStatus.filter((r) => r.activity.occupied).length,
    labStatus,
    jadwal,
    riwayat,
    denda: {
      items: dendaInRange,
      total: dendaInRange.reduce((sum, d) => sum + (Number.isFinite(d.nominal) ? d.nominal : 0), 0),
      belumLunas: dendaInRange.filter((d) => dendaTone(d.status) !== 'success').length,
    },
  };
}