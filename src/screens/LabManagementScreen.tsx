// src/screens/LabManagementScreen.tsx
// Kelola Laboratorium (Sprint 4, khusus Aslab): tambah/ubah/hapus lab, lihat anggota
// (praktikan & asprak) tiap lab, dan pindahkan praktikan antar lab tanpa memindah jadwal.
// Kerangka halaman sama seperti LabListScreen (DecoratedScreen tone "asisten").
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '../components/ui/BottomSheet';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import { useLabMembers } from '../hooks/useLabMembers';
import { useLabs } from '../hooks/useLabs';
import { deleteLab, isLabUsable, labErrorMessage, moveMember, removeMember } from '../services/labService';
import { color, font, radius, shadow } from '../theme/tokens';
import { Lab, LabMember, LabMemberRole } from '../types';
import { kelasLabel, kelasSlot } from '../utils/kelas';

type MemberAction =
  | { kind: 'move'; member: LabMember; target: Lab }
  | { kind: 'remove'; member: LabMember };

const BULK_SHORTCUTS: { mode: 'lab' | 'praktikan' | 'asprak'; label: string; icon: keyof typeof Feather.glyphMap }[] = [
  { mode: 'lab', label: 'Insert Lab', icon: 'map-pin' },
  { mode: 'praktikan', label: 'Insert Praktikan', icon: 'users' },
  { mode: 'asprak', label: 'Insert Asprak', icon: 'user-check' },
];

export default function LabManagementScreen() {
  const { role, currentUser, sessions } = useApp();
  const isAslab = role === 'ASLAB';
  const { labs, loading, error } = useLabs();
  const { members } = useLabMembers(isAslab);

  // Hapus lab
  const [deleteTarget, setDeleteTarget] = useState<Lab | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  // Lembar anggota
  const [sheetLab, setSheetLab] = useState<Lab | null>(null);
  const [tab, setTab] = useState<LabMemberRole>('PRAKTIKAN');
  const [movingMember, setMovingMember] = useState<LabMember | null>(null); // memilih lab tujuan
  const [action, setAction] = useState<MemberAction | null>(null);          // menunggu konfirmasi
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const counts = useMemo(() => {
    const map = new Map<string, { praktikan: number; asprak: number }>();
    members.forEach((m) => {
      const c = map.get(m.labId) ?? { praktikan: 0, asprak: 0 };
      if (m.peran === 'PRAKTIKAN') c.praktikan += 1;
      else c.asprak += 1;
      map.set(m.labId, c);
    });
    return map;
  }, [members]);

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

  function openSheet(lab: Lab) {
    setSheetLab(lab);
    setTab('PRAKTIKAN');
    setMovingMember(null);
  }

  function closeSheet() {
    setSheetLab(null);
    setMovingMember(null);
  }

  async function confirmAction() {
    if (!action || !currentUser) return;
    setActionBusy(true);
    setActionError('');
    try {
      if (action.kind === 'move') await moveMember(action.member, action.target, currentUser.id);
      else await removeMember(action.member.id);
      setAction(null);
      setMovingMember(null);
    } catch (err) {
      setActionError(err instanceof Error && !(err as { code?: string }).code ? err.message : labErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  const sheetMembers = sheetLab
    ? members.filter((m) => m.labId === sheetLab.id && m.peran === tab)
    : [];
  const deleteCount = deleteTarget ? counts.get(deleteTarget.id) : undefined;
  const deleteUsage = deleteTarget ? sessionUsage(deleteTarget) : 0;

  if (!isAslab) {
    return (
      <DecoratedScreen title="Kelola Lab" tone="asisten">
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
      tone="asisten"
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
        {BULK_SHORTCUTS.map((item) => (
          <Pressable
            key={item.mode}
            accessibilityRole="button"
            onPress={() => router.push(`/aslab/bulk?mode=${item.mode}`)}
            style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
          >
            <Feather name={item.icon} size={18} color={color.purpleInk} />
            <Text style={styles.shortcutText} numberOfLines={1}>{item.label}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <View style={styles.empty}>
          <ActivityIndicator color={color.plum} />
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
          const c = counts.get(lab.id) ?? { praktikan: 0, asprak: 0 };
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
              {!!(lab.mataKuliah || lab.kelas) && (
                <Text style={styles.mk}>
                  {[lab.mataKuliah, kelasLabel(lab.kelas)].filter(Boolean).join(' · ')}
                </Text>
              )}

              <View style={styles.pills}>
                <StatusPill label={`Radius ${lab.radius} m`} tone="info" />
                <StatusPill label={`Toleransi ${lab.toleransiMenit} mnt`} tone="warning" />
                <StatusPill label={`${c.praktikan} praktikan`} tone="neutral" />
                <StatusPill label={`${c.asprak} asprak`} tone="neutral" />
                {!usable && <StatusPill label="Titik belum valid" tone="danger" />}
              </View>
              <Text style={styles.coord}>
                {usable ? `${lab.latitude.toFixed(6)}, ${lab.longitude.toFixed(6)}` : 'Tekan pensil lalu isi ulang koordinat dan radius.'}
              </Text>

              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openSheet(lab)}
                  style={({ pressed }) => [styles.membersButton, pressed && styles.pressed]}
                >
                  <Feather name="users" size={15} color={color.purpleInk} />
                  <Text style={styles.membersText}>Anggota & pindah</Text>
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

      {/* Hapus lab */}
      <ConfirmDialog
        visible={!!deleteTarget}
        title="Hapus laboratorium?"
        message={
          deleteTarget
            ? `${deleteTarget.nama} · ${deleteTarget.gedung}.` +
              (deleteCount && deleteCount.praktikan + deleteCount.asprak > 0
                ? ` ${deleteCount.praktikan} praktikan dan ${deleteCount.asprak} asprak akan dikeluarkan dari lab ini.`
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

      {/* Anggota lab + pindah praktikan */}
      <BottomSheet
        visible={!!sheetLab && !action}
        title={movingMember ? 'Pilih lab tujuan' : sheetLab ? `Anggota ${sheetLab.nama}` : ''}
        onClose={closeSheet}
      >
        {sheetLab && !movingMember && (
          <View style={styles.sheetBody}>
            <View style={styles.tabs}>
              {(['PRAKTIKAN', 'ASPRAK'] as LabMemberRole[]).map((value) => {
                const active = tab === value;
                const total = members.filter((m) => m.labId === sheetLab.id && m.peran === value).length;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setTab(value)}
                    style={[styles.tab, active && styles.tabActive]}
                  >
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>
                      {value === 'PRAKTIKAN' ? 'Praktikan' : 'Asprak'} ({total})
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <ScrollView style={styles.list} nestedScrollEnabled showsVerticalScrollIndicator>
              {sheetMembers.length === 0 ? (
                <Text style={styles.helper}>
                  Belum ada {tab === 'PRAKTIKAN' ? 'praktikan' : 'asprak'} di lab ini. Gunakan Insert{' '}
                  {tab === 'PRAKTIKAN' ? 'Praktikan' : 'Asprak'} untuk menambahkan.
                </Text>
              ) : (
                sheetMembers.map((m) => (
                  <View key={m.id} style={styles.memberRow}>
                    <View style={styles.flex}>
                      <Text style={styles.memberName} numberOfLines={1}>{m.nama || '(tanpa nama)'}</Text>
                      <Text style={styles.memberNim} numberOfLines={1}>
                        {m.nim}
                        {m.kelas ? ` · ${kelasLabel(m.kelas)}` : ''}
                        {m.mataKuliah ? ` · ${m.mataKuliah}` : ''}
                      </Text>
                    </View>
                    {m.peran === 'PRAKTIKAN' && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Pindahkan ${m.nama}`}
                        onPress={() => setMovingMember(m)}
                        style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
                      >
                        <Text style={styles.smallButtonText}>Pindah</Text>
                      </Pressable>
                    )}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Keluarkan ${m.nama}`}
                      onPress={() => {
                        setActionError('');
                        setAction({ kind: 'remove', member: m });
                      }}
                      hitSlop={8}
                      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                    >
                      <Feather name="user-minus" size={18} color={color.danger} />
                    </Pressable>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        )}

        {sheetLab && movingMember && (
          <View style={styles.sheetBody}>
            <Text style={styles.helper}>
              Memindahkan {movingMember.nama} dari {sheetLab.nama}. Jadwal dan sesi tidak ikut berpindah.
            </Text>
            <ScrollView style={styles.list} nestedScrollEnabled showsVerticalScrollIndicator>
              {labs.filter((l) => l.id !== sheetLab.id).map((lab) => {
                // Sama dengan perhitungan slot di moveMember (labService).
                const targetSlot = kelasSlot(
                  movingMember.mataKuliah || lab.mataKuliah,
                  lab.kelas || movingMember.kelas,
                );
                const already = members.some(
                  (m) => m.uid === movingMember.uid && m.labId === lab.id && m.slot === targetSlot,
                );
                return (
                  <Pressable
                    key={lab.id}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: already }}
                    disabled={already}
                    onPress={() => {
                      setActionError('');
                      setAction({ kind: 'move', member: movingMember, target: lab });
                    }}
                    style={({ pressed }) => [styles.targetRow, already && styles.disabled, pressed && styles.pressed]}
                  >
                    <View style={styles.flex}>
                      <Text style={styles.memberName} numberOfLines={1}>{lab.nama}</Text>
                      <Text style={styles.memberNim} numberOfLines={1}>
                        {already
                          ? 'Sudah terdaftar di lab ini'
                          : [lab.gedung, lab.mataKuliah, kelasLabel(lab.kelas)].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={18} color={color.purpleInk} />
                  </Pressable>
                );
              })}
              {labs.length <= 1 && <Text style={styles.helper}>Belum ada lab lain sebagai tujuan.</Text>}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={() => setMovingMember(null)}
              style={({ pressed }) => [styles.backLink, pressed && styles.pressed]}
            >
              <Text style={styles.membersText}>Batal pindah</Text>
            </Pressable>
          </View>
        )}
      </BottomSheet>

      {/* Konfirmasi pindah / keluarkan */}
      <ConfirmDialog
        visible={!!action}
        title={action?.kind === 'move' ? 'Pindahkan praktikan?' : 'Keluarkan dari lab?'}
        message={
          !action
            ? ''
            : action.kind === 'move'
              ? `${action.member.nama} akan dipindah ke ${action.target.nama}. Jadwal dan sesi tidak ikut berpindah.`
              : `${action.member.nama} dikeluarkan dari lab ini. Akun dan riwayat presensinya tidak dihapus.`
        }
        confirmLabel={action?.kind === 'move' ? 'Pindahkan' : 'Keluarkan'}
        danger={action?.kind === 'remove'}
        busy={actionBusy}
        error={actionError}
        onConfirm={confirmAction}
        onCancel={() => !actionBusy && setAction(null)}
      />
    </DecoratedScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.45 },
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
    borderColor: color.purpleInk,
    backgroundColor: color.card,
  },
  shortcutText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 12, color: color.purpleInk },

  empty: { backgroundColor: color.card, borderRadius: radius.card, padding: 22, gap: 6, alignItems: 'flex-start' },
  emptyTitle: { fontFamily: font.display, fontSize: 18, color: color.ink },

  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: radius.card,
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 6,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gedung: { flex: 1, fontFamily: font.regular, fontSize: 13, color: color.inkSoft },
  iconButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.display, fontSize: 26, lineHeight: 32, color: color.ink },
  mk: { fontFamily: font.medium, fontSize: 13, color: color.purpleDeep },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  coord: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  membersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: color.lavenderSoft,
  },
  membersText: { fontFamily: font.semibold, fontSize: 13, color: color.purpleInk },
  deleteLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 4 },
  deleteText: { fontFamily: font.semibold, fontSize: 13, color: color.danger },

  addButton: { minHeight: 54, borderRadius: radius.pill, backgroundColor: color.plum, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: font.display, fontSize: 20, color: color.onDark },

  sheetBody: { gap: 12 },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 20, backgroundColor: color.lavenderSoft },
  tab: { flex: 1, minHeight: 40, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: color.plum },
  tabText: { fontFamily: font.semibold, fontSize: 13, color: color.purpleInk },
  tabTextActive: { color: color.onDark },
  list: { maxHeight: 360 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.divider,
  },
  memberName: { fontFamily: font.semibold, fontSize: 14, color: color.ink },
  memberNim: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  smallButton: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: radius.button,
    backgroundColor: color.purpleDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: { fontFamily: font.semibold, fontSize: 12, color: color.onDark },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 8,
    borderRadius: radius.input,
    backgroundColor: color.surface,
    borderWidth: 1.5,
    borderColor: color.lavender,
  },
  backLink: { alignSelf: 'center', paddingVertical: 8 },
});