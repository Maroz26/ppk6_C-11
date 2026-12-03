// src/utils/bulkTable.ts
// Fungsi murni (tanpa Firebase/Expo) untuk membaca & menulis tabel bulk insert.
// Dipakai bulkInsertService; dipisah supaya mudah dites.

export type Matrix = string[][];
export type TableRow = Record<string, string>;

// Mendeteksi pemisah kolom: Excel bahasa Indonesia sering menyimpan CSV dengan titik koma.
function detectDelimiter(text: string): ',' | ';' | '\t' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => (firstLine.match(new RegExp(`\\${ch}`, 'g')) ?? []).length;
  const candidates: { ch: ',' | ';' | '\t'; n: number }[] = [
    { ch: ',', n: count(',') },
    { ch: ';', n: count(';') },
    { ch: '\t', n: count('\t') },
  ];
  candidates.sort((a, b) => b.n - a.n);
  return candidates[0].n > 0 ? candidates[0].ch : ',';
}

// Parser CSV kecil yang mengenali tanda kutip ganda ("a,b" dan "" di dalam kutip).
export function parseCsv(input: string): Matrix {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const rows: Matrix = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function escapeCell(value: string): string {
  return /[",\r\n;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// Matriks -> teks CSV (dengan BOM supaya Excel membaca huruf Indonesia dengan benar).
export function toCsv(matrix: Matrix): string {
  return '\uFEFF' + matrix.map((row) => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}

// "Mata Kuliah" / "mata-kuliah " -> "mata_kuliah"
export function normalizeHeader(header: string): string {
  return String(header ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

// Mengubah matriks (baris pertama = judul kolom) menjadi daftar baris bernama kolom baku.
// aliases: nama baku -> variasi judul kolom yang diterima (sudah dinormalkan).
// Baris yang seluruh selnya kosong dibuang.
export function matrixToRows(
  matrix: Matrix,
  aliases: Record<string, string[]>,
): { rows: TableRow[]; missingColumns: string[] } {
  if (matrix.length === 0) return { rows: [], missingColumns: Object.keys(aliases) };

  const header = matrix[0].map(normalizeHeader);
  const indexOf: Record<string, number> = {};
  const missingColumns: string[] = [];
  Object.entries(aliases).forEach(([key, names]) => {
    const idx = header.findIndex((h) => h === key || names.includes(h));
    if (idx >= 0) indexOf[key] = idx;
    else missingColumns.push(key);
  });

  const rows: TableRow[] = [];
  matrix.slice(1).forEach((cells) => {
    if (cells.every((c) => String(c ?? '').trim() === '')) return;
    const row: TableRow = {};
    Object.keys(aliases).forEach((key) => {
      const idx = indexOf[key];
      row[key] = idx === undefined ? '' : String(cells[idx] ?? '').trim();
    });
    rows.push(row);
  });
  return { rows, missingColumns };
}

// Menerima desimal bertitik maupun berkoma ("-6,97" -> -6.97). Kosong -> NaN.
export function toNumber(text: string): number {
  const cleaned = String(text ?? '').trim().replace(',', '.');
  return cleaned === '' ? NaN : Number(cleaned);
}
