import type { Attendance, Fine, Lab, PermissionStatus, Session, SessionStatus } from '../../types';

export const FIXED_FINE_NOMINAL: number;
export const DEFAULT_GRACE_MINUTES: number;

export type LatenessResult = {
  isLate: boolean;
  menitTerlambat: number;
  graceMinutes: number;
  startIso: string | null;
  deadlineIso: string | null;
};

export type AttendanceRowState = 'HADIR' | 'IZIN' | 'IZIN_MENUNGGU' | 'BELUM' | 'ALPA';

export function fineDocId(sessionId: string, praktikanId: string): string;
export function getLabGraceMinutes(lab?: Pick<Lab, 'toleransiMenit'> | null): number;
export function parseSessionStartLocal(tanggal: string, jamMulai: string): Date | null;
export function calculateLateness(input: {
  tanggal: string;
  jamMulai: string;
  lab?: Pick<Lab, 'toleransiMenit'> | null;
  checkInTime: Date | string | number;
}): LatenessResult;

export function buildFinePayload(input: {
  session: Pick<Session, 'id' | 'praktikum' | 'pertemuan'>;
  user: { id: string; nama: string; nim: string };
  attendanceId?: string;
  menitTerlambat: number;
  createdAtIso: string;
  nominal?: number;
}): { id: string; data: Omit<Fine, 'id'> };

export function resolveAttendanceRowState(input: {
  sessionStatus: SessionStatus;
  attendance?: Pick<Attendance, 'id'> | null;
  permission?: { status: PermissionStatus } | null;
}): AttendanceRowState;

export function resolveSessionLabId(
  session: Pick<Session, 'labId' | 'ruang'> | null | undefined,
  labs: readonly Pick<Lab, 'id' | 'nama'>[],
): string | null;

export function isSessionInLabs(
  session: Pick<Session, 'labId' | 'ruang'> | null | undefined,
  labs: readonly Pick<Lab, 'id' | 'nama'>[],
  assignedLabIds: ReadonlySet<string> | readonly string[],
): boolean;

export function filterSessionsForAsprak(
  sessions: readonly Session[],
  labs: readonly Pick<Lab, 'id' | 'nama'>[],
  assignedLabIds: ReadonlySet<string> | readonly string[],
): Session[];
