// src/screens/SessionManagementScreen.tsx
// Perluasan kontrol sesi realtime untuk Asprak (Sprint 4 - Programmer 2):
// - Hanya menampilkan dan mengontrol sesi pada laboratorium yang menjadi tanggung jawab Asprak.
// - Tombol buka/tutup sesi terhubung ke Firestore secara realtime.
// - Memantau batas toleransi keterlambatan (grace period), daftar presensi terlambat, dan tagihan denda.
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { OrangePanel } from '../components/ui/OrangePanel';
import { StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import { useAsprakScope } from '../hooks/useAsprakScope';
import { useAllAttendances } from '../hooks/useAttendanceData';
import { useAllFines } from '../hooks/useFines';
import { useNow } from '../hooks/useNow';
import { resolveSessionLabId } from '../services/asprakService';
import {
  calculateLateness,
  FIXED_FINE_NOMINAL,
  formatRupiah,
  getLabGraceMinutes,
} from '../services/denda/billingService';
import { setSessionStatus } from '../services/sessionControlService';
import { color, font, radius, sessionStatusColor } from '../theme/tokens';
import { Session } from '../types';
import { labelHari, toLocalDate } from '../utils/dateId';
import { formatJam } from '../utils/formatTime';

type Tab = 'ACTIVE' | 'CLOSED';
type Pending = { session: Session; next: 'DIBUKA' | 'DITUTUP' } | null;

export default function SessionManagementScreen() {
  const { currentUser, role, sessions, sessionsError } = useApp();
  const isAsprak = role === 'ASISTEN';
  const uid = currentUser?.id;

  const {
    labs,
    assignedLabs,
    assignedLabIds,
    filterSessions,
    loading: scopeLoading,
    error: scopeError,
  } = useAsprakScope(uid, isAsprak);

  const { data: attendances } = useAllAttendances(isAsprak);
  const { data: fines } = useAllFines(isAsprak);
  const now = useNow(15000);

  const [tab, setTab] = useState<Tab>('ACTIVE');
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const scopedSessions = useMemo(() => filterSessions(sessions), [filterSessions, sessions]);
  const scopedSessionIds = useMemo(() => new Set(scopedSessions.map((s) => s.id)), [scopedSessions]);

  const activeSessions = useMemo(
    () =>
      scopedSessions
        .filter((s) => s.status !== 'DITUTUP')
        .sort((a, b) => {
          if (a.status === 'DIBUKA' && b.status !== 'DIBUKA') return -1;
          if (a.status !== 'DIBUKA' && b.status === 'DIBUKA') return 1;
          return `${a.tanggal} ${a.jamMulai}`.localeCompare(`${b.tanggal} ${b.jamMulai}`);
        }),
    [scopedSessions],
  );

  const closedSessions = useMemo(
    () =>
      scopedSessions
        .filter((s) => s.status === 'DITUTUP')
        .sort((a, b) => `${b.tanggal} ${b.jamMulai}`.localeCompare(`${a.tanggal} ${a.jamMulai}`)),
    [scopedSessions],
  );

  const openCount = useMemo(
    () => scopedSessions.filter((s) => s.status === 'DIBUKA').length,
    [scopedSessions],
  );

  const scopedFines = useMemo(
    () => fines.filter((f) => scopedSessionIds.has(f.sessionId)),
    [fines, scopedSessionIds],
  );

  async function confirmStatus() {
    if (!pending || !uid) return;
    setBusy(true);
    setActionError('');
    try {
      await setSessionStatus(pending.session.id, pending.next, uid, {
        allowedLabIds: assignedLabIds,
        labs,
      });
      setPending(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Status sesi gagal diperbarui.');
    } finally {
      setBusy(false);
    }
  }

  if (!isAsprak) {
    return (
      <DecoratedScreen title="Kontrol Sesi" tone="asisten">
        <View style={styles.card}>
          <Text style={styles.emptyTitle}>Khusus Asprak</Text>
          <Text style={styles.helper}>Halaman kontrol sesi ini hanya tersedia untuk Asprak.</Text>
        </View>
      </DecoratedScreen>
    );
  }

  const list = tab === 'ACTIVE' ? activeSessions : closedSessions;

  return (
    <DecoratedScreen title="Kontrol Sesi" tone="asisten">
      <OrangePanel title="Ringkasan Kontrol Realtime">
        {scopeLoading ? (
          <ActivityIndicator color={color.plum} />
        ) : (
          <View style={styles.metrics}>
            <Metric label="Lab Kamu" value={String(assignedLabs.length)} />
            <Metric label="Sedang Dibuka" value={String(openCount)} />
            <Metric label="Denda Tercatat" value={String(scopedFines.length)} />
          </View>
        )}
        <Text style={styles.note}>
          Denda keterlambatan tetap {formatRupiah(FIXED_FINE_NOMINAL)} dibuat otomatis saat praktikan presensi melewati batas toleransi lab.
        </Text>
      </OrangePanel>

      {!!scopeError && <Text style={styles.error} accessibilityRole="alert">{scopeError}</Text>}
      {!!sessionsError && <Text style={styles.error} accessibilityRole="alert">{sessionsError}</Text>}

      <View style={styles.tabs} accessibilityRole="tablist">
        {(
          [
            { key: 'ACTIVE', label: `Aktif & Jadwal (${activeSessions.length})` },
            { key: 'CLOSED', label: `Ditutup (${closedSessions.length})` },
          ] as { key: Tab; label: string }[]
        ).map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(item.key)}
              style={({ pressed }) => [styles.tab, active && styles.tabActive, pressed && styles.pressed]}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {assignedLabs.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.emptyTitle}>Belum ada lab tanggung jawab</Text>
          <Text style={styles.helper}>
            Kontrol sesi dibatasi pada lab yang ditugaskan Aslab untuk akunmu.
          </Text>
        </View>
      ) : list.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.emptyTitle}>
            {tab === 'ACTIVE' ? 'Tidak ada sesi aktif atau terjadwal' : 'Belum ada sesi yang ditutup'}
          </Text>
          <Text style={styles.helper}>
            Sesi pada lab tanggung jawabmu akan tampil otomatis di sini secara realtime.
          </Text>
        </View>
      ) : (
        list.map((s) => {
          const labId = resolveSessionLabId(s, labs);
          const lab = labs.find((l) => l.id === labId);
          const grace = getLabGraceMinutes(lab);
          const badge = sessionStatusColor[s.status];
          const start = toLocalDate(s.tanggal, s.jamMulai);

          const sessionAttendances = attendances.filter((a) => a.sessionId === s.id);
          const sessionFines = fines.filter((f) => f.sessionId === s.id);
          const lateCount = sessionAttendances.filter((a) => {
            if (typeof a.terlambat === 'boolean') return a.terlambat;
            return calculateLateness({
              tanggal: s.tanggal,
              jamMulai: s.jamMulai,
              lab,
              checkInTime: a.waktu,
            }).isLate;
          }).length;
          const paidFines = sessionFines.filter((f) => f.status === 'LUNAS').length;

          const liveLateness = calculateLateness({
            tanggal: s.tanggal,
            jamMulai: s.jamMulai,
            lab,
            checkInTime: now,
          });

          return (
            <View key={s.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.labLabel} numberOfLines={1}>
                  {lab ? `${lab.nama} · ${lab.gedung}` : s.ruang}
                </Text>
                <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                  <Text style={[styles.badgeText, { color: badge.text }]}>{badge.label}</Text>
                </View>
              </View>

              <Text style={styles.title}>{s.praktikum}</Text>
              <Text style={styles.meta}>
                {start ? labelHari(start, now) : s.tanggal} · {s.jamMulai}–{s.jamSelesai} · Kelas {s.kelas} · P{s.pertemuan}
              </Text>

              <View style={styles.graceBox}>
                <Feather name="clock" size={14} color={color.purpleInk} />
                <Text style={styles.graceText}>
                  Toleransi {grace} menit
                  {liveLateness.deadlineIso ? ` (batas ${formatJam(liveLateness.deadlineIso)})` : ''}
                </Text>
              </View>

              {s.status === 'DIBUKA' && (
                <StatusPill
                  tone={liveLateness.isLate ? 'warning' : 'success'}
                  label={
                    liveLateness.isLate
                      ? `Lewat batas toleransi (+${liveLateness.menitTerlambat} mnt) · Presensi baru kena denda`
                      : 'Masih dalam batas toleransi tepat waktu'
                  }
                />
              )}

              <View style={styles.statsRow}>
                <Text style={styles.statText}>
                  Hadir: {sessionAttendances.length}/{(s.enrolledStudents ?? []).length}
                </Text>
                <Text style={styles.statText}>Terlambat: {lateCount}</Text>
                <Text style={styles.statText}>
                  Denda: {sessionFines.length} ({paidFines} lunas)
                </Text>
              </View>

              <View style={styles.actions}>
                {s.status === 'BELUM_DIBUKA' && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setActionError('');
                      setPending({ session: s, next: 'DIBUKA' });
                    }}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  >
                    <Feather name="unlock" size={16} color={color.onDark} />
                    <Text style={styles.primaryBtnText}>Buka Sesi</Text>
                  </Pressable>
                )}
                {s.status === 'DIBUKA' && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setActionError('');
                      setPending({ session: s, next: 'DITUTUP' });
                    }}
                    style={({ pressed }) => [styles.dangerBtn, pressed && styles.pressed]}
                  >
                    <Feather name="lock" size={16} color={color.onDark} />
                    <Text style={styles.primaryBtnText}>Tutup Sesi</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(`/sesi/${s.id}`)}
                  style={({ pressed }) => [styles.outlineBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.outlineBtnText}>Detil & Hadir</Text>
                </Pressable>
              </View>
            </View>
          );
        })
      )}

      <ConfirmDialog
        visible={!!pending}
        title={pending?.next === 'DIBUKA' ? 'Buka sesi sekarang?' : 'Tutup sesi sekarang?'}
        message={
          pending
            ? pending.next === 'DIBUKA'
              ? `Sesi ${pending.session.praktikum} kelas ${pending.session.kelas} dibuka secara realtime untuk presensi praktikan.`
              : `Sesi ${pending.session.praktikum} kelas ${pending.session.kelas} ditutup. Praktikan tidak bisa presensi lagi.`
            : ''
        }
        confirmLabel={pending?.next === 'DIBUKA' ? 'Buka' : 'Tutup'}
        danger={pending?.next === 'DITUTUP'}
        busy={busy}
        error={actionError}
        onConfirm={confirmStatus}
        onCancel={() => !busy && setPending(null)}
      />
    </DecoratedScreen>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: {
    flex: 1,
    backgroundColor: color.surface,
    borderRadius: radius.input,
    paddingVertical: 10,
    alignItems: 'center',
  },
  metricValue: { fontFamily: font.display, fontSize: 22, color: color.plum },
  metricLabel: { fontFamily: font.medium, fontSize: 11, color: color.muted },
  note: { fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: color.inkSoft, marginTop: 10 },
  error: {
    fontFamily: font.medium,
    fontSize: 13,
    color: color.danger,
    backgroundColor: color.dangerSoft,
    borderRadius: radius.sm,
    padding: 12,
  },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderWidth: 1,
    borderColor: color.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  tabActive: { backgroundColor: color.plum, borderColor: color.plum },
  tabText: { fontFamily: font.semibold, fontSize: 12, color: color.purpleInk },
  tabTextActive: { color: color.onDark },
  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 18,
    gap: 6,
  },
  emptyTitle: { fontFamily: font.display, fontSize: 18, color: color.ink },
  helper: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  labLabel: { flex: 1, fontFamily: font.medium, fontSize: 12, color: color.inkSoft },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { fontFamily: font.semibold, fontSize: 11 },
  title: { fontFamily: font.display, fontSize: 22, lineHeight: 28, color: color.ink },
  meta: { fontFamily: font.medium, fontSize: 13, color: color.inkSoft },
  graceBox: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  graceText: { fontFamily: font.medium, fontSize: 12, color: color.purpleInk },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  statText: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: color.plum,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dangerBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: color.danger,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: { fontFamily: font.display, fontSize: 15, color: color.onDark },
  outlineBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.purpleInk,
    backgroundColor: color.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtnText: { fontFamily: font.display, fontSize: 15, color: color.purpleInk },
});
