// src/screens/LabManagementScreen.tsx
// Kelola Laboratorium (khusus Aslab): HANYA data ruang fisik — tambah/ubah/hapus lab
// (nama, gedung, koordinat, radius, toleransi). Kelas, asprak, dan praktikan dikelola di
// Kelola Kelas (src/screens/KelolaKelasScreen.tsx); tiap kartu lab punya tautan ke kelas di ruang itu.
// Kerangka halaman sama seperti LabListScreen (DecoratedScreen tone "aslab").
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import { useLabMembers } from '../hooks/useLabMembers';
import { useLabs } from '../hooks/useLabs';
import { deleteLab, groupKelas, isLabUsable, labErrorMessage } from '../services/labService';
import { color, font, labUi, radius, shadow } from '../theme/tokens';
import { Lab } from '../types';

type RoomStats = { kelas: number; praktikan: number; asprak: number };

const SHORTCUTS: { label: string; icon: keyof typeof Feather.glyphMap; href: string }[] = [
  { label: 'Insert Lab', icon: 'map-pin', href: '/aslab/bulk?mode=lab' },
  { label: 'Kelola Kelas', icon: 'users', href: '/aslab/kelas' },
];

export default function LabManagementScreen() {
  const { role, sessions } = useApp();
  const isAslab = role === 'ASLAB';
  const { labs, loading, error } = useLabs();
  const { members } = useLabMembers(isAslab);

  const [deleteTarget, setDeleteTarget] = useState<Lab | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  // Ringkasan per ruang: jumlah kelas + orang unik (satu orang bisa ikut beberapa kelas di ruang yang sama).
  const stats = useMemo(() => {
    const map = new Map<string, RoomStats>();
    groupKelas(members, labs).forEach((k) => {
      const s = map.get(k.labId) ?? { kelas: 0, praktikan: 0, asprak: 0 };
      s.kelas += 1;
      map.set(k.labId, s);
    });
    const seen = new Set<string>();
    members.forEach((m) => {
      const key = `${m.labId}::${m.peran}::${m.uid}`;
      if (seen.has(key)) return;
      seen.add(key);
      const s = map.get(m.labId) ?? { kelas: 0, praktikan: 0, asprak: 0 };
      if (m.peran === 'PRAKTIKAN') s.praktikan += 1;
      else s.asprak += 1;
      map.set(m.labId, s);
    });
    return map;
  }, [members, labs]);

  function sessionUsage(lab: Lab) {
    const nama = lab.nama.trim().toLowerCase();
    return sessions.filter((s) => s.labId === lab.id || String(s.ruang ?? '').trim().toLowerCase() === nama).length;
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    setMessage('');
    try {
      await deleteLab(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setMessage(labErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const deleteStats = deleteTarget ? stats.get(deleteTarget.id) : undefined;
  const deleteUsage = deleteTarget ? sessionUsage(deleteTarget) : 0;

  if (!isAslab) {
    return (
      <DecoratedScreen title="Kelola Lab" tone="aslab">
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Khusus Aslab</Text>
          <Text style={styles.helper}>Halaman ini hanya untuk akun dengan peran Aslab.</Text>
        </View>
      </DecoratedScreen>
    );
  }

  return (
    <DecoratedScreen
      title="Kelola Lab"
      tone="aslab"
      footer={
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/lab/form')}
          style={({ pressed }) => [styles.addButton, shadow.float, pressed && styles.pressed]}
        >
          <Text style={styles.addText}>+ Tambah Lab</Text>
        </Pressable>
      }
    >
      <View style={styles.shortcuts}>
        {SHORTCUTS.map((item) => (
          <Pressable
            key={item.href}
            accessibilityRole="button"
            onPress={() => router.push(item.href as never)}
            style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
          >
            <Feather name={item.icon} size={18} color={labUi.outline} />
            <Text style={styles.shortcutText} numberOfLines={1}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.helper}>
        Halaman ini untuk data ruang: lokasi, radius presensi, dan toleransi keterlambatan. Kelas, asprak, dan praktikan diatur di Kelola Kelas.
      </Text>

      {loading ? (
        <View style={styles.empty}>
          <ActivityIndicator color={labUi.primary} />
          <Text style={styles.helper}>Memuat data laboratorium...</Text>
        </View>
      ) : error ? (
        <View style={styles.empty} accessibilityRole="alert">
          <Text style={styles.emptyTitle}>Data laboratorium gagal dimuat</Text>
          <Text style={styles.helper}>{error}</Text>
        </View>
      ) : labs.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Belum ada laboratorium</Text>
          <Text style={styles.helper}>Tekan Tambah Lab, atau pakai Insert Lab untuk memasukkan banyak lab sekaligus.</Text>
        </View>
      ) : (
        labs.map((lab) => {
          const usable = isLabUsable(lab);
          const s = stats.get(lab.id) ?? { kelas: 0, praktikan: 0, asprak: 0 };
          return (
            <View key={lab.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Feather name="map-pin" size={18} color={color.inkSoft} />
                <Text style={styles.gedung} numberOfLines={1}>{lab.gedung}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Ubah ${lab.nama}`}
                  onPress={() => router.push(`/lab/form?id=${lab.id}`)}
                  hitSlop={10}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                >
                  <Feather name="edit-2" size={20} color={color.ink} />
                </Pressable>
              </View>
              <Text style={styles.title}>{lab.nama}</Text>
              {!!lab.deskripsi && <Text style={styles.desc} numberOfLines={2}>{lab.deskripsi}</Text>}

              <View style={styles.pills}>
                <StatusPill label={`Radius ${lab.radius} m`} tone="info" />
                <StatusPill label={`Toleransi ${lab.toleransiMenit} mnt`} tone="warning" />
                {!usable && <StatusPill label="Titik belum valid" tone="danger" />}
              </View>
              <Text style={styles.coord}>
                {usable ? `${lab.latitude.toFixed(6)}, ${lab.longitude.toFixed(6)}` : 'Tekan pensil lalu isi ulang koordinat dan radius.'}
              </Text>

              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Lihat kelas di ${lab.nama}`}
                  onPress={() => router.push(`/aslab/kelas?lab=${lab.id}`)}
                  style={({ pressed }) => [styles.kelasButton, pressed && styles.pressed]}
                >
                  <Feather name="users" size={15} color={labUi.secondaryInk} />
                  <Text style={styles.kelasText}>
                    {s.kelas} kelas · {s.praktikan} praktikan
                  </Text>
                  <Feather name="chevron-right" size={15} color={labUi.secondaryInk} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setMessage('');
                    setDeleteTarget(lab);
                  }}
                  hitSlop={6}
                  style={({ pressed }) => [styles.deleteLink, pressed && styles.pressed]}
                >
                  <Feather name="trash-2" size={15} color={color.danger} />
                  <Text style={styles.deleteText}>Hapus</Text>
                </Pressable>
              </View>
            </View>
          );
        })
      )}

      <ConfirmDialog
        visible={!!deleteTarget}
        title="Hapus laboratorium?"
        message={
          deleteTarget
            ? `${deleteTarget.nama} · ${deleteTarget.gedung}.` +
              (deleteStats && deleteStats.kelas > 0
                ? ` ${deleteStats.kelas} kelas di ruang ini ikut dihapus (${deleteStats.praktikan} praktikan, ${deleteStats.asprak} asprak dikeluarkan dari kelasnya).`
                : '') +
              (deleteUsage > 0
                ? ` Lab ini masih dipakai ${deleteUsage} sesi. Praktikan di sesi tersebut tidak dapat presensi sampai ruangnya diganti.`
                : '')
            : ''
        }
        confirmLabel="Hapus"
        danger
        busy={busy}
        error={message}
        onConfirm={confirmDelete}
        onCancel={() => !busy && setDeleteTarget(null)}
      />
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  helper: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },

  shortcuts: { flexDirection: 'row', gap: 8 },
  shortcut: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: radius.input,
    borderWidth: 1.5,
    borderColor: labUi.outline,
    backgroundColor: color.card,
  },
  shortcutText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 12, color: labUi.outline },

  empty: { backgroundColor: color.card, borderRadius: radius.card, padding: 22, gap: 6, alignItems: 'flex-start' },
  emptyTitle: { fontFamily: font.display, fontSize: 18, color: color.ink },

  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: labUi.cardBorder,
    borderRadius: radius.card,
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 6,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gedung: { flex: 1, fontFamily: font.regular, fontSize: 13, color: color.inkSoft },
  iconButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.display, fontSize: 26, lineHeight: 32, color: color.ink },
  desc: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.inkSoft },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  coord: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  kelasButton: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: labUi.secondarySoft,
  },
  kelasText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 13, color: labUi.secondaryInk },
  deleteLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 4 },
  deleteText: { fontFamily: font.semibold, fontSize: 13, color: color.danger },

  addButton: { minHeight: 54, borderRadius: radius.pill, backgroundColor: labUi.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: font.display, fontSize: 20, color: color.onDark },
});
