// src/screens/PaymentScreen.tsx
// Denda & Pembayaran (praktikan): daftar tagihan denda keterlambatan dan tombol bayar via Midtrans.
// Status tagihan hanya berubah dari server pembayaran (webhook Midtrans), jadi halaman ini
// cukup mendengarkan Firestore secara realtime. Pembayaran tidak mengubah status kehadiran.
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { PillButton } from '../components/ui/PillButton';
import { PillTone, StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import {
    FINE_STATUS_LABEL,
    formatRupiah,
    listenMyFines,
    payFine,
    syncPaymentStatus,
} from '../services/paymentService';
import { color, font, radius } from '../theme/tokens';
import { Fine, FineStatus, PaymentStatus } from '../types';
import { formatJam, formatTanggal } from '../utils/formatTime';

const FINE_TONE: Record<FineStatus, PillTone> = {
  BELUM_DIBAYAR: 'danger',
  MENUNGGU_PEMBAYARAN: 'warning',
  LUNAS: 'success',
};

// Pesan setelah praktikan kembali dari halaman pembayaran Midtrans.
function showResult(status: PaymentStatus | null) {
  if (status === 'SUCCESS') {
    Alert.alert('Pembayaran berhasil', 'Denda sudah lunas. Bukti tersimpan di Riwayat Pembayaran.');
  } else if (status === 'FAILED') {
    Alert.alert('Pembayaran gagal', 'Transaksi gagal atau kedaluwarsa. Silakan coba bayar lagi.');
  } else if (status === 'PENDING') {
    Alert.alert(
      'Menunggu pembayaran',
      'Selesaikan pembayaran sesuai instruksi (mis. VA atau QRIS). Status diperbarui otomatis setelah pembayaran diterima.',
    );
  }
  // null: server belum bisa dicek; status tetap diperbarui otomatis lewat webhook.
}

export default function PaymentScreen() {
  const { currentUser } = useApp();
  const uid = currentUser?.id;
  const [fines, setFines] = useState<Fine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return undefined;
    setLoading(true);
    return listenMyFines(
      uid,
      (list) => {
        setFines(list);
        setError(null);
        setLoading(false);
      },
      () => {
        setError('Gagal memuat tagihan. Periksa koneksi internet.');
        setLoading(false);
      },
    );
  }, [uid]);

  // Saat aplikasi kembali aktif (mis. setelah bayar di aplikasi e-wallet), cek ulang
  // transaksi yang masih menunggu. Gagal diam-diam: webhook tetap jadi sumber utama.
  const pendingOrders = useMemo(
    () => fines.filter((f) => f.status === 'MENUNGGU_PEMBAYARAN' && f.paymentOrderId).map((f) => f.paymentOrderId as string),
    [fines],
  );
  const pendingRef = useRef(pendingOrders);
  pendingRef.current = pendingOrders;

  const syncPending = useCallback(() => {
    pendingRef.current.forEach((orderId) => {
      syncPaymentStatus(orderId).catch(() => {});
    });
  }, []);

  useEffect(() => {
    syncPending();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncPending();
    });
    return () => sub.remove();
  }, [syncPending]);

  const unpaid = fines.filter((f) => f.status !== 'LUNAS');
  const totalUnpaid = unpaid.reduce((sum, f) => sum + (f.nominal || 0), 0);

  async function onPay(fine: Fine) {
    if (busyId) return;
    setBusyId(fine.id);
    try {
      const { status } = await payFine(fine.id);
      showResult(status);
    } catch (e) {
      Alert.alert('Tidak bisa memproses pembayaran', e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <DecoratedScreen title="Denda & Pembayaran" tone="praktikan">
      <View style={styles.summary}>
        <Text style={styles.summaryLabel}>Total belum dibayar</Text>
        <Text style={styles.summaryValue}>{formatRupiah(totalUnpaid)}</Text>
        <Text style={styles.summaryNote}>
          {unpaid.length === 0 ? 'Tidak ada tagihan aktif.' : `${unpaid.length} tagihan perlu dibayar.`}
        </Text>
        <PillButton
          label="Riwayat Pembayaran"
          variant="soft"
          onPress={() => router.push('/pembayaran/riwayat')}
          style={styles.historyBtn}
        />
      </View>

      <View style={styles.note}>
        <Text style={styles.noteText}>
          Denda dikenakan karena presensi melewati batas toleransi. Membayar denda tidak mengubah status
          kehadiranmu.
        </Text>
        <Text style={styles.noteText}>Mode uji (Sandbox): tidak ada uang sungguhan yang dipotong.</Text>
      </View>

      <Text style={styles.section}>Tagihan</Text>

      {error ? (
        <Text style={styles.error} accessibilityRole="alert">{error}</Text>
      ) : loading ? (
        <ActivityIndicator color={color.purpleDeep} />
      ) : fines.length === 0 ? (
        <Text style={styles.helper}>Belum ada tagihan denda. Pertahankan presensi tepat waktu!</Text>
      ) : (
        fines.map((f) => {
          const busy = busyId === f.id;
          return (
            <View key={f.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.title} numberOfLines={1}>{f.praktikum}</Text>
                <StatusPill label={FINE_STATUS_LABEL[f.status]} tone={FINE_TONE[f.status]} />
              </View>
              <Text style={styles.sub}>
                Pertemuan {f.pertemuan} · Terlambat {f.menitTerlambat} menit
              </Text>
              <Text style={styles.sub}>
                Ditagih {formatTanggal(f.dibuatPada)}, {formatJam(f.dibuatPada)}
              </Text>
              {f.status === 'LUNAS' && f.dibayarPada && (
                <Text style={styles.paid}>
                  Dibayar {formatTanggal(f.dibayarPada)}, {formatJam(f.dibayarPada)}
                </Text>
              )}

              <View style={styles.cardBottom}>
                <Text style={styles.amount}>{formatRupiah(f.nominal)}</Text>
                {f.status !== 'LUNAS' && (
                  <View style={styles.payWrap}>
                    {busy ? (
                      <View style={styles.busy}>
                        <ActivityIndicator color={color.onDark} size="small" />
                      </View>
                    ) : (
                      <PillButton
                        label={f.status === 'MENUNGGU_PEMBAYARAN' ? 'Lanjutkan Bayar' : 'Bayar'}
                        onPress={() => onPay(f)}
                        disabled={!!busyId}
                      />
                    )}
                  </View>
                )}
              </View>
            </View>
          );
        })
      )}

      {fines.some((f) => f.status === 'MENUNGGU_PEMBAYARAN') && (
        <Pressable accessibilityRole="button" onPress={syncPending} hitSlop={8}>
          <Text style={styles.refresh}>Sudah bayar tapi status belum berubah? Ketuk untuk cek ulang.</Text>
        </Pressable>
      )}
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  summary: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 20,
    gap: 4,
  },
  summaryLabel: { fontFamily: font.medium, fontSize: 14, color: color.inkSoft },
  summaryValue: { fontFamily: font.display, fontSize: 40, lineHeight: 46, color: color.plum },
  summaryNote: { fontFamily: font.regular, fontSize: 13, color: color.muted },
  historyBtn: { flex: 0, alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 16 },

  note: { backgroundColor: color.lavenderSoft, borderRadius: radius.input, padding: 14, gap: 4 },
  noteText: { fontFamily: font.regular, fontSize: 12, lineHeight: 18, color: color.purpleInk },

  section: { fontFamily: font.display, fontSize: 22, color: color.ink, marginTop: 4 },
  helper: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },
  error: {
    fontFamily: font.medium,
    fontSize: 13,
    color: color.danger,
    backgroundColor: color.dangerSoft,
    borderRadius: radius.sm,
    padding: 12,
  },

  card: {
    backgroundColor: color.surface,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 16,
    gap: 3,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontFamily: font.display, fontSize: 20, color: color.ink },
  sub: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  paid: { fontFamily: font.medium, fontSize: 12, color: color.success },
  cardBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 12 },
  amount: { flex: 1, fontFamily: font.display, fontSize: 22, color: color.plum },
  payWrap: { width: 150 },
  busy: {
    minHeight: 36,
    borderRadius: radius.button,
    backgroundColor: color.purpleDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refresh: {
    fontFamily: font.medium,
    fontSize: 12,
    color: color.purpleDeep,
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
});