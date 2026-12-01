const test = require('node:test');
const assert = require('node:assert/strict');
const {
  FIXED_FINE_NOMINAL,
  DEFAULT_GRACE_MINUTES,
  fineDocId,
  getLabGraceMinutes,
  calculateLateness,
  buildFinePayload,
  resolveAttendanceRowState,
  filterSessionsForAsprak,
  isSessionInLabs,
} = require('./dendaCore');

test('getLabGraceMinutes uses Aslab toleransiMenit or defaults to 15', () => {
  assert.equal(getLabGraceMinutes(null), DEFAULT_GRACE_MINUTES);
  assert.equal(getLabGraceMinutes({}), DEFAULT_GRACE_MINUTES);
  assert.equal(getLabGraceMinutes({ toleransiMenit: 0 }), 0);
  assert.equal(getLabGraceMinutes({ toleransiMenit: 10 }), 10);
});

test('calculateLateness compares check-in time vs jamMulai + grace period', () => {
  const lab = { toleransiMenit: 15 };
  // Exact boundary 08:15:00 -> not late
  const onBoundary = new Date(2026, 10, 30, 8, 15, 0, 0);
  assert.deepEqual(
    calculateLateness({ tanggal: '2026-11-30', jamMulai: '08:00', lab, checkInTime: onBoundary }),
    {
      isLate: false,
      menitTerlambat: 0,
      graceMinutes: 15,
      startIso: new Date(2026, 10, 30, 8, 0, 0, 0).toISOString(),
      deadlineIso: onBoundary.toISOString(),
    },
  );

  // 1 second past grace -> late 1 minute (integer > 0 for Firestore rules)
  const oneSecLate = new Date(2026, 10, 30, 8, 15, 1, 0);
  const res1 = calculateLateness({ tanggal: '2026-11-30', jamMulai: '08:00', lab, checkInTime: oneSecLate });
  assert.equal(res1.isLate, true);
  assert.equal(res1.menitTerlambat, 1);

  // 12 minutes past grace (08:27)
  const twelveMinLate = new Date(2026, 10, 30, 8, 27, 0, 0);
  const res2 = calculateLateness({ tanggal: '2026-11-30', jamMulai: '08:00', lab, checkInTime: twelveMinLate });
  assert.equal(res2.isLate, true);
  assert.equal(res2.menitTerlambat, 12);

  // Zero grace period configured by Aslab
  const zeroGraceLate = new Date(2026, 10, 30, 8, 0, 30, 0);
  const res3 = calculateLateness({
    tanggal: '2026-11-30',
    jamMulai: '08:00',
    lab: { toleransiMenit: 0 },
    checkInTime: zeroGraceLate,
  });
  assert.equal(res3.isLate, true);
  assert.equal(res3.menitTerlambat, 1);
});

test('buildFinePayload creates one fixed-nominal bill linked to praktikan + session + attendance', () => {
  const session = { id: 'sesi-1', praktikum: 'Pemrograman Web', pertemuan: 4 };
  const user = { id: 'uid-1', nama: 'Budi', nim: '24060122140001' };
  const attId = fineDocId(session.id, user.id);
  const built = buildFinePayload({
    session,
    user,
    attendanceId: attId,
    menitTerlambat: 5,
    createdAtIso: '2026-11-30T01:20:00.000Z',
  });

  assert.equal(built.id, 'sesi-1_uid-1');
  assert.deepEqual(built.data, {
    praktikanId: 'uid-1',
    nama: 'Budi',
    nim: '24060122140001',
    sessionId: 'sesi-1',
    attendanceId: 'sesi-1_uid-1',
    praktikum: 'Pemrograman Web',
    pertemuan: 4,
    nominal: FIXED_FINE_NOMINAL,
    menitTerlambat: 5,
    status: 'BELUM_DIBAYAR',
    dibuatPada: '2026-11-30T01:20:00.000Z',
    dibayarPada: null,
    paymentOrderId: null,
  });
});

test('approved permission keeps status as IZIN (tidak hadir dengan izin) and never HADIR', () => {
  assert.equal(
    resolveAttendanceRowState({
      sessionStatus: 'DIBUKA',
      attendance: null,
      permission: { status: 'DITERIMA' },
    }),
    'IZIN',
  );
  assert.equal(
    resolveAttendanceRowState({
      sessionStatus: 'DITUTUP',
      attendance: null,
      permission: { status: 'DITERIMA' },
    }),
    'IZIN',
  );
});

test('attendance status remains HADIR regardless of fine existence or payment', () => {
  const attendance = { id: 'sesi-1_uid-1' };
  assert.equal(
    resolveAttendanceRowState({ sessionStatus: 'DIBUKA', attendance, permission: null }),
    'HADIR',
  );
  assert.equal(
    resolveAttendanceRowState({ sessionStatus: 'DITUTUP', attendance, permission: null }),
    'HADIR',
  );
});

test('filterSessionsForAsprak restricts sessions strictly to assigned labs', () => {
  const labs = [
    { id: 'lab-a', nama: 'Lab A' },
    { id: 'lab-b', nama: 'Lab B' },
  ];
  const sessions = [
    { id: 's1', labId: 'lab-a', ruang: 'Lab A' },
    { id: 's2', labId: 'lab-b', ruang: 'Lab B' },
    { id: 's3', labId: null, ruang: 'Lab A' },
    { id: 's4', labId: null, ruang: 'Lab Lain' },
  ];
  const assigned = new Set(['lab-a']);
  const filtered = filterSessionsForAsprak(sessions, labs, assigned);
  assert.deepEqual(
    filtered.map((s) => s.id),
    ['s1', 's3'],
  );
  assert.equal(isSessionInLabs(sessions[1], labs, assigned), false);
});
