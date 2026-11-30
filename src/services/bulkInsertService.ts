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

  const peran: LabMemberRole = mode === 'asprak' ? 'ASPRAK' : 'PRAKTIKAN';
  const labName = new Map(data.labs.map((l) => [l.id, l.nama]));
  const byUid = new Map<string, LabMember[]>();
  data.members
    .filter((m) => m.peran === peran)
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