// src/hooks/useDenda.ts
// Riwayat tagihan denda realtime (hanya baca) untuk dashboard Aslab.
import { useEffect, useState } from 'react';
import { listenDenda } from '../services/dashboardService';
import { DendaItem } from '../utils/aslabDashboard';

export function useDenda(enabled = true) {
  const [items, setItems] = useState<DendaItem[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }
    return listenDenda(
      (data) => {
        setItems(data);
        setError('');
      },
      () => setError('Riwayat denda belum dapat dimuat.'),
    );
  }, [enabled]);

  return { items, error };
}
