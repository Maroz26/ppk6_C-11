// src/hooks/useAsprakScope.ts
// Hook realtime untuk mengetahui kelas (lab + mata kuliah + kelas) yang menjadi tanggung jawab Asprak,
// daftar praktikan (read-only) pada kelas tersebut, dan sesi yang masuk cakupannya.
// - assignedLabIds : lab (ruang) tempat Asprak bertugas, untuk tampilan & pilihan ruang.
// - scopeKeys      : kunci cakupan "labId::slot" per kelas; dipakai untuk menyaring sesi,
//                    praktikan, dan validasi buka/tutup sesi.
import { useEffect, useMemo, useState } from 'react';
import {
  filterSessionsForAsprak,
  getAssignedLabs,
  listenAsprakMemberships,
  listenLabPraktikanRoster,
} from '../services/asprakService';
import { scopeKey } from '../services/denda/dendaCore';
import { Lab, LabMember, Session } from '../types';
import { useLabs } from './useLabs';

export function useAsprakScope(uid?: string, enabled = true) {
  const { labs, loading: labsLoading, error: labsError } = useLabs();
  const [memberships, setMemberships] = useState<LabMember[]>([]);
  const [praktikanMembers, setPraktikanMembers] = useState<LabMember[]>([]);
  const [loadingMemberships, setLoadingMemberships] = useState(Boolean(uid && enabled));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!uid || !enabled) {
      setMemberships([]);
      setLoadingMemberships(false);
      return undefined;
    }
    setLoadingMemberships(true);
    return listenAsprakMemberships(
      uid,
      (rows) => {
        setMemberships(rows);
        setError('');
        setLoadingMemberships(false);
      },
      () => {
        setMemberships([]);
        setError('Gagal memuat penugasan laboratorium Asprak.');
        setLoadingMemberships(false);
      },
    );
  }, [uid, enabled]);

  const assignedLabIds = useMemo(
    () => new Set(memberships.map((m) => m.labId).filter(Boolean)),
    [memberships],
  );

  const scopeKeys = useMemo(
    () => new Set(memberships.map((m) => scopeKey(m.labId, m.slot)).filter(Boolean)),
    [memberships],
  );

  const labKey = useMemo(
    () => Array.from(assignedLabIds).sort().join(','),
    [assignedLabIds],
  );

  useEffect(() => {
    if (!uid || !enabled || assignedLabIds.size === 0) {
      setPraktikanMembers([]);
      return undefined;
    }
    return listenLabPraktikanRoster(
      assignedLabIds,
      (rows) => setPraktikanMembers(rows),
      () => setPraktikanMembers([]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, enabled, labKey]);

  // Hanya praktikan pada kelas yang diampu (bukan seluruh praktikan di ruang yang sama).
  const scopedPraktikan = useMemo(
    () => praktikanMembers.filter(
      (m) => scopeKeys.has(m.labId) || scopeKeys.has(scopeKey(m.labId, m.slot)),
    ),
    [praktikanMembers, scopeKeys],
  );

  const assignedLabs: Lab[] = useMemo(
    () => getAssignedLabs(labs, memberships),
    [labs, memberships],
  );

  function filterSessions(sessions: readonly Session[]): Session[] {
    return filterSessionsForAsprak(sessions, labs, scopeKeys);
  }

  return {
    labs,
    assignedLabs,
    assignedLabIds,
    scopeKeys,
    memberships,
    praktikanMembers: scopedPraktikan,
    filterSessions,
    loading: labsLoading || loadingMemberships,
    error: error || labsError,
  };
}
