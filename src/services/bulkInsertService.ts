// src/services/bulkInsertService.ts
// Layanan insert massal/satuan (Sprint 4, khusus Aslab):
// unduh template, baca & validasi CSV/XLSX, simpan batch ke Firestore, dan ekspor data.
import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import { db } from '../config/firebase';
import { Lab, LabMember, LabMemberRole } from '../types';
import {
  Matrix,
  matrixToRows,
  parseCsv,
  toCsv,
  toNumber,
} from '../utils/bulkTable';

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
    hint: 'Isi data laboratorium praktikum lalu unggah atau tambah baris manual.',
    columns: [
      { key: 'mata_kuliah', label: 'Mata Kuliah', aliases: ['matakuliah', 'mk'], sample: ['Sistem Operasi', 'Jaringan Komputer'] },
      { key: 'nama_lab', label: 'Nama Lab', aliases: ['lab', 'nama'], sample: ['Lab Sistem Operasi A', 'Lab Jaringan B'] },
      { key: 'gedung', label: 'Gedung', aliases: ['lokasi', 'gedung_lokasi'], sample: ['Gedung E Lt. 3', 'Gedung E Lt. 2'] },
      { key: 'latitude', label: 'Latitude', aliases: ['lat'], sample: ['-7.0519', '-7.0521'] },
      { key: 'longitude', label: 'Longitude', aliases: ['lng', 'lon', 'long'], sample: ['110.4402', '110.4405'] },
      { key: 'radius', label: 'Radius (m)', aliases: ['radius_m'], sample: ['50', '50'] },
      { key: 'toleransi_menit', label: 'Toleransi (menit)', aliases: ['toleransi'], sample: ['15', '15'] },
      { key: 'deskripsi', label: 'Deskripsi', aliases: ['keterangan'], sample: ['Praktikum Sistem Operasi', 'Praktikum Jaringan'] },
    ],
  },
  praktikan: {
    label: 'Praktikan',
    fileBase: 'template_insert_praktikan',
    hint: 'Hubungkan akun praktikan ke laboratorium menggunakan NIM dan nama lab.',
    columns: [
      { key: 'nim', label: 'NIM', aliases: ['nomor_induk_mahasiswa'], sample: ['24060124140001', '24060124140002'] },
      { key: 'nama', label: 'Nama', aliases: ['nama_lengkap'], sample: ['Budi Santoso', 'Siti Aminah'] },
      { key: 'nama_lab', label: 'Nama Lab', aliases: ['lab'], sample: ['Lab Sistem Operasi A', 'Lab Sistem Operasi A'] },
      { key: 'mata_kuliah', label: 'Mata Kuliah', aliases: ['matakuliah', 'mk'], sample: ['Sistem Operasi', 'Sistem Operasi'] },
    ],
  },
  asprak: {
    label: 'Asprak',
    fileBase: 'template_insert_asprak',
    hint: 'Hubungkan akun asisten praktikum ke laboratorium menggunakan NIM dan nama lab.',
    columns: [
      { key: 'nim', label: 'NIM', aliases: ['nomor_induk_mahasiswa'], sample: ['24060122140010', '24060122140011'] },
      { key: 'nama', label: 'Nama', aliases: ['nama_lengkap'], sample: ['Andi Pratama', 'Rina Wijaya'] },
      { key: 'nama_lab', label: 'Nama Lab', aliases: ['lab'], sample: ['Lab Sistem Operasi A', 'Lab Jaringan B'] },
      { key: 'mata_kuliah', label: 'Mata Kuliah', aliases: ['matakuliah', 'mk'], sample: ['Sistem Operasi', 'Jaringan Komputer'] },
    ],
  },
};

export type LabDraft = {
  key: string;
  decision: DraftDecision;
  mataKuliah: string;
  nama: string;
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
  nim: string;
  nama: string;
  namaLab: string;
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

const resolveAsistenRole = (peran: LabMemberRole | string): string =>
  peran === 'ASPRAK' || peran === 'ASISTEN' ? 'ASISTEN' : 'PRAKTIKAN';

export function emptyLabDraft(): LabDraft {
  return {
    key: nextKey('lab'),
    decision: 'ACCEPT',
    mataKuliah: '',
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
    nim: '',
    nama: '',
    namaLab: '',
    mataKuliah: '',
  };
}

export async function loadCandidates(peran: LabMemberRole): Promise<Candidate[]> {
  const targetRole = resolveAsistenRole(peran);
  const q = query(collection(db, 'users'), where('role', '==', targetRole));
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

  const out: Record<string, string[]> = {};
  drafts.forEach((d) => {
    const errors: string[] = [];
    if (!d.mataKuliah.trim()) errors.push('Mata kuliah wajib diisi.');
    if (!d.nama.trim()) errors.push('Nama lab wajib diisi.');
    if (!d.gedung.trim()) errors.push('Gedung / lokasi wajib diisi.');

    const lat = toNumber(d.latitude);
    const lng = toNumber(d.longitude);
    const rad = toNumber(d.radius);
    const tol = toNumber(d.toleransi);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors.push('Latitude tidak valid (-90 s.d. 90).');
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors.push('Longitude tidak valid (-180 s.d. 180).');
    if (!Number.isFinite(rad) || rad <= 0) errors.push('Radius harus lebih dari 0 meter.');
    if (!Number.isFinite(tol) || tol < 0) errors.push('Toleransi harus 0 menit atau lebih.');

    const n = norm(d.nama);
    if (n && existingNames.has(n)) errors.push(`Nama lab "${d.nama}" sudah dipakai.`);
    if (n && (seenNames.get(n) ?? 0) > 1) errors.push(`Nama lab "${d.nama}" duplikat di daftar.`);

    out[d.key] = errors;
  });
  return out;
}

export function checkMemberDrafts(
  drafts: MemberDraft[],
  peran: LabMemberRole,
  ctx: { labs: Lab[]; candidates: Candidate[]; members: LabMember[] },
): Record<string, { errors: string[]; user?: Candidate; lab?: Lab }> {
  const targetRole = resolveAsistenRole(peran);

  const byNim = new Map<string, Candidate>();
  ctx.candidates.forEach((c) => {
    if (c.nim) byNim.set(norm(c.nim), c);
  });

  const byLabName = new Map<string, Lab>();
  ctx.labs.forEach((l) => {
    if (l.nama) byLabName.set(norm(l.nama), l);
  });

  const existingPairs = new Set(
    ctx.members
      .filter((m) => resolveAsistenRole(m.peran) === targetRole)
      .map((m) => `${m.uid}::${m.labId}`),
  );

  const seenPairs = new Map<string, number>();
  drafts.forEach((d) => {
    if (d.decision === 'DENY') return;
    const u = byNim.get(norm(d.nim));
    const l = byLabName.get(norm(d.namaLab));
    if (u && l) {
      const pair = `${u.uid}::${l.id}`;
      seenPairs.set(pair, (seenPairs.get(pair) ?? 0) + 1);
    }
  });

  const out: Record<string, { errors: string[]; user?: Candidate; lab?: Lab }> = {};
  drafts.forEach((d) => {
    const errors: string[] = [];
    const nimKey = norm(d.nim);
    const labKey = norm(d.namaLab);
    const user = nimKey ? byNim.get(nimKey) : undefined;
    const lab = labKey ? byLabName.get(labKey) : undefined;

    if (!nimKey) errors.push('NIM wajib diisi.');
    else if (!user) errors.push(`Akun ${targetRole === 'ASISTEN' ? 'asprak' : 'praktikan'} dengan NIM "${d.nim}" tidak ditemukan.`);

    if (!labKey) errors.push('Nama lab wajib diisi.');
    else if (!lab) errors.push(`Lab "${d.namaLab}" tidak ditemukan.`);

    if (user && lab) {
      const pair = `${user.uid}::${lab.id}`;
      if (existingPairs.has(pair)) errors.push(`Sudah terdaftar di ${lab.nama}.`);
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
        message: `Kolom tidak lengkap: ${missingColumns.join(', ')}. Gunakan template resmi.`,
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
        nama: r.nama_lab ?? '',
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
      nim: r.nim ?? '',
      nama: r.nama ?? '',
      namaLab: r.nama_lab ?? '',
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

  for (const d of valid) {
    await addDoc(collection(db, 'labs'), {
      mataKuliah: d.mataKuliah.trim(),
      nama: d.nama.trim(),
      gedung: d.gedung.trim(),
      latitude: toNumber(d.latitude),
      longitude: toNumber(d.longitude),
      radius: toNumber(d.radius),
      toleransiMenit: toNumber(d.toleransi),
      deskripsi: d.deskripsi.trim(),
      dibuatOleh: actorUid,
      dibuatPada: serverTimestamp(),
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
  const targetRole = resolveAsistenRole(peran);
  const checks = checkMemberDrafts(drafts, peran, ctx);
  const valid = drafts.filter((d) => d.decision === 'ACCEPT' && (checks[d.key]?.errors.length ?? 0) === 0);
  const skipped = drafts.length - valid.length;

  const batch = writeBatch(db);
  valid.forEach((d) => {
    const info = checks[d.key];
    if (!info?.user || !info?.lab) return;
    const ref = doc(collection(db, 'labMembers'));
    batch.set(ref, {
      labId: info.lab.id,
      uid: info.user.uid,
      nim: info.user.nim,
      nama: info.user.nama,
      peran: targetRole,
      mataKuliah: d.mataKuliah.trim() || info.lab.mataKuliah || '',
      ditambahkanOleh: actorUid,
      ditambahkanPada: serverTimestamp(),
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
//  - Tab Lab       : semua dokumen di koleksi labs.
//  - Tab Praktikan : SEMUA akun praktikan di koleksi users. Yang sudah masuk lab terisi nama_lab-nya,
//                    yang belum dibiarkan kosong supaya tinggal diisi lalu diunggah (alur "insert praktikan ke lab").
//  - Tab Asprak    : sama, untuk akun asprak.
// (Mengunggah ulang baris yang sudah ada akan ditandai "sudah terdaftar"/"sudah dipakai".)

export type ExportData = {
  labs: Lab[];
  members: LabMember[];
  accounts?: Candidate[]; // akun dari users (hasil loadCandidates) untuk tab Praktikan/Asprak
};

export function exportMatrix(mode: BulkMode, data: ExportData): Matrix {
  const header = BULK_MODES[mode].columns.map((c) => c.key);
  if (mode === 'lab') {
    return [
      header,
      ...data.labs.map((l) => [
        l.mataKuliah,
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

  const targetRole = mode === 'asprak' ? 'ASISTEN' : 'PRAKTIKAN';
  const labName = new Map(data.labs.map((l) => [l.id, l.nama]));
  const byUid = new Map<string, LabMember[]>();
  data.members
    .filter((m) => resolveAsistenRole(m.peran) === targetRole)
    .forEach((m) => byUid.set(m.uid, [...(byUid.get(m.uid) ?? []), m]));

  const rows: string[][] = [];
  (data.accounts ?? []).forEach((a) => {
    const memberships = byUid.get(a.uid);
    if (memberships?.length) {
      memberships.forEach((m) => rows.push([a.nim, a.nama, labName.get(m.labId) ?? '', m.mataKuliah]));
      byUid.delete(a.uid);
    } else {
      rows.push([a.nim, a.nama, '', '']); // belum masuk lab mana pun
    }
  });
  // Anggota yang akunnya tidak ada di daftar akun (mis. daftar akun belum termuat) tetap diikutkan.
  byUid.forEach((list) => list.forEach((m) => rows.push([m.nim, m.nama, labName.get(m.labId) ?? '', m.mataKuliah])));

  // Yang sudah punya lab di atas (per nama lab), yang belum punya lab di bawah; lalu urut nama.
  rows.sort(
    (x, y) =>
      Number(!x[2]) - Number(!y[2]) || x[2].localeCompare(y[2]) || x[1].localeCompare(y[1]),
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