import { connectAuthEmulator, getAuth } from '@react-native-firebase/auth';
import { connectFirestoreEmulator, getFirestore } from '@react-native-firebase/firestore';
import { Platform } from 'react-native';

// Konfigurasi proyek (API key, project id) dibaca otomatis dari
// google-services.json saat build, jadi tidak perlu ditulis di sini.
// Semua service mengimpor auth dan db dari file ini.
export const auth = getAuth();
export const db = getFirestore();

const g = globalThis as typeof globalThis & { __assistEmulatorConnected?: boolean };

// Mode pengujian lokal tanpa menyentuh project Firebase tim:
// jalankan dengan EXPO_PUBLIC_USE_EMULATOR=true (opsional EXPO_PUBLIC_EMULATOR_HOST=<IP laptop>).
if (__DEV__ && process.env.EXPO_PUBLIC_USE_EMULATOR === 'true' && !g.__assistEmulatorConnected) {
  const defaultHost = Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1';
  const host = (process.env.EXPO_PUBLIC_EMULATOR_HOST || '').trim() || defaultHost;
  try {
    if (!auth.emulatorConfig) {
      connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    }
    connectFirestoreEmulator(db, host, 8080);
    g.__assistEmulatorConnected = true;
  } catch {
    // Abaikan jika Fast Refresh memicu ulang inisialisasi yang sudah terhubung.
  }
}