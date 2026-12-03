// src/services/bulkInsertService.ts
// Layanan insert massal/satuan (Sprint 4, khusus Aslab):
// unduh template, baca & validasi CSV/XLSX, simpan batch ke Firestore, dan ekspor data.
import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import { db } from '../config/firebase';
import { COLLECTIONS, Lab, LabMember, LabMemberRole } from '../types';
import {
  Matrix,
  matrixToRows,
  parseCsv,
  toCsv,
  toNumber,
} from '../utils/bulkTable';
import {
  findKelasConflict,
  kelasChoices,
  kelasKey,
  kelasLabel,
  kelasSlot,
  mataKuliahKey,
  normalizeKelas,
} from '../utils/kelas';
import {
  memberDocId,
  RADIUS_MAX,
  RADIUS_MIN,
  TOLERANSI_MAX,
  TOLERANSI_MIN,
} from './labService';

export type BulkMode = 'lab' | 'praktikan' | 'asprak';
export type TemplateFormat = 'csv' | 'xlsx';
export type DraftDecision = 'ACCEPT' | 'DENY';

export type ColumnDef = {
  key: string;
  label: string;
  aliases: string[];
  sample: [string, string];
};

export const BULK_MODE_ORDER: BulkMode[] = ['lab', 'praktikan', 'asprak'];

export const BULK_MODES: Record<
  BulkMode,
  {
    label: string;
    fileBase: string;
    hint: string;
    columns: ColumnDef[];
  }
> = {
  lab: {
    label: 'Lab',
    fileBase: 'template_insert_lab',
    hint: 'Isi data lab (Lab A, Lab AP, Lab B, Lab C, Lab D). Mata kuliah dan kelas (A, B, C, D) opsional jika lab dipakai bersama.',
    columns: [
      { key: 'mata_kuliah', label: 'Mata Kuliah', aliases: ['matakuliah', 'mk'], sample: ['Pemrograman Web', 'Basis Data'] },
      { key: 'kelas', label: 'Kelas', aliases: ['nama_kelas'], sample: ['Kelas A', 'Kelas B'] },
      { key: 'nama_lokasi', label: 'Nama Lokasi', aliases: ['nama_lab', 'lab', 'nama', 'ruang'], sample: ['Lab B', 'Lab AP'] },
      { key: 'gedung', label: 'Gedung', aliases: ['gedung_lokasi'], sample: ['Departemen Informatika', 'Departemen Informatika'] },
      { key: 'latitude', label: 'Latitude', aliases: ['lat'], sample: ['-7.048303', '-7.049046'] },
      { key: 'longitude', label: 'Longitude', aliases: ['lng', 'lon', 'long'], sample: ['110.440741', '110.441702'] },
      { key: 'radius', label: 'Radius (m)', aliases: ['radius_m'], sample: ['50', '50'] },
      { key: 'toleransi_menit', label: 'Toleransi (menit)', aliases: ['toleransi'], sample: ['15', '15'] },
      { key: 'deskripsi', label: 'Deskripsi', aliases: ['keterangan'], sample: ['Praktikum Pemrograman Web', 'Praktikum Basis Data'] },
    ],
  },
  praktikan: {
    label: 'Praktikan',
    fileBase: 'template_insert_praktikan',
    hint: 'Hubungkan akun praktikan ke lab (Lab A, Lab AP, Lab B, Lab C, Lab D) dengan email, NIM, nama lokasi, dan kelas (A, B, C, D).',
    columns: [
      { key: 'email', label: 'Email', aliases: ['alamat_email', 'e_mail'], sample: ['budi@gmail.com', 'siti@gmail.com'] },
      { key: 'nama', label: 'Nama', aliases: ['nama_lengkap'], sample: ['Budi Santoso', 'Siti Aminah'] },
      { key: 'nim', label: 'NIM', aliases: ['nomor_induk_mahasiswa'], sample: ['24060124140001', '24060124140002'] },
      { key: 'nama_lokasi', label: 'Nama Lokasi', aliases: ['nama_lab', 'lab', 'ruang'], sample: ['Lab A', 'Lab AP'] },
      { key: 'kelas', label: 'Kelas', aliases: ['nama_kelas'], sample: ['Kelas A', 'Kelas B'] },
      { key: 'mata_kuliah', label: 'Mata Kuliah', aliases: ['matakuliah', 'mk'], sample: ['Pemrograman Web', 'Pemrograman Web'] },
    ],
  },
  asprak: {
    label: 'Asprak',
    fileBase: 'template_insert_asprak',
    hint: 'Hubungkan akun asisten praktikum ke lab (Lab A, Lab AP, Lab B, Lab C, Lab D) dengan email, NIM, nama lokasi, dan kelas (A, B, C, D).',
    columns: [
      { key: 'email', label: 'Email', aliases: ['alamat_email', 'e_mail'], sample: ['andi@gmail.com', 'rina@gmail.com'] },
      { key: 'nama', label: 'Nama', aliases: ['nama_lengkap'], sample: ['Andi Pratama', 'Rina Wijaya'] },
      { key: 'nim', label: 'NIM', aliases: ['nomor_induk_mahasiswa'], sample: ['24060122140010', '24060122140011'] },
      { key: 'nama_lokasi', label: 'Nama Lokasi', aliases: ['nama_lab', 'lab', 'ruang'], sample: ['Lab A', 'Lab AP'] },
      { key: 'kelas', label: 'Kelas', aliases: ['nama_kelas'], sample: ['Kelas A', 'Kelas B'] },
      { key: 'mata_kuliah', label: 'Mata Kuliah', aliases: ['matakuliah', 'mk'], sample: ['Pemrograman Web', 'Basis Data'] },
    ],
  },
};

export type LabDraft = {
  key: string;
  decision: DraftDecision;
  mataKuliah: string;
  kelas: string;
  nama: string; // nama lokasi
  gedung: string;
  latitude: string;
  longitude: string;
  radius: string;
  toleransi: string;
  deskripsi: string;
};

export type MemberDraft = {
  key: string;
  decision: DraftDecision;
  email: string;
  nim: string;
  nama: string;
  namaLokasi: string;
  kelas: string;
  mataKuliah: string;
};

export type Candidate = {
  uid: string;
  nim: string;
  nama: string;
  email: string;
};

let seq = 0;
const nextKey = (prefix: string) => `${prefix}_${Date.now()}_${++seq}`;
const norm = (s: string) => s.trim().toLowerCase();

export function emptyLabDraft(): LabDraft {
  return {
    key: nextKey('lab'),
    decision: 'ACCEPT',
    mataKuliah: '',
    kelas: '',
    nama: '',
    gedung: '',
    latitude: '',
    longitude: '',
    radius: '50',
    toleransi: '15',
    deskripsi: '',
  };
}

export function emptyMemberDraft(): MemberDraft {
  return {
    key: nextKey('mem'),
    decision: 'ACCEPT',
    email: '',
    nim: '',
    nama: '',
    namaLokasi: '',
    kelas: '',
    mataKuliah: '',
  };
}

// Di koleksi users, akun asisten memakai role: "ASISTEN", sedangkan di labMembers memakai peran: "ASPRAK".
export async function loadCandidates(peran: LabMemberRole): Promise<Candidate[]> {
  const userRoles = peran === 'ASPRAK' ? ['ASISTEN', 'ASPRAK'] : ['PRAKTIKAN'];
  const q = query(collection(db, COLLECTIONS.users), where('role', 'in', userRoles));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      uid: d.id,
      nim: String(data.nim ?? '').trim(),
      nama: String(data.nama ?? data.name ?? '').trim(),
      email: String(data.email ?? '').trim(),
    };
  });
}

export function checkLabDrafts(drafts: LabDraft[], existingLabs: Lab[]): Record<string, string[]> {
  const existingNames = new Set(existingLabs.map((l) => norm(l.nama)));
  const seenNames = new Map<string, number>();
  drafts.forEach((d) => {
    if (d.decision === 'DENY') return;
    const n = norm(d.nama);
    if (n) seenNames.set(n, (seenNames.get(n) ?? 0) + 1);
  });

  // Satu kelas pada satu mata kuliah hanya boleh di satu lokasi (lab). Hitung dulu di dalam file.
  const lokasiPerKelas = new Map<string, Set<string>>();
  drafts.forEach((d) => {
    if (d.decision === 'DENY') return;
    const mk = mataKuliahKey(d.mataKuliah);
    const kl = kelasKey(d.kelas);
    const n = norm(d.nama);
    if (!mk || !kl || !n) return;
    const pair = `${mk}::${kl}`;
    lokasiPerKelas.set(pair, (lokasiPerKelas.get(pair) ?? new Set()).add(n));
  });

  const out: Record<string, string[]> = {};
  drafts.forEach((d) => {
    const errors: string[] = [];
    if (!d.nama.trim()) errors.push('Nama lokasi wajib diisi.');
    if (!d.gedung.trim()) errors.push('Gedung / lokasi wajib diisi.');

    const lat = toNumber(d.latitude);
    const lng = toNumber(d.longitude);
    const rad = toNumber(d.radius);
    const tol = toNumber(d.toleransi);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors.push('Latitude tidak valid (-90 s.d. 90).');
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors.push('Longitude tidak valid (-180 s.d. 180).');
    if (!Number.isFinite(rad) || rad < RADIUS_MIN || rad > RADIUS_MAX) {
      errors.push(`Radius harus antara ${RADIUS_MIN} dan ${RADIUS_MAX} meter.`);
    }
    if (!Number.isFinite(tol) || tol < TOLERANSI_MIN || tol > TOLERANSI_MAX) {
      errors.push(`Toleransi harus antara ${TOLERANSI_MIN} dan ${TOLERANSI_MAX} menit.`);
    }

    const n = norm(d.nama);
    if (n && existingNames.has(n)) errors.push(`Nama lokasi "${d.nama}" sudah dipakai.`);
    if (n && (seenNames.get(n) ?? 0) > 1) errors.push(`Nama lokasi "${d.nama}" duplikat di daftar.`);

    // Cek ke Firestore: jika mata kuliah + kelas sama-sama diisi, pastikan belum dipakai di lab lain.
    const clash = findKelasConflict(
      { mataKuliah: d.mataKuliah, kelas: d.kelas, nama: d.nama },
      existingLabs,
    );
    if (clash) {
      errors.push(`${kelasLabel(d.kelas)} pada ${d.mataKuliah.trim()} sudah berada di ${clash.nama}.`);
    }
    const mk = mataKuliahKey(d.mataKuliah);
    const kl = kelasKey(d.kelas);
    if (d.decision !== 'DENY' && mk && kl && (lokasiPerKelas.get(`${mk}::${kl}`)?.size ?? 0) > 1) {
      errors.push(`${kelasLabel(d.kelas)} pada ${d.mataKuliah.trim()} muncul di lebih dari satu lokasi pada daftar.`);
    }

    out[d.key] = errors;
  });
  return out;
}

export function checkMemberDrafts(
  drafts: MemberDraft[],
  peran: LabMemberRole,
  ctx: { labs: Lab[]; candidates: Candidate[]; members: LabMember[] },
): Record<string, { errors: string[]; user?: Candidate; lab?: Lab }> {
  const byEmail = new Map<string, Candidate>();
  const byNim = new Map<string, Candidate>();
  ctx.candidates.forEach((c) => {
    if (c.email) byEmail.set(norm(c.email), c);
    if (c.nim) byNim.set(norm(c.nim), c);
  });

  const resolveUser = (d: MemberDraft): Candidate | undefined => {
    const emailKey = norm(d.email);
    const nimKey = norm(d.nim);
    const byE = emailKey ? byEmail.get(emailKey) : undefined;
    const byN = nimKey ? byNim.get(nimKey) : undefined;
    if (byE && byN && byE.uid !== byN.uid) return undefined;
    return byE ?? byN;
  };

  const byLabName = new Map<string, Lab>();
  const byKelas = new Map<string, Lab>(); // (mata kuliah, kelas) -> lab; pasangan ini unik per lab
  ctx.labs.forEach((l) => {
    if (l.nama) byLabName.set(norm(l.nama), l);
    if (l.mataKuliah && l.kelas) byKelas.set(`${mataKuliahKey(l.mataKuliah)}::${kelasKey(l.kelas)}`, l);
  });
  // Lab dicari lewat nama lokasi; kalau kosong, lewat pasangan mata kuliah + kelas.
  const resolveLab = (d: MemberDraft): Lab | undefined => {
    const lokasi = norm(d.namaLokasi);
    if (lokasi) return byLabName.get(lokasi);
    if (d.mataKuliah.trim() && normalizeKelas(d.kelas)) {
      return byKelas.get(`${mataKuliahKey(d.mataKuliah)}::${kelasKey(d.kelas)}`);
    }
    return undefined;
  };

  // Mata kuliah & kelas efektif sebuah baris: isi file, atau bawaan lab bila kosong.
  const slotOf = (d: MemberDraft, l?: Lab) =>
    kelasSlot(d.mataKuliah.trim() || l?.mataKuliah || '', normalizeKelas(d.kelas) || l?.kelas || '');

  // Keanggotaan unik per (orang, lab, mata kuliah, kelas), bukan lagi per (orang, lab).
  const existingPairs = new Set(
    ctx.members
      .filter((m) => m.peran === peran)
      .map((m) => `${m.uid}::${m.labId}::${m.slot}`),
  );

  const seenPairs = new Map<string, number>();
  drafts.forEach((d) => {
    if (d.decision === 'DENY') return;
    const u = resolveUser(d);
    const l = resolveLab(d);
    const slot = slotOf(d, l);
    if (u && l && slot) {
      const pair = `${u.uid}::${l.id}::${slot}`;
      seenPairs.set(pair, (seenPairs.get(pair) ?? 0) + 1);
    }
  });

  const roleText = peran === 'ASPRAK' ? 'asprak' : 'praktikan';
  const out: Record<string, { errors: string[]; user?: Candidate; lab?: Lab }> = {};
  drafts.forEach((d) => {
    const errors: string[] = [];
    const emailKey = norm(d.email);
    const nimKey = norm(d.nim);
    const labKey = norm(d.namaLokasi);
    const hasKelasPair = !!d.mataKuliah.trim() && !!normalizeKelas(d.kelas);
    const userByEmail = emailKey ? byEmail.get(emailKey) : undefined;
    const userByNim = nimKey ? byNim.get(nimKey) : undefined;
    const user = resolveUser(d);
    const lab = resolveLab(d);

    if (!emailKey) {
      errors.push('Email wajib diisi.');
    } else if (!userByEmail) {
      if (userByNim && userByNim.email) {
        errors.push(`Email di file (${d.email}) tidak sesuai dengan email akun (${userByNim.email}).`);
      } else {
        errors.push(`Akun ${roleText} dengan email "${d.email}" tidak ditemukan.`);
      }
    }

    if (!nimKey) {
      errors.push('NIM wajib diisi.');
    } else if (!userByNim) {
      if (userByEmail && userByEmail.nim) {
        errors.push(`NIM di file (${d.nim}) tidak sesuai dengan NIM akun (${userByEmail.nim}).`);
      } else if (!userByEmail) {
        errors.push(`Akun ${roleText} dengan NIM "${d.nim}" tidak ditemukan.`);
      }
    }

    if (userByEmail && userByNim && userByEmail.uid !== userByNim.uid) {
      errors.push(`Email "${d.email}" dan NIM "${d.nim}" terdaftar pada dua akun yang berbeda.`);
    }

    if (!labKey && !hasKelasPair) errors.push('Nama lokasi wajib diisi (atau isi mata kuliah dan kelas).');
    else if (!lab && labKey) errors.push(`Lokasi "${d.namaLokasi}" tidak ditemukan.`);
    else if (!lab) errors.push(`${kelasLabel(d.kelas)} pada ${d.mataKuliah.trim()} belum terdaftar di lab mana pun.`);

    const slot = slotOf(d, lab);
    if (lab && !slot) errors.push('Mata kuliah dan kelas wajib diisi (atau atur bawaan di data lab).');
    if (user && lab && slot) {
      const pair = `${user.uid}::${lab.id}::${slot}`;
      if (existingPairs.has(pair)) errors.push(`Sudah terdaftar di ${lab.nama} untuk kelas ini.`);
      if ((seenPairs.get(pair) ?? 0) > 1) errors.push('Baris duplikat pada daftar.');
    }

    out[d.key] = { errors, user, lab };
  });
  return out;
}

export function readyKeys(
  checks: Record<string, { errors: string[] } | string[]>,
  drafts: { key: string; decision: DraftDecision }[],
): string[] {
  return drafts
    .filter((d) => {
      if (d.decision !== 'ACCEPT') return false;
      const c = checks[d.key];
      const errs = Array.isArray(c) ? c : c?.errors ?? [];
      return errs.length === 0;
    })
    .map((d) => d.key);
}

export type ParseResult =
  | { ok: true; fileName: string; drafts: (LabDraft | MemberDraft)[] }
  | { ok: false; reason: 'DIBATALKAN' | 'GAGAL'; message: string };

export async function pickAndParse(mode: BulkMode): Promise<ParseResult> {
  try {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'text/csv',
        'text/comma-separated-values',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '*/*',
      ],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.length) {
      return { ok: false, reason: 'DIBATALKAN', message: '' };
    }

    const asset = picked.assets[0];
    const file = new File(asset.uri);
    const isCsv = asset.name.toLowerCase().endsWith('.csv');

    let matrix: Matrix = [];
    if (isCsv) {
      const text = await file.text();
      matrix = parseCsv(text);
    } else {
      const base64 = await file.base64();
      const wb = XLSX.read(base64, { type: 'base64' });
      const sheetName = wb.SheetNames.includes('Data') ? 'Data' : wb.SheetNames[0];
      const sheet = wb.Sheets[sheetName];
      matrix = (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][]).map((r) =>
        r.map((cell) => String(cell ?? '')),
      );
    }

    const aliases: Record<string, string[]> = {};
    BULK_MODES[mode].columns.forEach((c) => {
      aliases[c.key] = c.aliases;
    });

    const { rows, missingColumns } = matrixToRows(matrix, aliases);
    if (missingColumns.length > 0) {
      return {
        ok: false,
        reason: 'GAGAL',
        message: `Kolom tidak lengkap: ${missingColumns.join(', ')}. Unduh dan gunakan template terbaru.`,
      };
    }
    if (rows.length === 0) {
      return {
        ok: false,
        reason: 'GAGAL',
        message: 'File tidak berisi baris data.',
      };
    }

    if (mode === 'lab') {
      const drafts: LabDraft[] = rows.map((r) => ({
        key: nextKey('lab'),
        decision: 'ACCEPT',
        mataKuliah: r.mata_kuliah ?? '',
        kelas: normalizeKelas(r.kelas),
        nama: r.nama_lokasi ?? '',
        gedung: r.gedung ?? '',
        latitude: r.latitude ?? '',
        longitude: r.longitude ?? '',
        radius: r.radius || '50',
        toleransi: r.toleransi_menit || '15',
        deskripsi: r.deskripsi ?? '',
      }));
      return { ok: true, fileName: asset.name, drafts };
    }

    const drafts: MemberDraft[] = rows.map((r) => ({
      key: nextKey('mem'),
      decision: 'ACCEPT',
      email: r.email ?? '',
      nim: r.nim ?? '',
      nama: r.nama ?? '',
      namaLokasi: r.nama_lokasi ?? '',
      kelas: normalizeKelas(r.kelas),
      mataKuliah: r.mata_kuliah ?? '',
    }));
    return { ok: true, fileName: asset.name, drafts };
  } catch (err) {
    return {
      ok: false,
      reason: 'GAGAL',
      message: err instanceof Error ? err.message : 'File gagal dibaca.',
    };
  }
}

export async function saveLabDrafts(
  drafts: LabDraft[],
  existingLabs: Lab[],
  actorUid: string,
): Promise<{ saved: number; skipped: number }> {
  const checks = checkLabDrafts(drafts, existingLabs);
  const valid = drafts.filter((d) => d.decision === 'ACCEPT' && (checks[d.key]?.length ?? 0) === 0);
  const skipped = drafts.length - valid.length;
  const now = new Date().toISOString();

  for (const d of valid) {
    await addDoc(collection(db, COLLECTIONS.labs), {
      mataKuliah: d.mataKuliah.trim(),
      kelas: normalizeKelas(d.kelas),
      nama: d.nama.trim(),
      gedung: d.gedung.trim(),
      latitude: toNumber(d.latitude),
      longitude: toNumber(d.longitude),
      radius: Math.round(toNumber(d.radius)),
      toleransiMenit: Math.round(toNumber(d.toleransi)),
      deskripsi: d.deskripsi.trim(),
      diperbaruiOleh: actorUid,
      diperbaruiPada: now,
    });
  }
  return { saved: valid.length, skipped };
}

export async function saveMemberDrafts(
  drafts: MemberDraft[],
  peran: LabMemberRole,
  ctx: { labs: Lab[]; candidates: Candidate[]; members: LabMember[] },
  actorUid: string,
): Promise<{ saved: number; skipped: number }> {
  const checks = checkMemberDrafts(drafts, peran, ctx);
  const valid = drafts.filter((d) => d.decision === 'ACCEPT' && (checks[d.key]?.errors.length ?? 0) === 0);
  const skipped = drafts.length - valid.length;
  const now = new Date().toISOString();

  const batch = writeBatch(db);
  valid.forEach((d) => {
    const info = checks[d.key];
    if (!info?.user || !info?.lab) return;
    const kelas = normalizeKelas(d.kelas) || info.lab.kelas || '';
    const mataKuliah = d.mataKuliah.trim() || info.lab.mataKuliah || '';
    const slot = kelasSlot(mataKuliah, kelas);
    if (!slot) return;
    const ref = doc(db, COLLECTIONS.labMembers, memberDocId(info.lab.id, slot, info.user.uid));
    batch.set(ref, {
      labId: info.lab.id,
      uid: info.user.uid,
      email: info.user.email || d.email.trim().toLowerCase(),
      nim: info.user.nim || d.nim.trim(),
      nama: info.user.nama || d.nama.trim(),
      peran,
      kelas,
      mataKuliah,
      slot,
      ditambahkanOleh: actorUid,
      ditambahkanPada: now,
    });
  });
  if (valid.length > 0) await batch.commit();
  return { saved: valid.length, skipped };
}

export function templateMatrix(mode: BulkMode): Matrix {
  const cols = BULK_MODES[mode].columns;
  return [
    cols.map((c) => c.key),
    cols.map((c) => c.sample[0]),
    cols.map((c) => c.sample[1]),
  ];
}

export function templateCsv(mode: BulkMode): string {
  return toCsv(templateMatrix(mode));
}

// Sheet "Data" dari matriks. Semua sel disimpan sebagai teks supaya Excel tidak mengubah
// NIM jadi 2,4E+13 dan koordinat tidak berubah format.
function dataSheet(matrix: Matrix): XLSX.WorkSheet {
  const sheet = XLSX.utils.aoa_to_sheet(matrix.map((row) => row.map((v) => String(v))));
  Object.keys(sheet).forEach((ref) => {
    if (ref.startsWith('!')) return;
    (sheet[ref] as XLSX.CellObject).t = 's';
  });
  sheet['!cols'] = matrix[0].map((_, c) => ({
    wch: Math.max(...matrix.map((row) => String(row[c] ?? '').length)) + 4,
  }));
  return sheet;
}

function templateWorkbook(mode: BulkMode): XLSX.WorkBook {
  const sheet = dataSheet(templateMatrix(mode));

  const notes = XLSX.utils.aoa_to_sheet([
    ['Petunjuk'],
    [BULK_MODES[mode].hint],
    ['Baris 2 dan 3 pada sheet "Data" hanyalah contoh. Hapus atau timpa sebelum diunggah.'],
    ['Jangan ubah nama kolom di baris pertama.'],
  ]);
  notes['!cols'] = [{ wch: 110 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Data');
  XLSX.utils.book_append_sheet(wb, notes, 'Petunjuk');
  return wb;
}

export function templateXlsxBase64(mode: BulkMode): string {
  return XLSX.write(templateWorkbook(mode), { type: 'base64', bookType: 'xlsx' }) as string;
}

const MIME = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

// Menulis file ke cache lalu membuka lembar bagikan/simpan bawaan perangkat.
async function shareFile(
  fileName: string,
  format: TemplateFormat,
  content: { csv: string; xlsxBase64: string },
): Promise<void> {
  const file = new File(Paths.cache, `${fileName}.${format}`);
  if (file.exists) file.delete();
  file.create();
  if (format === 'csv') file.write(content.csv);
  else file.write(content.xlsxBase64, { encoding: 'base64' });

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Perangkat ini tidak mendukung berbagi file.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: MIME[format],
    dialogTitle: `Simpan ${fileName}.${format}`,
    UTI: format === 'csv' ? 'public.comma-separated-values-text' : 'org.openxmlformats.spreadsheetml.sheet',
  });
}

export async function shareTemplate(mode: BulkMode, format: TemplateFormat): Promise<void> {
  await shareFile(BULK_MODES[mode].fileBase, format, {
    csv: format === 'csv' ? templateCsv(mode) : '',
    xlsxBase64: format === 'xlsx' ? templateXlsxBase64(mode) : '',
  });
}

// ===== Ekspor data yang tersimpan di Firestore =====
// Kolom sama persis dengan template, jadi hasil ekspor bisa diedit lalu diunggah lagi.

export type ExportData = {
  labs: Lab[];
  members: LabMember[];
  accounts?: Candidate[];
};

export function exportMatrix(mode: BulkMode, data: ExportData): Matrix {
  const header = BULK_MODES[mode].columns.map((c) => c.key);
  if (mode === 'lab') {
    return [
      header,
      ...data.labs.map((l) => [
        l.mataKuliah,
        kelasLabel(l.kelas),
        l.nama,
        l.gedung,
        String(l.latitude),
        String(l.longitude),
        String(l.radius),
        String(l.toleransiMenit),
        l.deskripsi,
      ]),
    ];
  }

  const peran: LabMemberRole = mode === 'asprak' ? 'ASPRAK' : 'PRAKTIKAN';
  const labName = new Map(data.labs.map((l) => [l.id, l.nama]));
  const labKelas = new Map(data.labs.map((l) => [l.id, l.kelas]));
  const memberRow = (email: string, nama: string, nim: string, m?: LabMember): string[] => [
    email,
    nama,
    nim,
    m ? labName.get(m.labId) ?? '' : '',
    m ? kelasLabel(m.kelas || labKelas.get(m.labId) || '') : '',
    m ? m.mataKuliah : '',
  ];
  const byUid = new Map<string, LabMember[]>();
  data.members
    .filter((m) => m.peran === peran)
    .forEach((m) => byUid.set(m.uid, [...(byUid.get(m.uid) ?? []), m]));

  const rows: string[][] = [];
  (data.accounts ?? []).forEach((a) => {
    const memberships = byUid.get(a.uid);
    if (memberships?.length) {
      memberships.forEach((m) => rows.push(memberRow(a.email, a.nama, a.nim, m)));
      byUid.delete(a.uid);
    } else {
      rows.push(memberRow(a.email, a.nama, a.nim));
    }
  });
  byUid.forEach((list) => list.forEach((m) => rows.push(memberRow(m.email ?? '', m.nama, m.nim, m))));

  rows.sort(
    (x, y) =>
      Number(!x[3]) - Number(!y[3]) || x[3].localeCompare(y[3]) || x[1].localeCompare(y[1]),
  );
  return [header, ...rows];
}

export function exportCount(mode: BulkMode, data: ExportData): number {
  return exportMatrix(mode, data).length - 1;
}

export function exportCsv(mode: BulkMode, data: ExportData): string {
  return toCsv(exportMatrix(mode, data));
}

export function exportXlsxBase64(mode: BulkMode, data: ExportData): string {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, dataSheet(exportMatrix(mode, data)), 'Data');
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string;
}

export async function shareExport(mode: BulkMode, format: TemplateFormat, data: ExportData): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  await shareFile(`data_${mode}_${today}`, format, {
    csv: format === 'csv' ? exportCsv(mode, data) : '',
    xlsxBase64: format === 'xlsx' ? exportXlsxBase64(mode, data) : '',
  });
}

// Daftar kelas standar (A, B, C, D) digabung dengan kelas yang sudah tersimpan di Firestore.
export function savedKelas(labs: Lab[]): string[] {
  return kelasChoices(labs);
}