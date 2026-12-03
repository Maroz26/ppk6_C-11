// src/utils/kelas.ts
// Fungsi murni (tanpa Firebase/Expo) untuk menyeragamkan penulisan kelas pada data lab & anggota.
// Sesi menyimpan kelas sebagai "A" dan menampilkannya "Kelas A", jadi labs & labMembers memakai format yang sama.

export const KELAS_OPTIONS = ['A', 'B', 'C', 'D'] as const;

// "Kelas B", "kelas b", " b ", "KELAS-B" -> "B". Kosong tetap kosong.
export function normalizeKelas(raw: unknown): string {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  const match = text.match(/^kelas\s*[-:]?\s*(.*)$/i);
  const rest = (match ? match[1] : text).trim();
  if (!rest) return '';
  return rest.length <= 3 ? rest.toUpperCase() : rest;
}

// Teks tampilan: "B" -> "Kelas B".
export function kelasLabel(kelas: string): string {
  const k = normalizeKelas(kelas);
  return k ? `Kelas ${k}` : '';
}

const key = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Kunci pembanding: huruf kecil, spasi dirapikan, kelas sudah diseragamkan.
export const mataKuliahKey = key;
export const kelasKey = (kelas: unknown) => key(normalizeKelas(kelas));

type KelasEntry = { id?: string; mataKuliah: string; kelas: string; nama: string };

// Aturan: satu kelas pada satu mata kuliah hanya boleh berada di satu lab (jika keduanya diisi).
// Mengembalikan lab lain yang sudah memakai pasangan (mata kuliah, kelas) yang sama, atau undefined.
export function findKelasConflict<T extends KelasEntry>(
  entry: { mataKuliah: string; kelas: string; nama: string; id?: string },
  others: T[],
): T | undefined {
  const mk = mataKuliahKey(entry.mataKuliah);
  const kl = kelasKey(entry.kelas);
  if (!mk || !kl) return undefined;
  return others.find(
    (o) =>
      o.id !== entry.id &&
      mataKuliahKey(o.mataKuliah) === mk &&
      kelasKey(o.kelas) === kl &&
      key(o.nama) !== key(entry.nama),
  );
}

// Daftar kelas yang sudah tersimpan (tanpa duplikat, urut abjad).
export function distinctKelas(items: { kelas?: string }[]): string[] {
  const set = new Set<string>();
  items.forEach((i) => {
    const k = normalizeKelas(i.kelas);
    if (k) set.add(k);
  });
  return [...set].sort((a, b) => a.localeCompare(b));
}

// Pilihan kelas standar (A, B, C, D) digabung kelas tambahan yang tersimpan di Firestore.
export function kelasChoices(items: { kelas?: string }[] = []): string[] {
  const extras = distinctKelas(items).filter(
    (k) => !(KELAS_OPTIONS as readonly string[]).includes(k),
  );
  return [...KELAS_OPTIONS, ...extras];
}

// ===== Slot kelas (Sprint 4 perbaikan) =====
// Satu "kelas praktikum" = pasangan (mata kuliah, kelas). Seseorang boleh terdaftar di
// beberapa kelas pada ruang (lab) yang sama, jadi id keanggotaan memakai slot ini.
// Contoh: ("Pemrograman Web", "Kelas A") -> "pemrograman-web--a".
export function slugText(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function kelasSlot(mataKuliah: unknown, kelas: unknown): string {
  const mk = slugText(mataKuliah);
  const kl = slugText(normalizeKelas(kelas));
  if (!mk || !kl) return '';
  return `${mk}--${kl}`;
}