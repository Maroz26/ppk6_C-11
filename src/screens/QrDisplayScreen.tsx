// src/features/qr/QrDisplayScreen.tsx
// asprak: menampilkan qr presensi untuk sesi yang sedang dibuka di kelas yang dia ampu.
// dibuka dari tombol maskot di navigasi bawah (beranda asisten & profil).
import { Feather } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { useApp } from '../context/AppContext';
import { QrCode } from '../features/qr/QrCode';
import { ensureSessionSecret, listenSessionSecret, SessionSecret } from '../features/qr/sessionSecretService';
import { useAsprakScope } from '../hooks/useAsprakScope';
import { color, font, radius } from '../theme/tokens';
import { formatTanggal } from '../utils/formatTime';
import { buildQrPayload } from '../utils/qrPayload';

export default function QrDisplayScreen() {
  const { sessions, currentUser, role } = useApp();
  const isAsisten = role === 'ASISTEN';
  const { filterSessions, loading: scopeLoading } = useAsprakScope(currentUser?.id, isAsisten);

  const openSessions = useMemo(
    () => filterSessions(sessions).filter((s) => s.status === 'DIBUKA'),
    [sessions, filterSessions],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = openSessions.find((s) => s.id === selectedId) ?? openSessions[0];

  const [secret, setSecret] = useState<SessionSecret | null>(null);
  const [loadingSecret, setLoadingSecret] = useState(false);
  const [error, setError] = useState('');
  const ensured = useRef(new Set<string>());

  useEffect(() => {
    if (!selected || !currentUser?.id) return undefined;
    const sessionId = selected.id;
    const uid = currentUser.id;
    setSecret(null);
    setError('');
    setLoadingSecret(true);
    return listenSessionSecret(
      sessionId,
      (data) => {
        if (data) {
          setSecret(data);
          setLoadingSecret(false);
          return;
        }
        // sesi dibuka sebelum fitur qr ada: buat kodenya sekali
        if (ensured.current.has(sessionId)) return;
        ensured.current.add(sessionId);
        ensureSessionSecret(sessionId, uid).catch(() => {
          setLoadingSecret(false);
          setError('Kode QR gagal dibuat. Periksa koneksi lalu buka halaman ini lagi.');
        });
      },
      () => {
        setLoadingSecret(false);
        setError('Kode QR tidak dapat dimuat. Periksa koneksi lalu coba lagi.');
      },
    );
  }, [selected?.id, currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isAsisten) {
    return (
      <DecoratedScreen title="QR Presensi" tone="asisten">
        <View style={styles.card}>
          <Text style={styles.title}>Khusus asisten praktikum</Text>
          <Text style={styles.body}>QR presensi hanya ditampilkan untuk Asprak yang mengampu kelas.</Text>
        </View>
      </DecoratedScreen>
    );
  }

  return (
    <DecoratedScreen title="QR Presensi" tone="asisten">
      {scopeLoading ? (
        <View style={styles.card}>
          <ActivityIndicator color={color.plum} />
        </View>
      ) : !selected ? (
        <View style={styles.card}>
          <Text style={styles.title}>Belum ada sesi dibuka</Text>
          <Text style={styles.body}>
            Buka presensi salah satu sesi kelas yang kamu ampu, lalu tekan tombol maskot lagi untuk menampilkan QR.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/asisten/kontrol-sesi' as Href)}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          >
            <Text style={styles.primaryText}>Ke Kontrol Sesi</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {openSessions.length > 1 && (
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Pilih sesi">
              {openSessions.map((s) => {
                const active = s.id === selected.id;
                return (
                  <Pressable
                    key={s.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedId(s.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {s.praktikum} {s.kelas} · P{s.pertemuan}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.title}>{selected.praktikum}</Text>
            <Text style={styles.body}>
              Kelas {selected.kelas} · Pertemuan {selected.pertemuan} · {formatTanggal(selected.tanggal)} · {selected.jamMulai} - {selected.jamSelesai}
            </Text>

            <View style={styles.qrWrap}>
              {secret ? (
                <QrCode value={buildQrPayload(selected.id, secret.kode)} size={260} />
              ) : loadingSecret ? (
                <ActivityIndicator color={color.plum} />
              ) : (
                <Feather name="alert-triangle" size={32} color={color.danger} />
              )}
            </View>

            {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
            <Text style={styles.hint}>
              Tunjukkan QR ini ke praktikan. Praktikan memindai lewat tombol maskot, lalu presensi tetap dicek radius lokasinya. QR tidak berlaku lagi setelah sesi ditutup.
            </Text>
          </View>
        </>
      )}
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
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
  hint: { fontFamily: font.regular, fontSize: 12, lineHeight: 18, color: color.muted, textAlign: 'center' },
  qrWrap: { alignItems: 'center', justifyContent: 'center', minHeight: 260, marginVertical: 8 },
  error: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.danger, backgroundColor: color.dangerSoft, borderRadius: radius.sm, padding: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: color.lavenderSoft,
    borderWidth: 1.5,
    borderColor: color.purpleInk,
  },
  chipActive: { backgroundColor: color.plum, borderColor: color.plum },
  chipText: { fontFamily: font.semibold, fontSize: 13, color: color.purpleInk },
  chipTextActive: { color: color.onDark },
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
