// src/screens/AsprakSessionScreen.tsx
// Halaman Sesi Asprak (Sprint 4 - Programmer 2):
// - Menampilkan lab tanggung jawab Asprak (dari koleksi labMembers yang diisi Aslab).
// - Menampilkan daftar praktikan di lab miliknya secara read-only (tidak bisa memindah/mengubah distribusi lab).
// - Menampilkan daftar kelas/jadwal/sesi HANYA pada lab miliknya dengan kontrol Buka/Tutup sesi realtime.
import { Feather } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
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
  FIXED_FINE_NOMINAL,
  formatRupiah,
  getLabGraceMinutes,
  parseSessionStartLocal,
} from '../services/denda/billingService';
import { setSessionStatus } from '../services/sessionControlService';
import { color, font, radius, sessionStatusColor } from '../theme/tokens';
import { Lab, Session, SessionStatus } from '../types';
import { labelHari, toLocalDate } from '../utils/dateId';
import { formatJam } from '../utils/formatTime';
import { kelasLabel } from '../utils/kelas';

type StatusFilter = 'ALL' | SessionStatus;
type PendingAction = { session: Session; next: 'DIBUKA' | 'DITUTUP' } | null;

function formatCutoff(session: Session, lab?: Lab): string {
  const start = parseSessionStartLocal(session.tanggal, session.jamMulai);
  const grace = getLabGraceMinutes(lab);
  if (!start) return `${session.jamMulai} (+${grace} mnt)`;
  const cutoff = new Date(start.getTime() + grace * 60000);
  return `${formatJam(cutoff.toISOString())} (toleransi ${grace} mnt)`;
}

export default function AsprakSessionScreen() {
  const { currentUser, role, sessions, sessionsError } = useApp();
  const isAsprak = role === 'ASISTEN';
  const uid = currentUser?.id;

  const {
    labs,
    assignedLabs,
    assignedLabIds,
    praktikanMembers,
    filterSessions,
    loading: scopeLoading,
    error: scopeError,
  } = useAsprakScope(uid, isAsprak);

  const { data: attendances } = useAllAttendances(isAsprak);
  const { data: fines } = useAllFines(isAsprak);
  const now = useNow(30000);

  const [selectedLabId, setSelectedLabId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [pending, setPending] = useState<PendingAction>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const scopedSessions = useMemo(() => filterSessions(sessions), [filterSessions, sessions]);

  const visibleSessions = useMemo(() => {
    return scopedSessions
      .filter((s) => {
        if (selectedLabId !== 'ALL') {
          const sid = resolveSessionLabId(s, labs);
          if (sid !== selectedLabId) return false;
        }
        if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => `${a.tanggal} ${a.jamMulai}`.localeCompare(`${b.tanggal} ${b.jamMulai}`));
  }, [scopedSessions, selectedLabId, statusFilter, labs]);

  const visibleRoster = useMemo(() => {
    if (selectedLabId === 'ALL') return praktikanMembers;
    return praktikanMembers.filter((m) => m.labId === selectedLabId);
  }, [praktikanMembers, selectedLabId]);

  const attendanceBySession = useMemo(() => {
    const map = new Map<string, number>();
    attendances.forEach((a) => map.set(a.sessionId, (map.get(a.sessionId) ?? 0) + 1));
    return map;
  }, [attendances]);

  const finesBySession = useMemo(() => {
    const map = new Map<string, number>();
    fines.forEach((f) => map.set(f.sessionId, (map.get(f.sessionId) ?? 0) + 1));
    return map;
  }, [fines]);

  async function confirmStatusChange() {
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
      setActionError(e instanceof Error ? e.message : 'Gagal memperbarui status sesi.');
    } finally {
      setBusy(false);
    }
  }

  if (!isAsprak) {
    return (
      <DecoratedScreen title="Sesi Asprak" tone="asisten">
        <View style={styles.card}>
          <Text style={styles.emptyTitle}>Khusus Asprak</Text>
          <Text style={styles.helper}>Halaman ini hanya tersedia untuk akun Asisten Praktikum (Asprak).</Text>
        </View>
      </DecoratedScreen>
    );
  }

  return (
    <DecoratedScreen title="Sesi Asprak" tone="asisten">
      <View style={styles.scopeNotice}>
        <Feather name="shield" size={16} color={color.purpleInk} />
        <Text style={styles.scopeText}>
          Dibatasi pada laboratorium tanggung jawabmu. Distribusi praktikan & pengaturan lab dikelola oleh Aslab.
        </Text>
      </View>

      {!!scopeError && <Text style={styles.error} accessibilityRole="alert">{scopeError}</Text>}
      {!!sessionsError && <Text style={styles.error} accessibilityRole="alert">{sessionsError}</Text>}

      <OrangePanel
        title="Lab Tanggung Jawabmu"
        right={`${assignedLabs.length} lab`}
      >
        {scopeLoading ? (
          <ActivityIndicator color={color.plum} />
        ) : assignedLabs.length === 0 ? (
          <View style={styles.emptyBlock}>
            <Text style={styles.emptyTitle}>Belum ada lab ditugaskan</Text>
            <Text style={styles.helper}>
              Minta Aslab memasukkan akunmu sebagai Asprak pada laboratorium terkait agar kelas dan sesi muncul di sini.
            </Text>
          </View>
        ) : (
          <View style={styles.labList}>
            {assignedLabs.map((lab) => {
              const count = praktikanMembers.filter((m) => m.labId === lab.id).length;
              const grace = getLabGraceMinutes(lab);
              const selected = selectedLabId === lab.id;
              return (
                <Pressable
                  key={lab.id}
                  accessibilityRole="button"
                  onPress={() => setSelectedLabId((prev) => (prev === lab.id ? 'ALL' : lab.id))}
                  style={({ pressed }) => [
                    styles.labCard,
                    selected && styles.labCardSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.labName} numberOfLines={1}>{lab.nama}</Text>
                    <StatusPill label={`${count} praktikan`} tone="info" />
                  </View>
                  <Text style={styles.labMeta}>
                    {[lab.gedung, lab.mataKuliah, kelasLabel(lab.kelas)].filter(Boolean).join(' · ')}
                  </Text>
                  <Text style={styles.labMeta}>
                    Radius {lab.radius} m · Toleransi keterlambatan {grace} menit · Denda {formatRupiah(FIXED_FINE_NOMINAL)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </OrangePanel>

      {assignedLabs.length > 0 && (
        <>
          <View style={styles.filterRow} accessibilityRole="tablist">
            {(
              [
                { key: 'ALL', label: 'Semua' },
                { key: 'BELUM_DIBUKA', label: 'Belum Dibuka' },
                { key: 'DIBUKA', label: 'Dibuka' },
                { key: 'DITUTUP', label: 'Ditutup' },
              ] as { key: StatusFilter; label: string }[]
            ).map((item) => {
              const active = statusFilter === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setStatusFilter(item.key)}
                  style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Daftar Sesi ({visibleSessions.length})</Text>
            <View style={styles.sectionActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/asisten/kontrol-sesi' as Href)}
                style={({ pressed }) => [styles.smallLinkBtn, pressed && styles.pressed]}
              >
                <Text style={styles.smallLinkText}>Kontrol Sesi</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/sesi/form')}
                style={({ pressed }) => [styles.smallPrimaryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.smallPrimaryText}>+ Sesi</Text>
              </Pressable>
            </View>
          </View>

          {visibleSessions.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.emptyTitle}>Belum ada sesi pada filter ini</Text>
              <Text style={styles.helper}>
                Buat sesi baru untuk lab tanggung jawabmu atau ubah filter status di atas.
              </Text>
            </View>
          ) : (
            visibleSessions.map((s) => {
              const labId = resolveSessionLabId(s, labs);
              const lab = labs.find((l) => l.id === labId);
              const badge = sessionStatusColor[s.status];
              const start = toLocalDate(s.tanggal, s.jamMulai);
              const hadir = attendanceBySession.get(s.id) ?? 0;
              const dendaCount = finesBySession.get(s.id) ?? 0;
              const total = (s.enrolledStudents ?? []).length;

              return (
                <View key={s.id} style={styles.sessionCard}>
                  <View style={styles.rowBetween}>
                    <View style={styles.locRow}>
                      <Feather name="map-pin" size={14} color={color.inkSoft} />
                      <Text style={styles.locText} numberOfLines={1}>
                        {lab ? `${lab.nama}, ${lab.gedung}` : s.ruang}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.text }]}>{badge.label}</Text>
                    </View>
                  </View>

                  <Text style={styles.sessionTitle}>{s.praktikum}</Text>
                  <Text style={styles.sessionMeta}>
                    {start ? labelHari(start, now) : s.tanggal} · {s.jamMulai}–{s.jamSelesai} · Kelas {s.kelas} · P{s.pertemuan}
                  </Text>
                  <Text style={styles.sessionSub}>
                    Batas tepat waktu: {formatCutoff(s, lab)}
                  </Text>
                  <Text style={styles.sessionSub}>
                    Hadir: {hadir}/{total} · Tagihan denda: {dendaCount}
                  </Text>

                  <View style={styles.actionRow}>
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
                      <Text style={styles.outlineBtnText}>Detil Sesi</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}

          <OrangePanel title="Praktikan di Lab (Read-Only)" right={`${visibleRoster.length} orang`}>
            {visibleRoster.length === 0 ? (
              <Text style={styles.helper}>
                Belum ada praktikan di lab ini. Aslab dapat menambahkan praktikan melalui fitur Bulk Insert.
              </Text>
            ) : (
              visibleRoster.map((m, idx) => {
                const lab = assignedLabs.find((l) => l.id === m.labId);
                return (
                  <View key={m.id} style={[styles.rosterRow, idx > 0 && styles.rosterBorder]}>
                    <View style={styles.flex}>
                      <Text style={styles.rosterName} numberOfLines={1}>{m.nama}</Text>
                      <Text style={styles.rosterSub}>
                        NIM {m.nim}
                        {lab ? ` · ${lab.nama}` : ''}
                        {m.kelas ? ` · ${kelasLabel(m.kelas)}` : ''}
                        {m.mataKuliah ? ` · ${m.mataKuliah}` : ''}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </OrangePanel>
        </>
      )}

      <ConfirmDialog
        visible={!!pending}
        title={pending?.next === 'DIBUKA' ? 'Buka sesi presensi?' : 'Tutup sesi presensi?'}
        message={
          pending
            ? pending.next === 'DIBUKA'
              ? `Praktikan ${pending.session.praktikum} kelas ${pending.session.kelas} dapat langsung melakukan presensi.`
              : `Setelah ditutup, praktikan tidak dapat presensi lagi pada sesi ${pending.session.praktikum}.`
            : ''
        }
        confirmLabel={pending?.next === 'DIBUKA' ? 'Buka' : 'Tutup'}
        danger={pending?.next === 'DITUTUP'}
        busy={busy}
        error={actionError}
        onConfirm={confirmStatusChange}
        onCancel={() => !busy && setPending(null)}
      />
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  scopeNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: color.lavenderSoft,
    borderRadius: radius.input,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  scopeText: { flex: 1, fontFamily: font.medium, fontSize: 12, lineHeight: 17, color: color.purpleInk },
  error: {
    fontFamily: font.medium,
    fontSize: 13,
    color: color.danger,
    backgroundColor: color.dangerSoft,
    borderRadius: radius.sm,
    padding: 12,
  },
  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 18,
    gap: 6,
  },
  emptyBlock: { gap: 4 },
  emptyTitle: { fontFamily: font.display, fontSize: 18, color: color.ink },
  helper: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },
  labList: { gap: 10 },
  labCard: {
    backgroundColor: color.surface,
    borderRadius: radius.input,
    borderWidth: 1.5,
    borderColor: color.divider,
    padding: 12,
    gap: 4,
  },
  labCardSelected: { borderColor: color.plum, backgroundColor: color.lavenderSoft },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  labName: { flex: 1, fontFamily: font.display, fontSize: 17, color: color.ink },
  labMeta: { fontFamily: font.regular, fontSize: 12, color: color.inkSoft },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderWidth: 1,
    borderColor: color.lavender,
  },
  chipActive: { backgroundColor: color.plum, borderColor: color.plum },
  chipText: { fontFamily: font.semibold, fontSize: 12, color: color.purpleInk },
  chipTextActive: { color: color.onDark },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { fontFamily: font.display, fontSize: 20, color: color.ink },
  sectionActions: { flexDirection: 'row', gap: 8 },
  smallLinkBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.purpleInk,
    backgroundColor: color.card,
  },
  smallLinkText: { fontFamily: font.semibold, fontSize: 12, color: color.purpleInk },
  smallPrimaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: color.plum,
  },
  smallPrimaryText: { fontFamily: font.semibold, fontSize: 12, color: color.onDark },
  sessionCard: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    padding: 18,
    gap: 6,
  },
  locRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  locText: { flex: 1, fontFamily: font.regular, fontSize: 12, color: color.inkSoft },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { fontFamily: font.semibold, fontSize: 11 },
  sessionTitle: { fontFamily: font.display, fontSize: 22, lineHeight: 28, color: color.ink },
  sessionMeta: { fontFamily: font.medium, fontSize: 13, color: color.inkSoft },
  sessionSub: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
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
  rosterRow: { paddingVertical: 10 },
  rosterBorder: { borderTopWidth: 1, borderTopColor: color.divider },
  rosterName: { fontFamily: font.semibold, fontSize: 14, color: color.ink },
  rosterSub: { fontFamily: font.regular, fontSize: 12, color: color.muted },
});
