// src/screens/AslabDashboardScreen.tsx
// Beranda + dashboard keberlangsungan laboratorium (Sprint 4, khusus Aslab).
// Tampilan mengikuti Figma "Home Screen Aslab": latar teal, kartu sorotan ungu dengan bunny Aslab,
// menu lavender 3 kolom, kartu putih bertepi mint, navigasi bawah tone "aslab".
// Data semuanya realtime (labs, labMembers, labSchedule, denda),
// jadi hasil bulk insert langsung muncul tanpa restart.
import { Redirect, router } from 'expo-router';
import { ReactNode, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNav } from '../components/ui/BottomNav';
import { GreetingHeader } from '../components/ui/GreetingHeader';
import { HeroCard } from '../components/ui/HeroCard';
import { aslabImages } from '../components/ui/aslabImages';
import { MenuGrid, MenuItem } from '../components/ui/MenuTile';
import { PillTone, StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import { useDenda } from '../hooks/useDenda';
import { useLabMembers } from '../hooks/useLabMembers';
import { useLabSchedule } from '../hooks/useLabSchedule';
import { useLabs } from '../hooks/useLabs';
import { useNotifications } from '../hooks/useNotifications';
import { useNow } from '../hooks/useNow';
import { color, font, layout, radius, roleTheme } from '../theme/tokens';
import {
  buildDashboard,
  dendaLabel,
  dendaTone,
  formatRupiah,
  Period,
  PERIODS,
  ScheduleRow,
} from '../utils/aslabDashboard';
import { namaHari, tanggalPendek } from '../utils/dateId';
import { formatEntryTime, STATUS_LABEL } from '../utils/labActivity';

const theme = roleTheme.aslab;
const PREVIEW_LIMIT = 6;

const SESSION_TONE: Record<'BELUM_DIBUKA' | 'DIBUKA' | 'DITUTUP', PillTone> = {
  BELUM_DIBUKA: 'info',
  DIBUKA: 'success',
  DITUTUP: 'neutral',
};

function Block({ title, right, children }: { title: string; right?: string; children: ReactNode }) {
  return (
    <View style={styles.block}>
      <View style={styles.blockHeader}>
        <Text style={styles.blockTitle} accessibilityRole="header">{title}</Text>
        {!!right && <Text style={styles.blockRight}>{right}</Text>}
      </View>
      {children}
    </View>
  );
}

// Daftar dengan batas tampil; sisanya dibuka lewat tombol "Lihat semua".
function Limited<T>({ items, render, empty }: {
  items: T[];
  render: (item: T, index: number) => ReactNode;
  empty: string;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <Text style={styles.emptyText}>{empty}</Text>;
  const shown = all ? items : items.slice(0, PREVIEW_LIMIT);
  return (
    <View style={styles.list}>
      {shown.map(render)}
      {items.length > PREVIEW_LIMIT && (
        <Pressable accessibilityRole="button" onPress={() => setAll((v) => !v)} hitSlop={6} style={styles.more}>
          <Text style={styles.moreText}>{all ? 'Tampilkan lebih sedikit' : `Lihat semua (${items.length})`}</Text>
        </Pressable>
      )}
    </View>
  );
}

export default function AslabDashboardScreen() {
  const { currentUser, role, profileReady } = useApp();
  const isAslab = role === 'ASLAB';
  const { unreadCount } = useNotifications();
  const now = useNow();

  const { labs, loading: labsLoading, error: labsError } = useLabs();
  const { members, loading: membersLoading, error: membersError } = useLabMembers(isAslab);
  const { entries, loading: scheduleLoading } = useLabSchedule();
  const { items: denda, error: dendaError } = useDenda(isAslab);

  const [period, setPeriod] = useState<Period>('MINGGU');

  const data = useMemo(
    () => buildDashboard({ labs, members, entries, denda, now, period }),
    [labs, members, entries, denda, now, period],
  );

  if (profileReady && !isAslab) return <Redirect href="/" />;

  const loading = labsLoading || membersLoading || scheduleLoading;
  const loadError = labsError || membersError;

  const menu: MenuItem[] = [
    // Kelola Lab = data ruang; Kelola Kelas = mata kuliah, kelas, asprak, praktikan.
    { key: 'kelola', label: 'Kelola Lab', image: aslabImages.iconKelolaLab, onPress: () => router.push('/aslab/lab') },
    { key: 'kelas', label: 'Kelola Kelas', feather: 'users', onPress: () => router.push('/aslab/kelas') },
    { key: 'lab', label: 'Insert Lab', feather: 'map-pin', onPress: () => router.push('/aslab/bulk?mode=lab') },
    { key: 'anggota', label: 'Insert Anggota', feather: 'user-plus', onPress: () => router.push('/aslab/bulk?mode=praktikan') },
    { key: 'jadwal', label: 'Jadwal', icon: 'jadwal', onPress: () => router.push('/asisten/jadwal') },
    { key: 'peta', label: 'Peta Lab', feather: 'map', onPress: () => router.push('/peta') },
  ];

  const scheduleRow = (row: ScheduleRow) => (
    <View key={row.entry.id} style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.rowTitle} numberOfLines={1}>{row.entry.praktikum}</Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {row.labNama} · Kelas {row.entry.kelas} · Pertemuan {row.entry.pertemuan}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>{formatEntryTime(row.entry, now)}</Text>
      </View>
      <StatusPill
        label={row.berlangsung ? 'Berlangsung' : STATUS_LABEL[row.entry.status]}
        tone={row.berlangsung ? 'success' : SESSION_TONE[row.entry.status]}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GreetingHeader
          tone="aslab"
          name={currentUser?.nama ?? ''}
          subtitle={`Aslab · NIM.${currentUser?.nim ?? '-'}`}
          onBellPress={() => router.push('/notifikasi')}
          badge={unreadCount}
        />
        <HeroCard
          variant="aslab"
          dayLabel={namaHari(now)}
          dateLabel={tanggalPendek(now)}
          summary={`${data.labCount} lab, ${data.praktikanCount} praktikan, ${data.asprakCount} asprak. Sekarang terpakai: `}
          highlight={`${data.labTerpakai} lab`}
          actionLabel="Kelola lab"
          onAction={() => router.push('/aslab/lab')}
        />
        <View style={styles.menu}>
          <MenuGrid tone="aslab" items={menu} />
        </View>
        <View style={styles.divider} />

        <Text style={styles.sectionTitle}>Dashboard laboratorium</Text>
        <View style={styles.periods} accessibilityRole="tablist">
          {PERIODS.map((p) => {
            const active = p.value === period;
            return (
              <Pressable
                key={p.value}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setPeriod(p.value)}
                style={[styles.period, active && styles.periodActive]}
              >
                <Text style={[styles.periodText, active && styles.periodTextActive]}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {loading && <ActivityIndicator color={color.ink} style={styles.loader} />}
        {!!loadError && <Text style={styles.errorText} accessibilityRole="alert">{loadError}</Text>}

        <View style={styles.stats}>
          <Stat value={data.labCount} label="Lab" />
          <Stat value={data.praktikanCount} label="Praktikan" />
          <Stat value={data.asprakCount} label="Asprak" />
          <Stat value={data.labTerpakai} label="Terpakai" />
        </View>

        <Block title="Status lab" right={`${data.labTerpakai}/${data.labCount} terpakai`}>
          <Limited
            items={data.labStatus}
            empty="Belum ada laboratorium. Tambahkan lewat Kelola Lab atau Insert Lab."
            render={({ lab, activity, praktikan, asprak }) => (
              <View key={lab.id} style={styles.row}>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{lab.nama}</Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {activity.current
                      ? `${activity.current.praktikum} · Kelas ${activity.current.kelas}`
                      : activity.next
                        ? `Berikutnya: ${activity.next.praktikum}, ${formatEntryTime(activity.next, now)}`
                        : 'Tidak ada jadwal mendatang'}
                  </Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {praktikan} praktikan · {asprak} asprak
                    {lab.gedung ? ` · ${lab.gedung}` : ''}
                  </Text>
                </View>
                <StatusPill
                  label={activity.occupied ? 'Terpakai' : activity.next ? 'Akan datang' : 'Kosong'}
                  tone={activity.occupied ? 'success' : activity.next ? 'info' : 'neutral'}
                />
              </View>
            )}
          />
        </Block>

        <Block title="Jadwal berlangsung & akan datang" right={`${data.jadwal.length} sesi`}>
          <Limited items={data.jadwal} render={scheduleRow} empty="Tidak ada jadwal pada periode ini." />
        </Block>

        <Block title="Riwayat kegiatan" right={`${data.riwayat.length} sesi`}>
          <Limited items={data.riwayat} render={scheduleRow} empty="Belum ada kegiatan yang selesai pada periode ini." />
        </Block>

        <Block
          title="Riwayat denda"
          right={`${data.denda.items.length} tagihan · ${formatRupiah(data.denda.total)}`}
        >
          {!!dendaError && <Text style={styles.errorText}>{dendaError}</Text>}
          {data.denda.items.length > 0 && (
            <Text style={styles.rowMeta}>{data.denda.belumLunas} tagihan belum lunas pada periode ini.</Text>
          )}
          <Limited
            items={data.denda.items}
            empty="Tidak ada denda pada periode ini."
            render={(d) => (
              <View key={d.id} style={styles.row}>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{d.praktikan}</Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {formatRupiah(d.nominal)}
                    {d.dibuatPada ? ` · ${tanggalPendek(d.dibuatPada)}` : ''}
                  </Text>
                  {(!!d.praktikum || d.menitTerlambat != null) && (
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {[
                        d.praktikum,
                        d.pertemuan ? `Pertemuan ${d.pertemuan}` : '',
                        d.menitTerlambat != null ? `terlambat ${d.menitTerlambat} mnt` : '',
                      ].filter(Boolean).join(' · ')}
                    </Text>
                  )}
                </View>
                <StatusPill label={dendaLabel(d.status)} tone={dendaTone(d.status)} />
              </View>
            )}
          />
        </Block>
      </ScrollView>

      <BottomNav
        tone="aslab"
        active="home"
        mascotPlus
        mascotLabel="Tambah lab"
        onHome={() => {}}
        onProfile={() => router.push('/profil')}
        onMascot={() => router.push('/lab/form')}
      />
    </SafeAreaView>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat} accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: theme.page },
  content: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
    paddingBottom: layout.bottomNavSpace,
  },
  menu: { marginTop: 20 },
  divider: {
    height: 2,
    backgroundColor: theme.divider,
    marginHorizontal: 12,
    marginTop: 24,
    borderRadius: 1,
  },
  sectionTitle: { fontFamily: font.display, fontSize: 16, color: theme.sectionTitle, marginTop: 18, marginBottom: 12, marginLeft: 4 },

  periods: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  period: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
    borderWidth: 2,
    borderColor: theme.cardBorder,
  },
  periodActive: { backgroundColor: color.mintDeep, borderColor: color.mintDeep },
  periodText: { fontFamily: font.semibold, fontSize: 13, color: color.mintDeep },
  periodTextActive: { color: color.onDark },
  loader: { marginVertical: 8 },
  errorText: { fontFamily: font.medium, fontSize: 12, lineHeight: 18, color: color.danger, backgroundColor: color.dangerSoft, borderRadius: radius.sm, padding: 10, marginBottom: 10 },

  stats: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.input,
    backgroundColor: color.mint,
  },
  statValue: { fontFamily: font.display, fontSize: 26, lineHeight: 30, color: color.ink },
  statLabel: { fontFamily: font.medium, fontSize: 11, color: color.ink },

  block: {
    backgroundColor: color.surface,
    borderWidth: 3,
    borderColor: theme.cardBorder,
    borderRadius: radius.card,
    padding: 14,
    gap: 8,
    marginBottom: 13,
  },
  blockHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  blockTitle: { flexShrink: 1, fontFamily: font.display, fontSize: 18, color: color.ink },
  blockRight: { flexShrink: 1, fontFamily: font.medium, fontSize: 11, color: color.muted, textAlign: 'right' },
  list: { gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.divider,
  },
  rowTitle: { fontFamily: font.semibold, fontSize: 14, color: color.ink },
  rowMeta: { fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: color.muted },
  emptyText: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },
  more: { alignSelf: 'center', paddingVertical: 8 },
  moreText: { fontFamily: font.semibold, fontSize: 13, color: color.mintDeep, textDecorationLine: 'underline' },
});