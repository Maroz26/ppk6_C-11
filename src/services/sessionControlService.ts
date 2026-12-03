// src/services/sessionControlService.ts
// Buka/tutup sesi langsung ke Firestore (koleksi sessions).
// Mendukung validasi cakupan lab Asprak agar hanya bisa mengontrol sesi pada lab miliknya.
import { doc, getDoc, updateDoc, writeBatch } from '@react-native-firebase/firestore';
import { db } from '../config/firebase';
import { newSessionSecret, sessionSecretRef } from '../features/qr/sessionSecretService';
import { COLLECTIONS, Lab, Session, SessionStatus } from '../types';
import { isSessionInLabs } from './denda/dendaCore';

export type SessionControlScope = {
  // Kunci cakupan Asprak "labId::slot" (per kelas); nama field dipertahankan agar pemanggil lama tetap jalan.
  allowedLabIds: ReadonlySet<string>;
  labs: readonly Pick<Lab, 'id' | 'nama'>[];
};

export const setSessionStatus = async (
  sessionId: string,
  status: Extract<SessionStatus, 'DIBUKA' | 'DITUTUP'>,
  actorUid: string,
  scope?: SessionControlScope,
) => {
  if (!actorUid.trim()) throw new Error('Identitas asisten tidak tersedia.');

  const ref = doc(db, COLLECTIONS.sessions, sessionId);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) throw new Error('Sesi tidak ditemukan.');

  const sessionData = snapshot.data() as Session;
  if (scope && !isSessionInLabs(sessionData, scope.labs, scope.allowedLabIds)) {
    throw new Error('Kamu hanya dapat membuka atau menutup sesi pada kelas yang kamu ampu.');
  }

  const current = sessionData.status;
  if (status === 'DIBUKA' && current !== 'BELUM_DIBUKA') {
    throw new Error('Sesi hanya dapat dibuka dari status Belum Dibuka.');
  }
  if (status === 'DITUTUP' && current !== 'DIBUKA') {
    throw new Error('Sesi hanya dapat ditutup saat sedang dibuka.');
  }

  const now = new Date().toISOString();
  if (status === 'DIBUKA') {
    // buka sesi + buat kode qr dalam satu batch: sesi tidak pernah dibuka tanpa kode qr
    const batch = writeBatch(db);
    batch.update(ref, { status, dibukaPada: now, dibukaOleh: actorUid });
    batch.set(sessionSecretRef(sessionId), newSessionSecret(actorUid));
    await batch.commit();
    return;
  }
  await updateDoc(ref, { status, ditutupPada: now });
};