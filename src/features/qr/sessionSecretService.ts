// src/features/qr/sessionSecretService.ts
// kode qr disimpan di sessionSecrets/{sessionId}, terpisah dari dokumen sesi,
// karena praktikan boleh membaca dokumen sesi tetapi tidak boleh membaca kode ini.
// rules: hanya asisten yang bisa membaca/menulis; presensi praktikan dicocokkan lewat rules.
import { doc, getDoc, onSnapshot, setDoc } from '@react-native-firebase/firestore';
import { db } from '../../config/firebase';
import { generateKode } from '../../utils/qrPayload';

export const sessionSecretsCollection = 'sessionSecrets';

export type SessionSecret = {
  kode: string;
  dibuatOleh: string;
  dibuatPada: string;
};

export function sessionSecretRef(sessionId: string) {
  return doc(db, sessionSecretsCollection, sessionId);
}

// data kode baru, dipakai saat sesi dibuka (lihat sessionControlService)
export function newSessionSecret(actorUid: string): SessionSecret {
  return { kode: generateKode(), dibuatOleh: actorUid, dibuatPada: new Date().toISOString() };
}

// cadangan untuk sesi yang sudah dibuka sebelum fitur qr ada: buat kode kalau belum ada
export async function ensureSessionSecret(sessionId: string, actorUid: string): Promise<void> {
  const ref = sessionSecretRef(sessionId);
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  await setDoc(ref, newSessionSecret(actorUid));
}

export function listenSessionSecret(
  sessionId: string,
  onData: (secret: SessionSecret | null) => void,
  onError: (error: unknown) => void,
): () => void {
  return onSnapshot(
    sessionSecretRef(sessionId),
    (snap) => onData(snap.exists() ? (snap.data() as SessionSecret) : null),
    (error) => onError(error),
  );
}
