// src/screens/QrScanScreen.tsx
// halaman scan qr praktikan. expo-camera adalah modul native: apk dev lama belum memilikinya,
// dan import langsung membuat seluruh aplikasi crash saat start (expo-router memuat semua route).
// jadi pemindai kamera hanya dimuat kalau modul native ExpoCamera ada di apk.
import { requireOptionalNativeModule } from 'expo';
import { StyleSheet, Text, View } from 'react-native';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { color, font, radius } from '../theme/tokens';

const QrCameraScanner = requireOptionalNativeModule('ExpoCamera')
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('../features/qr/QrCameraScanner') as typeof import('../features/qr/QrCameraScanner')).QrCameraScanner
  : null;

export default function QrScanScreen() {
  if (QrCameraScanner) return <QrCameraScanner />;
  return (
    <DecoratedScreen title="Scan QR" tone="praktikan">
      <View style={styles.card}>
        <Text style={styles.title}>Kamera belum tersedia</Text>
        <Text style={styles.body}>
          Versi aplikasi ini belum mendukung pemindai QR. Pasang APK ASSIST terbaru, lalu coba lagi.
        </Text>
      </View>
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 20,
    gap: 8,
  },
  title: { fontFamily: font.display, fontSize: 24, lineHeight: 30, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 14, lineHeight: 21, color: color.inkSoft },
});