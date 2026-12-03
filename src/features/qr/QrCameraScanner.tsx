// src/features/qr/QrCameraScanner.tsx
// praktikan: memindai qr presensi dari asprak, lalu diteruskan ke halaman presensi
// (cek radius lokasi + denda tetap berjalan di sana).
// file ini mengimpor expo-camera (modul native), jadi hanya dimuat lewat QrScanScreen
// kalau modul kamera sudah ada di apk.
import { Feather } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { DecoratedScreen } from '../../components/ui/DecoratedScreen';
import { color, font, radius } from '../../theme/tokens';
import { parseQrPayload } from '../../utils/qrPayload';

export function QrCameraScanner() {
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState('');
  const handled = useRef(false); // kamera bisa mengirim hasil scan berkali-kali

  function onScanned({ data }: { data: string }) {
    if (handled.current) return;
    const payload = parseQrPayload(data);
    if (!payload) {
      setError('QR ini bukan QR presensi ASSIST. Pindai QR yang ditunjukkan Asprak.');
      return;
    }
    handled.current = true;
    router.replace({ pathname: '/presensi/[id]', params: { id: payload.sessionId, k: payload.kode } });
  }

  if (!permission) {
    return (
      <DecoratedScreen title="Scan QR" tone="praktikan">
        <View style={styles.card}>
          <ActivityIndicator color={color.plum} />
        </View>
      </DecoratedScreen>
    );
  }

  if (!permission.granted) {
    return (
      <DecoratedScreen title="Scan QR" tone="praktikan">
        <View style={styles.card}>
          <Text style={styles.title}>Izinkan kamera</Text>
          <Text style={styles.body}>Kamera dipakai untuk memindai QR presensi yang ditunjukkan Asprak.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => (permission.canAskAgain ? requestPermission() : Linking.openSettings())}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          >
            <Text style={styles.primaryText}>{permission.canAskAgain ? 'Izinkan Kamera' : 'Buka Pengaturan'}</Text>
          </Pressable>
        </View>
      </DecoratedScreen>
    );
  }

  return (
    <DecoratedScreen title="Scan QR" tone="praktikan">
      <View style={styles.cameraWrap}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={onScanned}
        />
        <View pointerEvents="none" style={styles.frame} />
      </View>
      <View style={styles.card}>
        <View style={styles.row}>
          <Feather name="maximize" size={20} color={color.purpleInk} />
          <Text style={[styles.body, styles.flex]}>Arahkan kamera ke QR presensi di layar Asprak.</Text>
        </View>
        {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      </View>
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 20,
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: font.display, fontSize: 24, lineHeight: 30, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 14, lineHeight: 21, color: color.inkSoft },
  error: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.danger, backgroundColor: color.dangerSoft, borderRadius: radius.sm, padding: 12 },
  cameraWrap: {
    aspectRatio: 1,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: { width: '65%', aspectRatio: 1, borderWidth: 3, borderColor: color.onDark, borderRadius: radius.tile },
  primary: {
    minHeight: 50,
    marginTop: 8,
    borderRadius: radius.pill,
    backgroundColor: color.plum,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontFamily: font.display, fontSize: 18, color: color.onDark },
});
