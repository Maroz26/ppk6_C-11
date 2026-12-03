// src/services/asprakService.ts
// Pembatasan cakupan laboratorium untuk peran Asprak (Programmer 2).
// Membaca koleksi labMembers (yang ditulis Aslab) secara realtime tanpa menyentuh labService.ts.
import {
  collection,
  onSnapshot,
  query,
  where,
} from '@react-native-firebase/firestore';
import { db } from '../config/firebase';
import { COLLECTIONS, Lab, LabMember, LabMemberRole, Session } from '../types';
import { kelasSlot, normalizeKelas } from '../utils/kelas';
import {
  filterSessionsForAsprak,
  isSessionInLabs,
  resolveSessionLabId,
} from './denda/dendaCore';

export { filterSessionsForAsprak, isSessionInLabs, resolveSessionLabId };

export type Unsubscribe = () => void;

const asText = (v: unknown) => (v == null ? '' : String(v));

function toMember(id: string, raw: unknown): LabMember {
  const d = (raw ?? {}) as Record<string, unknown>;
  const peran: LabMemberRole = d.peran === 'ASPRAK' ? 'ASPRAK' : 'PRAKTIKAN';
  return {
    id,
    labId: asText(d.labId),
    uid: asText(d.uid),
    peran,
    nama: asText(d.nama),
    nim: asText(d.nim),
    email: asText(d.email),
    kelas: normalizeKelas(d.kelas),
    mataKuliah: asText(d.mataKuliah),
    slot: asText(d.slot) || kelasSlot(d.mataKuliah, d.kelas),
    ditambahkanOleh: asText(d.ditambahkanOleh),
    ditambahkanPada: asText(d.ditambahkanPada),
  };
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

// Mendengarkan daftar keanggotaan lab milik seorang Asprak (realtime).
// Menggunakan filter uid agar tetap aman bila rules membatasi bacaan ke dokumen milik sendiri.
export function listenAsprakMemberships(
  uid: string,
  onData: (memberships: LabMember[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, COLLECTIONS.labMembers), where('uid', '==', uid)),
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => toMember(d.id, d.data()))
        .filter((m) => m.peran === 'ASPRAK');
      onData(rows);
    },
    (error) => onError?.(toError(error)),
  );
}

// Mendengarkan daftar praktikan pada lab-lab yang menjadi tanggung jawab Asprak (read-only).
export function listenLabPraktikanRoster(
  allowedLabIds: ReadonlySet<string>,
  onData: (members: LabMember[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (allowedLabIds.size === 0) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, COLLECTIONS.labMembers), where('peran', '==', 'PRAKTIKAN')),
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => toMember(d.id, d.data()))
        .filter((m) => allowedLabIds.has(m.labId))
        .sort((a, b) => a.nama.localeCompare(b.nama));
      onData(rows);
    },
    (error) => onError?.(toError(error)),
  );
}

export function getAssignedLabs(labs: readonly Lab[], memberships: readonly LabMember[]): Lab[] {
  const ids = new Set(memberships.map((m) => m.labId));
  return labs.filter((l) => ids.has(l.id));
}

// scopeKeys: kunci cakupan "labId::slot" dari useAsprakScope (per kelas yang diampu).
export function isSessionInAsprakScope(
  session: Session,
  labs: readonly Lab[],
  scopeKeys: ReadonlySet<string>,
): boolean {
  return isSessionInLabs(session, labs, scopeKeys);
}
