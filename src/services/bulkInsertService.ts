// src/services/bulkInsertService.ts
// Sprint 4 (Aslab): tiga fitur insert massal/satuan yang terpisah.
//   1. lab        -> insert lab per mata kuliah          (koleksi labs)
//   2. praktikan  -> insert praktikan ke lab             (koleksi labMembers, peran PRAKTIKAN)
//   3. asprak     -> insert asprak ke lab                (koleksi labMembers, peran ASPRAK)
// Alur: unduh template -> isi -> unggah (CSV/XLSX) -> hasil jadi daftar "draft" yang bisa
// diedit/diterima/ditolak di layar -> baru disimpan. Insert satuan = menambah satu baris draft manual.
//
// Bagian atas file ini murni (tanpa I/O) sehingga mudah dites; bagian bawah menyentuh
// file (expo-file-system, picker, sharing) dan Firestore.
import {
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
import { Matrix, matrixToRows, parseCsv, TableRow, toCsv, toNumber } from '../utils/bulkTable';
import {
  cleanLabInput,
  LabInput,
  memberDocId,
  RADIUS_DEFAULT,
  TOLERANSI_DEFAULT,
  validateLab,
} from './labService';

// ===== Definisi tiga fitur =====

export type BulkMode = 'lab' | 'praktikan' | 'asprak';

type Column = {
  key: string;
  example: [string, string]; // isi dua baris contoh di template
  aliases: string[];         // judul kolom lain yang diterima saat membaca file
};

type ModeDef = {
  label: string;      // chip pilihan mode
  title: string;      // judul bagian pratinjau
  fileBase: string;   // nama file template (tanpa ekstensi)
  hint: string;       // petunjuk singkat di bawah tombol unduh
  columns: Column[];
};

const memberColumns: Column[] = [
  { key: 'nim', example: ['24060122140001', '24060122140002'], aliases: ['npm', 'nomor_induk'] },
  { key: 'nama', example: ['Contoh Praktikan A', 'Contoh Praktikan B'], aliases: ['nama_lengkap', 'nama_mahasiswa'] },
  { key: 'nama_lab', example: ['Lab C', 'Lab D'], aliases: ['lab', 'laboratorium', 'nama_laboratorium'] },
  { key: 'mata_kuliah', example: ['Pemrograman Web', 'Pemrograman Web'], aliases: ['matkul', 'mk', 'praktikum'] },
];

export const BULK_MODES: Record<BulkMode, ModeDef> = {
  lab: {
    label: 'Lab',
    title: 'Insert Lab per Mata Kuliah',
    fileBase: 'template_insert_lab',
    hint: 'Satu baris = satu lab. Kolom wajib: mata_kuliah, nama_lab, gedung, latitude, longitude. Radius dan toleransi boleh kosong (otomatis 50 m dan 15 menit).',
    columns: [
      { key: 'mata_kuliah', example: ['Pemrograman Web', 'Pemrograman Web'], aliases: ['matkul', 'mk', 'praktikum'] },
      { key: 'nama_lab', example: ['Lab C', 'Lab D'], aliases: ['lab', 'nama', 'laboratorium', 'nama_laboratorium'] },
      { key: 'gedung', example: ['Departemen Informatika', 'Departemen Informatika'], aliases: ['lokasi', 'gedung_lokasi'] },
      { key: 'latitude', example: ['-7.0482269', '-7.048025'], aliases: ['lat', 'lintang'] },
      { key: 'longitude', example: ['110.4408514', '110.440944'], aliases: ['lng', 'lon', 'long', 'bujur'] },
      { key: 'radius_m', example: ['50', '50'], aliases: ['radius', 'radius_presensi', 'radius_meter'] },
      { key: 'toleransi_menit', example: ['15', '15'], aliases: ['toleransi', 'batas_toleransi', 'batas_keterlambatan', 'grace_period'] },
      { key: 'deskripsi', example: ['Lantai 2', ''], aliases: ['keterangan', 'catatan'] },
    ],
  },
  praktikan: {
    label: 'Praktikan',
    title: 'Insert Praktikan ke Lab',
    fileBase: 'template_insert_praktikan',
    hint: 'Satu baris = satu praktikan di satu lab. Kolom wajib: nim dan nama_lab. Praktikan harus sudah punya akun (NIM terdaftar); nama diambil dari akun.',
    columns: memberColumns,
  },
  asprak: {
    label: 'Asprak',
    title: 'Insert Asprak ke Lab',
    fileBase: 'template_insert_asprak',
    hint: 'Satu baris = satu asprak di satu lab. Kolom wajib: nim dan nama_lab. Asprak harus sudah punya akun (NIM terdaftar); nama diambil dari akun.',
    columns: memberColumns.map((c) =>
      c.key === 'nim'
        ? { ...c, example: ['24060122140010', '24060122140011'] as [string, string] }
        : c.key === 'nama'
          ? { ...c, example: ['Contoh Asprak A', 'Contoh Asprak B'] as [string, string] }
          : c,
    ),
  },
};

export const BULK_MODE_ORDER: BulkMode[] = ['lab', 'praktikan', 'asprak'];

// ===== Draft (baris yang bisa diedit sebelum disimpan) =====

export type Decision = 'ACCEPT' | 'DENY';

export type LabDraft = {
  key: string;
  decision: Decision;
  mataKuliah: string;
  nama: string;
  gedung: string;
  deskripsi: string;
  latitude: string;
  longitude: string;
  radius: string;
  toleransi: string;
};

export type MemberDraft = {
  key: string;
  decision: Decision;
  nim: string;
  nama: string;
  namaLab: string;
  mataKuliah: string;
};

export type Draft = LabDraft | MemberDraft;

let seq = 0;
const nextKey = () => `draft-${Date.now().toString(36)}-${seq++}`;
const norm = (v: string) => String(v ?? '').trim().toLowerCase();
const blank = (v: string) => String(v ?? '').trim() === '';

export function emptyLabDraft(): LabDraft {
  return {
    key: nextKey(),
    decision: 'ACCEPT',
    mataKuliah: '',
    nama: '',
    gedung: '',
    deskripsi: '',
    latitude: '',
    longitude: '',
    radius: String(RADIUS_DEFAULT),
    toleransi: String(TOLERANSI_DEFAULT),
  };
}

export function emptyMemberDraft(): MemberDraft {
  return { key: nextKey(), decision: 'ACCEPT', nim: '', nama: '', namaLab: '', mataKuliah: '' };
}

function aliasMap(mode: BulkMode): Record<string, string[]> {
  return Object.fromEntries(BULK_MODES[mode].columns.map((c) => [c.key, c.aliases]));
}

// Baris tabel -> draft. Kolom opsional yang kosong diisi nilai bawaan;
// kolom wajib yang kosong dibiarkan kosong supaya terlihat dan bisa dilengkapi di layar.
export function draftsFromRows(mode: BulkMode, rows: TableRow[]): Draft[] {
  if (mode === 'lab') {
    return rows.map((r): LabDraft => ({
      key: nextKey(),
      decision: 'ACCEPT',
      mataKuliah: r.mata_kuliah,
      nama: r.nama_lab,
      gedung: r.gedung,
      deskripsi: r.deskripsi,
      latitude: r.latitude,
      longitude: r.longitude,
      radius: blank(r.radius_m) ? String(RADIUS_DEFAULT) : r.radius_m,
      toleransi: blank(r.toleransi_menit) ? String(TOLERANSI_DEFAULT) : r.toleransi_menit,
    }));
  }
  return rows.map((r): MemberDraft => ({
    key: nextKey(),
    decision: 'ACCEPT',
    nim: r.nim,
    nama: r.nama,
    namaLab: r.nama_lab,
    mataKuliah: r.mata_kuliah,
  }));
}

// ===== Pemeriksaan draft =====

export function labDraftToInput(d: LabDraft): LabInput {
  return {
    nama: d.nama,
    gedung: d.gedung,
    deskripsi: d.deskripsi,
    latitude: toNumber(d.latitude),
    longitude: toNumber(d.longitude),
    radius: toNumber(d.radius),
    mataKuliah: d.mataKuliah,
    toleransiMenit: toNumber(d.toleransi),
  };
}

// Daftar masalah per draft (kunci = draft.key). Draft tanpa masalah = list kosong.
// Kembar dengan lab yang sudah tersimpan selalu dihitung; kembar antar-draft hanya
// untuk draft yang diterima, dan baris pertama yang menang.
export function checkLabDrafts(drafts: LabDraft[], existing: Lab[]): Record<string, string[]> {
  const taken = new Set(existing.map((l) => norm(l.nama)));
  const seen = new Set<string>();
  const out: Record<string, string[]> = {};

  drafts.forEach((d) => {
    const errors: string[] = [];
    if (blank(d.mataKuliah)) errors.push('Mata kuliah wajib diisi.');
    const invalid = validateLab(labDraftToInput(d));
    if (invalid) errors.push(invalid);

    const name = norm(d.nama);
    if (name) {
      if (taken.has(name)) errors.push('Nama lab sudah dipakai lab yang tersimpan.');
      else if (d.decision === 'ACCEPT' && seen.has(name)) errors.push('Nama lab kembar dengan baris lain.');
      if (d.decision === 'ACCEPT') seen.add(name);
    }
    out[d.key] = errors;
  });
  return out;
}

export type Candidate = { uid: string; nama: string; nim: string };

export type MemberCheck = {
  errors: string[];
  lab?: Lab;
  user?: Candidate;
};

// Mencari lab untuk sebuah baris: lewat nama lab, atau (kalau nama kosong) lewat
// mata kuliah selama hanya ada satu lab untuk mata kuliah itu.
function resolveLab(d: MemberDraft, labs: Lab[]): { lab?: Lab; error?: string } {
  if (!blank(d.namaLab)) {
    const lab = labs.find((l) => norm(l.nama) === norm(d.namaLab));
    return lab ? { lab } : { error: `Lab "${d.namaLab.trim()}" tidak ditemukan.` };
  }
  if (!blank(d.mataKuliah)) {
    const matches = labs.filter((l) => norm(l.mataKuliah) === norm(d.mataKuliah));
    if (matches.length === 1) return { lab: matches[0] };
    if (matches.length === 0) return { error: 'Nama lab kosong dan tidak ada lab untuk mata kuliah ini.' };
    return { error: `Nama lab kosong. Ada ${matches.length} lab untuk mata kuliah ini, pilih salah satu.` };
  }
  return { error: 'Nama lab wajib diisi.' };
}

export function checkMemberDrafts(
  drafts: MemberDraft[],
  peran: LabMemberRole,
  ctx: { labs: Lab[]; candidates: Candidate[]; members: LabMember[] },
): Record<string, MemberCheck> {
  const byNim = new Map(ctx.candidates.map((c) => [c.nim.trim(), c]));
  const existing = new Set(ctx.members.filter((m) => m.peran === peran).map((m) => m.id));
  const seen = new Set<string>();
  const orang = peran === 'PRAKTIKAN' ? 'praktikan' : 'asprak';
  const out: Record<string, MemberCheck> = {};

  drafts.forEach((d) => {
    const errors: string[] = [];
    const nim = d.nim.trim();
    let user: Candidate | undefined;

    if (!nim) errors.push('NIM wajib diisi.');
    else {
      user = byNim.get(nim);
      if (!user) errors.push(`NIM ${nim} belum terdaftar sebagai ${orang}. Orangnya perlu membuat akun dulu.`);
    }

    const { lab, error } = resolveLab(d, ctx.labs);
    if (error) errors.push(error);

    if (lab && user) {
      const id = memberDocId(lab.id, user.uid);
      if (existing.has(id)) errors.push(`Sudah terdaftar di ${lab.nama}.`);
      else if (d.decision === 'ACCEPT' && seen.has(id)) errors.push('Kembar dengan baris lain.');
      if (d.decision === 'ACCEPT') seen.add(id);
    }
    out[d.key] = { errors, lab, user };
  });
  return out;
}

// Draft yang siap disimpan: diterima dan tanpa masalah.
export function readyKeys(checks: Record<string, { errors: string[] } | string[]>, drafts: Draft[]): string[] {
  return drafts
    .filter((d) => {
      const c = checks[d.key];
      const errors = Array.isArray(c) ? c : c?.errors ?? ['?'];
      return d.decision === 'ACCEPT' && errors.length === 0;
    })
    .map((d) => d.key);
}

// ===== Template =====

export type TemplateFormat = 'csv' | 'xlsx';

export function templateMatrix(mode: BulkMode): Matrix {
  const cols = BULK_MODES[mode].columns;
  return [
    cols.map((c) => c.key),
    cols.map((c) => c.example[0]),
    cols.map((c) => c.example[1]),
  ];
}

export function templateCsv(mode: BulkMode): string {
  return toCsv(templateMatrix(mode));
}

// Kolom NIM/angka disimpan sebagai teks supaya Excel tidak mengubahnya jadi 2,4E+13.
function templateWorkbook(mode: BulkMode): XLSX.WorkBook {
  const matrix = templateMatrix(mode);
  const sheet = XLSX.utils.aoa_to_sheet(matrix.map((row) => row.map((v) => String(v))));
  Object.keys(sheet).forEach((ref) => {
    if (ref.startsWith('!')) return;
    const cell = sheet[ref] as XLSX.CellObject;
    cell.t = 's';
  });
  sheet['!cols'] = BULK_MODES[mode].columns.map((c) => ({ wch: Math.max(c.key.length, ...c.example.map((e) => e.length)) + 4 }));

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

// Menulis template ke cache lalu membuka lembar bagikan/simpan bawaan perangkat.
export async function shareTemplate(mode: BulkMode, format: TemplateFormat): Promise<void> {
  const file = new File(Paths.cache, `${BULK_MODES[mode].fileBase}.${format}`);
  if (file.exists) file.delete();
  file.create();
  if (format === 'csv') file.write(templateCsv(mode));
  else file.write(templateXlsxBase64(mode), { encoding: 'base64' });

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Perangkat ini tidak mendukung berbagi file.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: MIME[format],
    dialogTitle: `Simpan ${BULK_MODES[mode].fileBase}.${format}`,
    UTI: format === 'csv' ? 'public.comma-separated-values-text' : 'org.openxmlformats.spreadsheetml.sheet',
  });
}

// ===== Membaca file unggahan =====

export type UploadResult =
  | { ok: true; fileName: string; drafts: Draft[]; missingColumns: string[] }
  | { ok: false; reason: 'DIBATALKAN' | 'FORMAT' | 'KOSONG' | 'GAGAL'; message: string };

// Sel xlsx -> teks. Angka bulat (mis. NIM 14 digit) ditulis utuh, bukan 2.4E+13.
function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

async function readMatrix(uri: string, name: string): Promise<Matrix> {
  const lower = name.toLowerCase();
  const file = new File(uri);
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    return parseCsv(await file.text());
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
    const sheetName = wb.SheetNames.includes('Data') ? 'Data' : wb.SheetNames[0];
    const sheet = wb.Sheets[sheetName];
    if (!sheet) return [];
    const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' });
    return raw.map((row) => row.map(cellText));
  }
  throw new Error('FORMAT');
}

// Membuka pemilih file, membaca isinya, dan mengubahnya menjadi draft untuk mode terpilih.
export async function pickAndParse(mode: BulkMode): Promise<UploadResult> {
  let picked: DocumentPicker.DocumentPickerResult;
  try {
    picked = await DocumentPicker.getDocumentAsync({
      type: [
        'text/csv',
        'text/comma-separated-values',
        'text/plain',
        'application/vnd.ms-excel',
        MIME.xlsx,
        'application/octet-stream',
      ],
      copyToCacheDirectory: true,
      multiple: false,
    });
  } catch {
    return { ok: false, reason: 'GAGAL', message: 'Pemilih file tidak dapat dibuka.' };
  }
  if (picked.canceled || !picked.assets?.length) {
    return { ok: false, reason: 'DIBATALKAN', message: '' };
  }

  const asset = picked.assets[0];
  try {
    const matrix = await readMatrix(asset.uri, asset.name);
    const { rows, missingColumns } = matrixToRows(matrix, aliasMap(mode));
    const required = mode === 'lab'
      ? ['mata_kuliah', 'nama_lab', 'gedung', 'latitude', 'longitude']
      : ['nim', 'nama_lab'];
    const missingRequired = missingColumns.filter((c) => required.includes(c));
    if (missingRequired.length > 0) {
      return {
        ok: false,
        reason: 'FORMAT',
        message: `Kolom wajib tidak ditemukan: ${missingRequired.join(', ')}. Gunakan template terbaru.`,
      };
    }
    if (rows.length === 0) {
      return { ok: false, reason: 'KOSONG', message: 'File tidak berisi baris data.' };
    }
    return { ok: true, fileName: asset.name, drafts: draftsFromRows(mode, rows), missingColumns };
  } catch (error) {
    if (error instanceof Error && error.message === 'FORMAT') {
      return { ok: false, reason: 'FORMAT', message: 'Format file harus .csv atau .xlsx.' };
    }
    return { ok: false, reason: 'GAGAL', message: 'File tidak dapat dibaca. Pastikan bukan file rusak atau terkunci.' };
  }
}

// ===== Data pendukung & penyimpanan =====

// Akun yang boleh dimasukkan ke lab. Asprak = akun berperan ASISTEN (peran asprak saat ini)
// atau ASPRAK (kalau tim memakai nama peran itu nanti).
export async function loadCandidates(peran: LabMemberRole): Promise<Candidate[]> {
  const roles = peran === 'PRAKTIKAN' ? ['PRAKTIKAN'] : ['ASISTEN', 'ASPRAK'];
  const snapshot = await getDocs(query(collection(db, COLLECTIONS.users), where('role', 'in', roles)));
  return snapshot.docs
    .map((d) => {
      const data = d.data() as { nama?: string; nim?: string };
      return { uid: d.id, nama: String(data.nama ?? ''), nim: String(data.nim ?? '') };
    })
    .filter((c) => c.nim.trim() !== '');
}

export type SaveSummary = { saved: number; skipped: number };

async function commitInChunks(ops: ((batch: ReturnType<typeof writeBatch>) => void)[]) {
  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(db);
    ops.slice(i, i + 450).forEach((op) => op(batch));
    await batch.commit();
  }
}

export async function saveLabDrafts(
  drafts: LabDraft[],
  existing: Lab[],
  aslabUid: string,
): Promise<SaveSummary> {
  const checks = checkLabDrafts(drafts, existing);
  const ready = new Set(readyKeys(checks, drafts));
  const now = new Date().toISOString();

  const ops = drafts
    .filter((d) => ready.has(d.key))
    .map((d) => (batch: ReturnType<typeof writeBatch>) => {
      batch.set(doc(collection(db, COLLECTIONS.labs)), {
        ...cleanLabInput(labDraftToInput(d)),
        diperbaruiOleh: aslabUid,
        diperbaruiPada: now,
      });
    });
  await commitInChunks(ops);
  return { saved: ops.length, skipped: drafts.length - ops.length };
}

export async function saveMemberDrafts(
  drafts: MemberDraft[],
  peran: LabMemberRole,
  ctx: { labs: Lab[]; candidates: Candidate[]; members: LabMember[] },
  aslabUid: string,
): Promise<SaveSummary> {
  const checks = checkMemberDrafts(drafts, peran, ctx);
  const ready = new Set(readyKeys(checks, drafts));
  const now = new Date().toISOString();

  const ops = drafts
    .filter((d) => ready.has(d.key))
    .map((d) => {
      const { lab, user } = checks[d.key];
      return (batch: ReturnType<typeof writeBatch>) => {
        batch.set(doc(db, COLLECTIONS.labMembers, memberDocId(lab!.id, user!.uid)), {
          labId: lab!.id,
          uid: user!.uid,
          peran,
          nama: user!.nama, // nama dari akun, bukan dari file
          nim: user!.nim,
          mataKuliah: d.mataKuliah.trim() || lab!.mataKuliah,
          ditambahkanOleh: aslabUid,
          ditambahkanPada: now,
        });
      };
    });
  await commitInChunks(ops);
  return { saved: ops.length, skipped: drafts.length - ops.length };
}
