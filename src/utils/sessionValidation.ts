// src/utils/sessionValidation.ts
// validasi jadwal sesi yang butuh data sesi lain: jadwal lampau, pertemuan dobel, dan bentrok.
// dipanggil dari SessionFormScreen setelah validateSession (cek format dasar di scheduleService).
import type { SessionInput } from '../services/scheduleService';
import { Session } from '../types';
import { kelasSlot } from './kelas';

type Jadwal = { tanggal: string; jamMulai: string; jamSelesai: string };

// "2026-12-03" + "08:00" -> Date lokal
export function jadwalMulai(tanggal: string, jamMulai: string): Date {
  return new Date(`${tanggal}T${jamMulai}:00`);
}

// dua rentang jam di tanggal yang sama bertabrakan kalau mulaiA < selesaiB dan mulaiB < selesaiA
// (format JJ:MM bisa dibandingkan sebagai teks). sesi yang bersambung (08:00-10:00 & 10:00-12:00) tidak bentrok.
export function jadwalBentrok(a: Jadwal, b: Jadwal): boolean {
  return a.tanggal === b.tanggal && a.jamMulai < b.jamSelesai && b.jamMulai < a.jamSelesai;
}

export function checkSessionSchedule(
  input: SessionInput,
  ctx: { sessions: Session[]; editing?: Session; now?: Date },
): string | null {
  const now = ctx.now ?? new Date();
  const editing = ctx.editing;

  // 1. jadwal lampau: sesi baru tidak boleh di masa lalu.
  //    sesi lama yang diubah tanpa mengganti tanggal/jam mulai tetap boleh disimpan (mis. hanya ganti materi).
  const jadwalBerubah = !editing || editing.tanggal !== input.tanggal || editing.jamMulai !== input.jamMulai;
  if (jadwalBerubah && jadwalMulai(input.tanggal, input.jamMulai) < now) {
    return 'Tanggal dan jam mulai sudah lewat. Pilih jadwal yang akan datang.';
  }

  const others = ctx.sessions.filter((s) => s.id !== editing?.id);
  const slot = kelasSlot(input.praktikum, input.kelas);
  const sameClass = (s: Session) => kelasSlot(s.praktikum, s.kelas) === slot;

  // 2. pertemuan dobel dalam satu kelas
  const dobel = others.find((s) => sameClass(s) && s.pertemuan === input.pertemuan);
  if (dobel) {
    return `Pertemuan ${input.pertemuan} untuk ${input.praktikum} ${input.kelas} sudah ada (${dobel.tanggal}, ${dobel.jamMulai}). Ganti nomor pertemuan.`;
  }

  // 3. bentrok jadwal: ruang yang sama atau kelas yang sama di jam yang tumpang tindih
  const bentrokRuang = others.find((s) => !!input.labId && s.labId === input.labId && jadwalBentrok(s, input));
  if (bentrokRuang) {
    return `${bentrokRuang.ruang} sudah dipakai ${bentrokRuang.praktikum} ${bentrokRuang.kelas} pada ${bentrokRuang.jamMulai}-${bentrokRuang.jamSelesai}. Pilih jam lain.`;
  }
  const bentrokKelas = others.find((s) => sameClass(s) && jadwalBentrok(s, input));
  if (bentrokKelas) {
    return `Kelas ini sudah punya sesi (pertemuan ${bentrokKelas.pertemuan}) pada ${bentrokKelas.jamMulai}-${bentrokKelas.jamSelesai} di tanggal yang sama.`;
  }

  return null;
}