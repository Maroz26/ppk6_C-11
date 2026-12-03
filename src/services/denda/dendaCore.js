// Pure domain logic for Sprint 4 lateness calculation, fine creation,
// attendance/permission status invariants, and Asprak lab scoping.
// Written in CommonJS so both the Expo app and `node --test` can execute it directly.

const FIXED_FINE_NOMINAL = 5000;
const DEFAULT_GRACE_MINUTES = 15;

function fineDocId(sessionId, praktikanId) {
  return `${sessionId}_${praktikanId}`;
}

function getLabGraceMinutes(lab) {
  if (!lab || lab.toleransiMenit == null) return DEFAULT_GRACE_MINUTES;
  const n = Number(lab.toleransiMenit);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_GRACE_MINUTES;
  return Math.round(n);
}

function parseSessionStartLocal(tanggal, jamMulai) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(tanggal ?? '').trim());
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(jamMulai ?? '').trim());
  if (!d || !t) return null;
  const date = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), 0, 0);
  if (
    date.getFullYear() !== Number(d[1]) ||
    date.getMonth() !== Number(d[2]) - 1 ||
    date.getDate() !== Number(d[3])
  ) {
    return null;
  }
  return date;
}

function calculateLateness({ tanggal, jamMulai, lab, checkInTime }) {
  const graceMinutes = getLabGraceMinutes(lab);
  const start = parseSessionStartLocal(tanggal, jamMulai);
  if (!start) {
    return {
      isLate: false,
      menitTerlambat: 0,
      graceMinutes,
      startIso: null,
      deadlineIso: null,
    };
  }

  const deadlineMs = start.getTime() + graceMinutes * 60000;
  const checkInDate = checkInTime instanceof Date ? checkInTime : new Date(checkInTime);
  const checkInMs = checkInDate.getTime();

  const startIso = start.toISOString();
  const deadlineIso = new Date(deadlineMs).toISOString();

  if (Number.isNaN(checkInMs) || checkInMs <= deadlineMs) {
    return {
      isLate: false,
      menitTerlambat: 0,
      graceMinutes,
      startIso,
      deadlineIso,
    };
  }

  const diffMs = checkInMs - deadlineMs;
  const menitTerlambat = Math.max(1, Math.ceil(diffMs / 60000));
  return {
    isLate: true,
    menitTerlambat,
    graceMinutes,
    startIso,
    deadlineIso,
  };
}

function buildFinePayload({
  session,
  user,
  attendanceId,
  menitTerlambat,
  createdAtIso,
  nominal = FIXED_FINE_NOMINAL,
}) {
  const minutes = Math.round(Number(menitTerlambat));
  const amount = Math.round(Number(nominal));
  if (!Number.isInteger(minutes) || minutes <= 0) {
    throw new Error('menitTerlambat harus bilangan bulat > 0.');
  }
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error('Nominal denda harus bilangan bulat > 0.');
  }
  const id = fineDocId(session.id, user.id);
  return {
    id,
    data: {
      praktikanId: user.id,
      nama: user.nama,
      nim: user.nim,
      sessionId: session.id,
      attendanceId: attendanceId || id,
      praktikum: session.praktikum,
      pertemuan: Number(session.pertemuan) || 1,
      nominal: amount,
      menitTerlambat: minutes,
      status: 'BELUM_DIBAYAR',
      dibuatPada: createdAtIso,
      dibayarPada: null,
      paymentOrderId: null,
    },
  };
}

function resolveAttendanceRowState({ sessionStatus, attendance, permission }) {
  if (permission && permission.status === 'DITERIMA' && !attendance) {
    return 'IZIN';
  }
  if (attendance) {
    return 'HADIR';
  }
  if (permission && permission.status === 'MENUNGGU') {
    return 'IZIN_MENUNGGU';
  }
  return sessionStatus === 'DITUTUP' ? 'ALPA' : 'BELUM';
}

function resolveSessionLabId(session, labs) {
  if (!session) return null;
  if (session.labId) {
    const byId = (labs || []).find((l) => l.id === session.labId);
    if (byId) return byId.id;
    return session.labId;
  }
  const ruang = String(session.ruang ?? '').trim().toLowerCase();
  if (!ruang) return null;
  const byName = (labs || []).find((l) => String(l.nama ?? '').trim().toLowerCase() === ruang);
  return byName ? byName.id : null;
}

// ===== Cakupan Asprak per kelas =====
// Harus identik dengan normalizeKelas & kelasSlot di src/utils/kelas.ts.
function normalizeKelas(raw) {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  const match = text.match(/^kelas\s*[-:]?\s*(.*)$/i);
  const rest = (match ? match[1] : text).trim();
  if (!rest) return '';
  return rest.length <= 3 ? rest.toUpperCase() : rest;
}

function slugText(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ("Pemrograman Web", "A") -> "pemrograman-web--a"
function kelasSlot(mataKuliah, kelas) {
  const mk = slugText(mataKuliah);
  const kl = slugText(normalizeKelas(kelas));
  if (!mk || !kl) return '';
  return `${mk}--${kl}`;
}

// Kunci cakupan Asprak: "labId::slot". Keanggotaan lama tanpa slot -> "labId" (seluruh lab).
function scopeKey(labId, slot) {
  if (!labId) return '';
  return slot ? `${labId}::${slot}` : labId;
}

// Sesi masuk cakupan jika lab sesi + slot (praktikum, kelas) sesi cocok dengan salah satu kunci.
// Kunci berupa labId saja (data lama) tetap diterima agar tidak memutus akses lama.
function isSessionInLabs(session, labs, allowedKeys) {
  const keys = allowedKeys instanceof Set ? allowedKeys : new Set(allowedKeys || []);
  if (keys.size === 0) return false;
  const resolved = resolveSessionLabId(session, labs);
  if (!resolved) return false;
  if (keys.has(resolved)) return true;
  const slot = kelasSlot(session && session.praktikum, session && session.kelas);
  return slot ? keys.has(scopeKey(resolved, slot)) : false;
}

function filterSessionsForAsprak(sessions, labs, allowedKeys) {
  return (sessions || []).filter((s) => isSessionInLabs(s, labs, allowedKeys));
}

module.exports = {
  FIXED_FINE_NOMINAL,
  DEFAULT_GRACE_MINUTES,
  fineDocId,
  getLabGraceMinutes,
  parseSessionStartLocal,
  calculateLateness,
  buildFinePayload,
  resolveAttendanceRowState,
  resolveSessionLabId,
  isSessionInLabs,
  filterSessionsForAsprak,
  normalizeKelas,
  kelasSlot,
  scopeKey,
};
