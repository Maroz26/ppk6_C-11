// src/hooks/useLabMembers.ts
// Keanggotaan lab (praktikan & asprak per lab) realtime. Dipakai Aslab.
import { useEffect, useState } from 'react';
import { labErrorMessage, listenLabMembers } from '../services/labService';
import { LabMember } from '../types';

export function useLabMembers(enabled = true) {
  const [members, setMembers] = useState<LabMember[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) {
      setMembers([]);
      setLoading(false);
      return;
    }
    return listenLabMembers(
      (data) => {
        setMembers(data);
        setError('');
        setLoading(false);
      },
      (err) => {
        setError(labErrorMessage(err));
        setLoading(false);
      },
    );
  }, [enabled]);

  return { members, loading, error };
}
