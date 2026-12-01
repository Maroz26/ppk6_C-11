// src/hooks/useFines.ts
import { useEffect, useState } from 'react';
import {
  listenAllFines,
  listenFinesByPraktikan,
  listenFinesBySession,
} from '../services/denda/billingService';
import { Fine } from '../types';

type FineState = { data: Fine[]; loading: boolean; error: string | null };
const EMPTY: FineState = { data: [], loading: false, error: null };

export function useSessionFines(sessionId?: string): FineState {
  const [state, setState] = useState<FineState>({ data: [], loading: true, error: null });

  useEffect(() => {
    if (!sessionId) return undefined;
    setState({ data: [], loading: true, error: null });
    return listenFinesBySession(
      sessionId,
      (rows) => setState({ data: rows, loading: false, error: null }),
      () => setState({ data: [], loading: false, error: 'Gagal memuat data denda.' }),
    );
  }, [sessionId]);

  return sessionId ? state : EMPTY;
}

export function useMyFines(praktikanId?: string): FineState {
  const [state, setState] = useState<FineState>({ data: [], loading: true, error: null });

  useEffect(() => {
    if (!praktikanId) return undefined;
    setState({ data: [], loading: true, error: null });
    return listenFinesByPraktikan(
      praktikanId,
      (rows) => setState({ data: rows, loading: false, error: null }),
      () => setState({ data: [], loading: false, error: 'Gagal memuat tagihan denda.' }),
    );
  }, [praktikanId]);

  return praktikanId ? state : EMPTY;
}

export function useAllFines(enabled: boolean): FineState {
  const [state, setState] = useState<FineState>({ data: [], loading: true, error: null });

  useEffect(() => {
    if (!enabled) return undefined;
    setState({ data: [], loading: true, error: null });
    return listenAllFines(
      (rows) => setState({ data: rows, loading: false, error: null }),
      () => setState({ data: [], loading: false, error: 'Gagal memuat daftar denda.' }),
    );
  }, [enabled]);

  return enabled ? state : EMPTY;
}
