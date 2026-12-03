// Migrasi data lama ke model "lab = ruang, kelas = keanggotaan" (Sprint 4).
//
// Yang dilakukan:
// 1. labMembers dengan id lama ({labId}_{uid}) atau tanpa slot dipindah ke id baru
//    {labId}_{slot}_{uid}. Mata kuliah/kelas diambil dari dokumen anggota, kalau kosong
//    dari field lama di dokumen lab.
// 2. Field mataKuliah & kelas dihapus dari dokumen labs.
// Anggota yang mata kuliah/kelasnya tidak bisa ditentukan hanya dilaporkan (insert ulang lewat app),
// kecuali ditambah --hapus-tak-lengkap: dokumen lama itu dihapus supaya bisa di-insert ulang bersih.
//
// Pemakaian (dari folder root project):
//   node notifier/migrateKelas.js            -> uji coba, hanya menampilkan rencana
//   node notifier/migrateKelas.js --jalankan -> benar-benar menulis ke Firestore
//   node notifier/migrateKelas.js --jalankan --hapus-tak-lengkap -> juga menghapus anggota tanpa mk/kelas
const path = require('path');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { kelasSlot, normalizeKelas } = require('../src/services/denda/dendaCore');

const RUN = process.argv.includes('--jalankan');
const HAPUS = process.argv.includes('--hapus-tak-lengkap');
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

async function main() {
  console.log(RUN ? '== MODE JALANKAN (menulis ke Firestore) ==' : '== MODE UJI COBA (tidak menulis) ==');

  const labsSnap = await db.collection('labs').get();
  const labs = new Map(labsSnap.docs.map((d) => [d.id, d.data()]));

  const membersSnap = await db.collection('labMembers').get();
  const existingIds = new Set(membersSnap.docs.map((d) => d.id));
  let pindah = 0;
  let isiSlot = 0;
  let aman = 0;
  const gagal = [];

  for (const docSnap of membersSnap.docs) {
    const m = docSnap.data();
    const lab = labs.get(m.labId);
    if (!lab) {
      gagal.push(`${docSnap.id}: lab ${m.labId} tidak ada`);
      continue;
    }
    const mataKuliah = String(m.mataKuliah || lab.mataKuliah || '').trim();
    const kelas = normalizeKelas(m.kelas || lab.kelas || '');
    const slot = kelasSlot(mataKuliah, kelas);
    if (!slot) {
      gagal.push(`${docSnap.id}: ${m.nama || m.uid} (${m.peran}) di ${lab.nama} belum punya mata kuliah/kelas`);
      if (HAPUS && RUN) await docSnap.ref.delete();
      continue;
    }

    const newId = `${m.labId}_${slot}_${m.uid}`;
    const data = { ...m, mataKuliah, kelas, slot };

    if (newId === docSnap.id) {
      if (m.slot === slot && m.mataKuliah === mataKuliah && m.kelas === kelas) {
        aman += 1;
        continue;
      }
      console.log(`isi slot  ${docSnap.id}`);
      isiSlot += 1;
      if (RUN) await docSnap.ref.set(data);
      continue;
    }

    console.log(`pindah    ${docSnap.id} -> ${newId}`);
    pindah += 1;
    if (RUN) {
      const batch = db.batch();
      if (!existingIds.has(newId)) batch.set(db.collection('labMembers').doc(newId), data);
      batch.delete(docSnap.ref);
      await batch.commit();
      existingIds.add(newId);
    }
  }

  let labDibersihkan = 0;
  for (const [id, lab] of labs) {
    if (!('mataKuliah' in lab) && !('kelas' in lab)) continue;
    console.log(`bersihkan lab ${lab.nama} (${id}): hapus mataKuliah/kelas`);
    labDibersihkan += 1;
    if (RUN) {
      await db.collection('labs').doc(id).update({
        mataKuliah: FieldValue.delete(),
        kelas: FieldValue.delete(),
      });
    }
  }

  console.log('');
  console.log(`Sudah sesuai     : ${aman}`);
  console.log(`Diisi slot       : ${isiSlot}`);
  console.log(`Pindah id        : ${pindah}`);
  console.log(`Lab dibersihkan  : ${labDibersihkan}`);
  if (gagal.length) {
    console.log(`${HAPUS ? (RUN ? 'Dihapus' : 'Akan dihapus') : 'Perlu insert ulang'} (${gagal.length}):`);
    gagal.forEach((g) => console.log(`  - ${g}`));
  }
  if (!RUN) console.log('\nBelum ada yang ditulis. Jalankan lagi dengan --jalankan bila rencana di atas sudah benar.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
