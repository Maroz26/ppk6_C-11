// Mengisi data uji Sprint 4 ke Firebase Local Emulator (Auth + Firestore)
// tanpa menyentuh project Firebase asli tim dan tanpa serviceAccountKey.json.
// Jalankan setelah emulator aktif: node scripts/seedEmulator.js
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'ppk-praktikum-2026-395e0';
const AUTH_HOST = process.env.AUTH_EMULATOR_HOST || 'http://127.0.0.1:9099';
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || 'http://127.0.0.1:8080';
const LAB_LAT = Number.isFinite(Number(process.env.LAB_LAT)) && process.env.LAB_LAT !== ''
  ? Number(process.env.LAB_LAT)
  : -7.0482269;
const LAB_LNG = Number.isFinite(Number(process.env.LAB_LNG)) && process.env.LAB_LNG !== ''
  ? Number(process.env.LAB_LNG)
  : 110.4408514;

function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

async function createOrSignInUser({ email, password, displayName }) {
  const signUpRes = await fetch(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName, returnSecureToken: true }),
    },
  );
  if (signUpRes.ok) {
    const data = await signUpRes.json();
    return data.localId;
  }

  const signInRes = await fetch(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  if (!signInRes.ok) {
    const msg = await signInRes.text();
    throw new Error(`Auth emulator gagal untuk ${email}: ${msg}`);
  }
  const data = await signInRes.json();
  return data.localId;
}

// Memakai bearer "owner" agar script seed lokal melewati security rules seperti Admin SDK.
async function setDoc(col, docId, data) {
  const fields = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  const url = `${FS_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${col}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    throw new Error(`Firestore emulator gagal menulis ${col}/${docId}: ${await res.text()}`);
  }
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function localDateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function localTimeStr(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function main() {
  const asprak1Uid = await createOrSignInUser({
    email: 'asprak1@assist.test',
    password: 'password123',
    displayName: 'Asprak Lab A',
  });
  const asprak2Uid = await createOrSignInUser({
    email: 'asprak2@assist.test',
    password: 'password123',
    displayName: 'Asprak Lab B',
  });
  const praktikanUid = await createOrSignInUser({
    email: 'praktikan1@assist.test',
    password: 'password123',
    displayName: 'Praktikan Satu',
  });

  await setDoc('users', asprak1Uid, {
    nama: 'Asprak Lab A',
    nim: '24060122140010',
    email: 'asprak1@assist.test',
    role: 'ASISTEN',
  });
  await setDoc('users', asprak2Uid, {
    nama: 'Asprak Lab B',
    nim: '24060122140011',
    email: 'asprak2@assist.test',
    role: 'ASISTEN',
  });
  await setDoc('users', praktikanUid, {
    nama: 'Praktikan Satu',
    nim: '24060122140001',
    email: 'praktikan1@assist.test',
    role: 'PRAKTIKAN',
  });

  const nowIso = new Date().toISOString();
  // Koordinat default area Tembalang (FSM Undip), bisa dioverride lewat LAB_LAT / LAB_LNG.
  await setDoc('labs', 'lab-a', {
    nama: 'Lab A',
    gedung: 'Departemen Informatika',
    deskripsi: 'Lab uji Sprint 4',
    latitude: LAB_LAT,
    longitude: LAB_LNG,
    radius: 500,
    mataKuliah: 'Pemrograman Web',
    kelas: 'A',
    toleransiMenit: 5,
    diperbaruiOleh: 'aslab-seed',
    diperbaruiPada: nowIso,
  });
  await setDoc('labs', 'lab-b', {
    nama: 'Lab B',
    gedung: 'Departemen Informatika',
    deskripsi: 'Lab lain (bukan tanggung jawab Asprak 1)',
    latitude: -7.048303,
    longitude: 110.440741,
    radius: 500,
    mataKuliah: 'Basis Data',
    kelas: 'A',
    toleransiMenit: 15,
    diperbaruiOleh: 'aslab-seed',
    diperbaruiPada: nowIso,
  });

  await setDoc('labMembers', `lab-a_pemrograman-web--a_${asprak1Uid}`, {
    labId: 'lab-a',
    uid: asprak1Uid,
    peran: 'ASPRAK',
    nama: 'Asprak Lab A',
    nim: '24060122140010',
    email: 'asprak1@assist.test',
    kelas: 'A',
    mataKuliah: 'Pemrograman Web',
    slot: 'pemrograman-web--a',
    ditambahkanOleh: 'aslab-seed',
    ditambahkanPada: nowIso,
  });
  await setDoc('labMembers', `lab-a_pemrograman-web--a_${praktikanUid}`, {
    labId: 'lab-a',
    uid: praktikanUid,
    peran: 'PRAKTIKAN',
    nama: 'Praktikan Satu',
    nim: '24060122140001',
    email: 'praktikan1@assist.test',
    kelas: 'A',
    mataKuliah: 'Pemrograman Web',
    slot: 'pemrograman-web--a',
    ditambahkanOleh: 'aslab-seed',
    ditambahkanPada: nowIso,
  });
  await setDoc('labMembers', `lab-b_basis-data--a_${asprak2Uid}`, {
    labId: 'lab-b',
    uid: asprak2Uid,
    peran: 'ASPRAK',
    nama: 'Asprak Lab B',
    nim: '24060122140011',
    email: 'asprak2@assist.test',
    kelas: 'A',
    mataKuliah: 'Basis Data',
    slot: 'basis-data--a',
    ditambahkanOleh: 'aslab-seed',
    ditambahkanPada: nowIso,
  });

  const now = new Date();
  const lateStart = new Date(now.getTime() - 20 * 60000);
  const lateEnd = new Date(now.getTime() + 100 * 60000);
  const onTimeStart = new Date(now.getTime() + 10 * 60000);
  const onTimeEnd = new Date(now.getTime() + 130 * 60000);

  // Sesi 1 (Lab A): jamMulai sudah lewat 20 menit, toleransi 5 menit -> presensi akan kena denda
  await setDoc('sessions', 'sesi-lab-a-late', {
    praktikum: 'Pemrograman Web',
    kelas: 'A',
    tanggal: localDateStr(lateStart),
    jamMulai: localTimeStr(lateStart),
    jamSelesai: localTimeStr(lateEnd),
    ruang: 'Lab A',
    labId: 'lab-a',
    pertemuan: 4,
    materi: 'Uji Keterlambatan & Denda',
    status: 'BELUM_DIBUKA',
    dibukaPada: null,
    ditutupPada: null,
    dibukaOleh: null,
    dibuatOleh: asprak1Uid,
    enrolledStudents: [praktikanUid],
  });

  // Sesi 2 (Lab A): jadwal masih akan datang -> uji tepat waktu & izin bebas denda
  await setDoc('sessions', 'sesi-lab-a-ontime', {
    praktikum: 'Pemrograman Web',
    kelas: 'B',
    tanggal: localDateStr(onTimeStart),
    jamMulai: localTimeStr(onTimeStart),
    jamSelesai: localTimeStr(onTimeEnd),
    ruang: 'Lab A',
    labId: 'lab-a',
    pertemuan: 5,
    materi: 'Uji Tepat Waktu & Izin',
    status: 'BELUM_DIBUKA',
    dibukaPada: null,
    ditutupPada: null,
    dibukaOleh: null,
    dibuatOleh: asprak1Uid,
    enrolledStudents: [praktikanUid],
  });

  // Sesi 3 (Lab B): tidak boleh terlihat/dikontrol oleh Asprak 1
  await setDoc('sessions', 'sesi-lab-b', {
    praktikum: 'Basis Data',
    kelas: 'C',
    tanggal: localDateStr(onTimeStart),
    jamMulai: localTimeStr(onTimeStart),
    jamSelesai: localTimeStr(onTimeEnd),
    ruang: 'Lab B',
    labId: 'lab-b',
    pertemuan: 2,
    materi: 'Sesi Lab Lain',
    status: 'BELUM_DIBUKA',
    dibukaPada: null,
    ditutupPada: null,
    dibukaOleh: null,
    dibuatOleh: asprak2Uid,
    enrolledStudents: [],
  });

  console.log('Seed Firebase Emulator selesai!');
  console.log('Akun uji (password semua: password123):');
  console.log(`- Asprak 1 (Lab A): asprak1@assist.test  (uid: ${asprak1Uid})`);
  console.log(`- Asprak 2 (Lab B): asprak2@assist.test  (uid: ${asprak2Uid})`);
  console.log(`- Praktikan 1     : praktikan1@assist.test (uid: ${praktikanUid})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});