// Data dummy untuk demo ASSIST di project Firebase asli (Admin SDK, melewati rules).
//
// Pemakaian (dari folder root project, butuh notifier/serviceAccountKey.json):
//   node notifier/seedDemo.js          -> buat/segarkan data demo (bisa diulang sebelum demo)
//   node notifier/seedDemo.js --hapus  -> hapus semua data demo (akun, kelas, sesi, presensi, denda)
//
// Setiap kali dijalankan, presensi/izin/denda/pembayaran milik sesi demo dikosongkan dan jam sesi
// dihitung ulang dari waktu sekarang, jadi alur "presensi terlambat -> denda -> bayar" selalu siap.
//
// Model: lab = ruang fisik; kelas = (ruang, mata kuliah, kelas) disimpan di labMembers.
// Lab yang sudah ada dipakai apa adanya (dicari lewat nama). Lab yang belum ada dibuat dari preset.
const path = require('path');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldPath } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { kelasSlot, normalizeKelas } = require('../src/services/denda/dendaCore');

const HAPUS = process.argv.includes('--hapus');
const PASSWORD = 'demo12345';
const PREFIX = 'demo-';

const keyPath =
  process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(__dirname, 'serviceAccountKey.json');
let serviceAccount;
try {
  serviceAccount = require(keyPath);
} catch {
  console.error(`File kunci tidak ditemukan: ${keyPath}`);
  process.exit(1);
}
initializeApp({ credential: cert(serviceAccount) });
const db = getFirestore();
const auth = getAuth();

// ---------- Data demo ----------
// Koordinat dari src/data/labPresets.ts. Hanya dipakai jika lab dengan nama ini belum ada.
const LAB_PRESETS = {
  'Lab AP': { latitude: -7.049046, longitude: 110.441702 },
  'Lab B': { latitude: -7.048303, longitude: 110.440741 },
  'Lab C': { latitude: -7.0482269, longitude: 110.4408514 },
};

const ACCOUNTS = [
  { key: 'aslab', email: 'aslab@assist.demo', nama: 'Aslab Demo', nim: '24060121140001', role: 'ASLAB' },
  { key: 'asWebA', email: 'asprak.weba@assist.demo', nama: 'Rina Asprak', nim: '24060122140010', role: 'ASISTEN' },
  { key: 'asWebB', email: 'asprak.webb@assist.demo', nama: 'Andi Asprak', nim: '24060122140011', role: 'ASISTEN' },
  { key: 'asBD', email: 'asprak.bd@assist.demo', nama: 'Dewi Asprak', nim: '24060122140012', role: 'ASISTEN' },
  { key: 'p1', email: 'budi@assist.demo', nama: 'Budi Santoso', nim: '24060124140001', role: 'PRAKTIKAN' },
  { key: 'p2', email: 'siti@assist.demo', nama: 'Siti Aminah', nim: '24060124140002', role: 'PRAKTIKAN' },
  { key: 'p3', email: 'rizky@assist.demo', nama: 'Rizky Pratama', nim: '24060124140003', role: 'PRAKTIKAN' },
  { key: 'p4', email: 'nadia@assist.demo', nama: 'Nadia Putri', nim: '24060124140004', role: 'PRAKTIKAN' },
  { key: 'p5', email: 'fajar@assist.demo', nama: 'Fajar Nugroho', nim: '24060124140005', role: 'PRAKTIKAN' },
  { key: 'p6', email: 'laras@assist.demo', nama: 'Laras Wulan', nim: '24060124140006', role: 'PRAKTIKAN' },
];

// Satu kelas = satu ruang. Budi ikut 2 mata kuliah (Web A dan Basis Data A).
const CLASSES = [
  { id: 'weba', lab: 'Lab B', mataKuliah: 'Pemrograman Web', kelas: 'A', asprak: 'asWebA', praktikan: ['p1', 'p2', 'p3'] },
  { id: 'webb', lab: 'Lab C', mataKuliah: 'Pemrograman Web', kelas: 'B', asprak: 'asWebB', praktikan: ['p4', 'p5'] },
  { id: 'bda', lab: 'Lab AP', mataKuliah: 'Basis Data', kelas: 'A', asprak: 'asBD', praktikan: ['p1', 'p4', 'p6'] },
];

// Jadwal relatif terhadap sekarang (menit). status BELUM_DIBUKA kecuali disebut lain.
const SESSIONS = [
  // Sudah lewat jam mulai + toleransi -> praktikan yang presensi kena denda Rp5.000.
  { id: 'weba-p3', kelas: 'weba', pertemuan: 3, materi: 'Form & Validasi', mulai: -30, durasi: 150 },
  { id: 'weba-p4', kelas: 'weba', pertemuan: 4, materi: 'REST API', mulai: 24 * 60, durasi: 120 },
  // Masih akan datang hari ini -> presensi tepat waktu / ajukan izin.
  { id: 'webb-p3', kelas: 'webb', pertemuan: 3, materi: 'Form & Validasi', mulai: 60, durasi: 120 },
  // Kemarin, sudah ditutup -> muncul di riwayat dashboard Aslab.
  { id: 'bda-p2', kelas: 'bda', pertemuan: 2, materi: 'Normalisasi', mulai: -24 * 60, durasi: 120, status: 'DITUTUP' },
  { id: 'bda-p3', kelas: 'bda', pertemuan: 3, materi: 'Join & Subquery', mulai: 0, durasi: 120 },
];

// ---------- Utilitas ----------
const pad = (n) => String(n).padStart(2, '0');
const tanggalOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const jamOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Jam selesai tidak boleh melewati tengah malam (sesi tersimpan per tanggal).
function jadwal(mulaiMenit, durasi) {
  const start = new Date(Date.now() + mulaiMenit * 60000);
  start.setSeconds(0, 0);
  let end = new Date(start.getTime() + durasi * 60000);
  if (tanggalOf(end) !== tanggalOf(start)) {
    end = new Date(start);
    end.setHours(23, 59, 0, 0);
  }
  return { tanggal: tanggalOf(start), jamMulai: jamOf(start), jamSelesai: jamOf(end) };
}

async function ensureUser(acc) {
  let uid;
  try {
    uid = (await auth.getUserByEmail(acc.email)).uid;
    await auth.updateUser(uid, { password: PASSWORD, displayName: acc.nama });
  } catch (err) {
    if (err.code !== 'auth/user-not-found') throw err;
    uid = (await auth.createUser({ email: acc.email, password: PASSWORD, displayName: acc.nama })).uid;
  }
  await db.collection('users').doc(uid).set(
    { nama: acc.nama, nim: acc.nim, email: acc.email, role: acc.role },
    { merge: true },
  );
  return uid;
}

async function ensureLab(nama, aslabUid) {
  const snap = await db.collection('labs').get();
  const found = snap.docs.find((d) => String(d.data().nama || '').trim().toLowerCase() === nama.toLowerCase());
  if (found) return { id: found.id, nama: found.data().nama };
  const preset = LAB_PRESETS[nama];
  const id = `${PREFIX}${nama.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  await db.collection('labs').doc(id).set({
    nama,
    gedung: 'Departemen Informatika',
    deskripsi: 'Dibuat oleh seedDemo',
    latitude: preset.latitude,
    longitude: preset.longitude,
    radius: 50,
    toleransiMenit: 15,
    diperbaruiOleh: aslabUid,
    diperbaruiPada: new Date().toISOString(),
  });
  console.log(`lab baru  ${nama} (${id})`);
  return { id, nama };
}

// Hapus dokumen yang id-nya diawali "demo-" (presensi & denda ber-id {sessionId}_{uid}).
async function deleteByIdPrefix(col) {
  const snap = await db
    .collection(col)
    .where(FieldPath.documentId(), '>=', PREFIX)
    .where(FieldPath.documentId(), '<', `${PREFIX}`)
    .get();
  await deleteDocs(snap.docs.map((d) => d.ref));
  return snap.size;
}

async function deleteByField(col, field) {
  const snap = await db.collection(col).where(field, '>=', PREFIX).where(field, '<', `${PREFIX}`).get();
  await deleteDocs(snap.docs.map((d) => d.ref));
  return snap.size;
}

async function deleteDocs(refs) {
  for (let i = 0; i < refs.length; i += 450) {
    const batch = db.batch();
    refs.slice(i, i + 450).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

async function clearActivity() {
  const n = {
    presensi: await deleteByIdPrefix('attendances'),
    denda: await deleteByIdPrefix('fines'),
    izin: await deleteByField('permissions', 'sessionId'),
    pembayaran: await deleteByField('payments', 'fineId'),
  };
  console.log(`dikosongkan: ${n.presensi} presensi, ${n.denda} denda, ${n.izin} izin, ${n.pembayaran} pembayaran`);
}

// ---------- Hapus semua ----------
async function hapusSemua() {
  await clearActivity();
  const sesi = await deleteByIdPrefix('sessions');
  const jadwalLab = await deleteByIdPrefix('labSchedule');
  const reviews = await deleteByField('reviews', 'sessionId').catch(() => 0);
  let akun = 0;
  let anggota = 0;
  for (const acc of ACCOUNTS) {
    let uid;
    try {
      uid = (await auth.getUserByEmail(acc.email)).uid;
    } catch {
      continue;
    }
    const members = await db.collection('labMembers').where('uid', '==', uid).get();
    await deleteDocs(members.docs.map((d) => d.ref));
    anggota += members.size;
    await db.collection('users').doc(uid).delete();
    await auth.deleteUser(uid);
    akun += 1;
  }
  const labs = await deleteByIdPrefix('labs');
  console.log(`dihapus: ${akun} akun, ${anggota} keanggotaan, ${sesi} sesi, ${jadwalLab} jadwal lab, ${reviews} kesan, ${labs} lab demo`);
}

// ---------- Buat / segarkan ----------
async function seed() {
  const uid = {};
  for (const acc of ACCOUNTS) uid[acc.key] = await ensureUser(acc);
  const accByKey = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
  console.log(`akun siap: ${ACCOUNTS.length}`);

  const now = new Date().toISOString();
  const classInfo = {};
  for (const c of CLASSES) {
    const lab = await ensureLab(c.lab, uid.aslab);
    const kelas = normalizeKelas(c.kelas);
    const slot = kelasSlot(c.mataKuliah, kelas);
    classInfo[c.id] = { ...c, lab, kelas, slot };

    const peserta = [
      { key: c.asprak, peran: 'ASPRAK' },
      ...c.praktikan.map((key) => ({ key, peran: 'PRAKTIKAN' })),
    ];
    for (const p of peserta) {
      const acc = accByKey[p.key];
      await db.collection('labMembers').doc(`${lab.id}_${slot}_${uid[p.key]}`).set({
        labId: lab.id,
        uid: uid[p.key],
        peran: p.peran,
        nama: acc.nama,
        nim: acc.nim,
        email: acc.email,
        kelas,
        mataKuliah: c.mataKuliah,
        slot,
        ditambahkanOleh: uid.aslab,
        ditambahkanPada: now,
      });
    }
  }
  console.log(`kelas siap: ${CLASSES.length}`);

  await clearActivity();

  for (const s of SESSIONS) {
    const c = classInfo[s.kelas];
    const id = `${PREFIX}${s.id}`;
    const waktu = jadwal(s.mulai, s.durasi);
    const status = s.status || 'BELUM_DIBUKA';
    const asprakUid = uid[c.asprak];
    const ditutup = status === 'DITUTUP' ? new Date(Date.now() + (s.mulai + s.durasi) * 60000).toISOString() : null;
    await db.collection('sessions').doc(id).set({
      praktikum: c.mataKuliah,
      kelas: c.kelas,
      ...waktu,
      ruang: c.lab.nama,
      labId: c.lab.id,
      pertemuan: s.pertemuan,
      materi: s.materi,
      status,
      dibukaPada: ditutup ? new Date(Date.now() + s.mulai * 60000).toISOString() : null,
      ditutupPada: ditutup,
      dibukaOleh: ditutup ? asprakUid : null,
      dibuatOleh: asprakUid,
      enrolledStudents: c.praktikan.map((k) => uid[k]),
    });
    await db.collection('labSchedule').doc(id).set({
      labId: c.lab.id,
      ruang: c.lab.nama,
      praktikum: c.mataKuliah,
      kelas: c.kelas,
      pertemuan: s.pertemuan,
      ...waktu,
      status,
    });
    console.log(`sesi      ${c.mataKuliah} ${c.kelas} P${s.pertemuan} · ${c.lab.nama} · ${waktu.tanggal} ${waktu.jamMulai}-${waktu.jamSelesai} · ${status}`);
  }

  console.log('');
  console.log(`Selesai. Password semua akun demo: ${PASSWORD}`);
  for (const acc of ACCOUNTS) console.log(`  ${acc.role.padEnd(9)} ${acc.email.padEnd(26)} ${acc.nama}`);
}

(HAPUS ? hapusSemua() : seed()).catch((err) => {
  console.error(err);
  process.exit(1);
});
