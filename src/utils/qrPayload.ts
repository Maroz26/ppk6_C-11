// src/features/qr/qrPayload.ts
// format isi qr presensi: assist://presensi/{sessionId}?k={kode}
// skema "assist" sama dengan app.json, jadi qr ini juga bisa dibuka dari kamera bawaan hp.
import { requireOptionalNativeModule } from 'expo';

export type QrPayload = { sessionId: string; kode: string };

const payloadPattern = /^assist:\/\/presensi\/([A-Za-z0-9_-]+)\?k=([a-f0-9]{16,64})$/;

export function buildQrPayload(sessionId: string, kode: string): string {
  return `assist://presensi/${sessionId}?k=${kode}`;
}

// mengembalikan null kalau isi qr bukan qr presensi assist
export function parseQrPayload(raw: string): QrPayload | null {
  const match = payloadPattern.exec(raw.trim());
  if (!match) return null;
  return { sessionId: match[1], kode: match[2] };
}

// expo-crypto adalah modul native. apk dev lama belum memilikinya, dan import langsung
// membuat seluruh aplikasi crash saat start (expo-router memuat semua route).
// jadi expo-crypto hanya dimuat kalau modul native-nya ada di apk.
type GetRandomBytes = (byteCount: number) => Uint8Array;
const getRandomBytes: GetRandomBytes | null = requireOptionalNativeModule('ExpoCrypto')
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('expo-crypto') as typeof import('expo-crypto')).getRandomBytes
  : null;

function randomBytes(byteCount: number): Uint8Array {
  if (getRandomBytes) return getRandomBytes(byteCount);
  // cadangan untuk apk lama: tidak kriptografis, cukup untuk uji coba sampai apk baru dipasang
  const bytes = new Uint8Array(byteCount);
  for (let i = 0; i < byteCount; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

// kode acak 32 karakter hex (16 byte)
export function generateKode(): string {
  return Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}
