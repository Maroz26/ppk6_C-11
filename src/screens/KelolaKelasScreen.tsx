// src/screens/KelolaKelasScreen.tsx
// Kelola Kelas (khusus Aslab). Tanpa koleksi baru: kelas = slot (mata kuliah + kelas) yang punya
// anggota di labMembers, dan satu kelas hanya berada di satu ruang (lab).
// - Daftar kelas per mata kuliah (filter ruang + cari)
// - Tambah kelas: mata kuliah + kelas + ruang + asprak
// - Detail kelas: asprak, daftar praktikan, tambah praktikan/asprak (pilih dari users, cari nama/NIM),
//   pindah kelas, keluarkan, dan pintasan Bulk Insert
// Data ruang (koordinat, radius, toleransi) tetap di Kelola Lab.
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { BottomSheet } from '../components/ui/BottomSheet';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import { useLabMembers } from '../hooks/useLabMembers';
import { useLabs } from '../hooks/useLabs';
import {
  createKelas,
  findPraktikanClass,
  groupKelas,
  KelasInfo,
  labErrorMessage,
  listenPeople,
  listMoveTargets,
  moveMember,
  MoveTarget,
  Person,
  addPeopleToKelas,
  removeMember,
  validateKelas,
} from '../services/labService';
import { color, font, labUi, radius as r, shadow } from '../theme/tokens';
import { Lab, LabMember, LabMemberRole } from '../types';
import { kelasChoices, kelasLabel, kelasSlot, mataKuliahKey, normalizeKelas } from '../utils/kelas';

type MemberAction =
  | { kind: 'move'; member: LabMember; target: MoveTarget }
  | { kind: 'remove'; member: LabMember; last: boolean };

// Batas baris yang dirender di daftar pilihan supaya tetap ringan saat users banyak.
const PICK_LIMIT = 60;

const errText = (err: unknown) =>
  err instanceof Error && !(err as { code?: string }).code ? err.message : labErrorMessage(err);

const matches = (p: { nama: string; nim: string }, q: string) => {
  const t = q.trim().toLowerCase();
  return !t || p.nama.toLowerCase().includes(t) || p.nim.toLowerCase().includes(t);
};

// Akun praktikan/asprak realtime dari koleksi users.
function usePeople(peran: LabMemberRole, enabled: boolean) {
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) {
      setPeople([]);
      setLoading(false);
      return;
    }
    return listenPeople(
      peran,
      (data) => {
        setPeople(data);
        setError('');
        setLoading(false);
      },
      (err) => {
        setError(labErrorMessage(err));
        setLoading(false);
      },
    );
  }, [peran, enabled]);
  return { people, loading, error };
}

export default function KelolaKelasScreen() {
  const { role, currentUser } = useApp();
  const isAslab = role === 'ASLAB';
  const params = useLocalSearchParams<{ lab?: string }>();

  const { labs, loading: labsLoading, error: labsError } = useLabs();
  const { members, loading: membersLoading, error: membersError } = useLabMembers(isAslab);
  const praktikanPeople = usePeople('PRAKTIKAN', isAslab);
  const asprakPeople = usePeople('ASPRAK', isAslab);

  const [labFilter, setLabFilter] = useState<string | null>(typeof params.lab === 'string' ? params.lab : null);
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  // Lembar tambah kelas
  const [addKelasOpen, setAddKelasOpen] = useState(false);
  // Lembar tambah anggota (praktikan/asprak) ke kelas terpilih
  const [pickPeran, setPickPeran] = useState<LabMemberRole | null>(null);
  // Pindah & keluarkan
  const [movingMember, setMovingMember] = useState<LabMember | null>(null);
  const [action, setAction] = useState<MemberAction | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [memberSearch, setMemberSearch] = useState('');

  const kelasList = useMemo(() => groupKelas(members, labs), [members, labs]);
  const selected = kelasList.find((k) => k.key === selectedKey) ?? null;
  const loading = labsLoading || membersLoading;

  // Kelas yang anggotanya habis otomatis hilang -> kembali ke daftar.
  // Hanya setelah kelas itu pernah tampil, supaya kelas yang baru dibuat tidak langsung tertutup
  // sebelum snapshot labMembers terbaru tiba.
  const seenSelected = useRef(false);
  useEffect(() => {
    if (!selectedKey) {
      seenSelected.current = false;
      return;
    }
    if (selected) seenSelected.current = true;
    else if (seenSelected.current && !loading) setSelectedKey(null);
  }, [selectedKey, selected, loading]);

  // Tombol kembali Android: dari detail ke daftar, bukan keluar halaman.
  useEffect(() => {
    if (!selectedKey) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedKey(null);
      return true;
    });
    return () => sub.remove();
  }, [selectedKey]);

  const visibleKelas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kelasList.filter((k) => {
      if (labFilter && k.labId !== labFilter) return false;
      if (!q) return true;
      const text = `${k.mataKuliah} ${kelasLabel(k.kelas)} ${k.lab?.nama ?? ''} ${k.asprak.map((a) => a.nama).join(' ')}`;
      return text.toLowerCase().includes(q);
    });
  }, [kelasList, labFilter, search]);

  // Dikelompokkan per mata kuliah untuk tampilan daftar.
  const sections = useMemo(() => {
    const map = new Map<string, { title: string; items: KelasInfo[] }>();
    visibleKelas.forEach((k) => {
      const key = mataKuliahKey(k.mataKuliah);
      const sec = map.get(key) ?? { title: k.mataKuliah || '(tanpa mata kuliah)', items: [] };
      sec.items.push(k);
      map.set(key, sec);
    });
    return [...map.values()];
  }, [visibleKelas]);

  function openKelas(key: string) {
    setNotice('');
    setMemberSearch('');
    setSelectedKey(key);
  }

  async function confirmAction() {
    if (!action || !currentUser) return;
    setActionBusy(true);
    setActionError('');
    try {
      if (action.kind === 'move') {
        await moveMember(action.member, action.target, currentUser.id);
        setNotice(`${action.member.nama} dipindah ke ${action.target.mataKuliah} ${kelasLabel(action.target.kelas)} (${action.target.lab.nama}).`);
      } else {
        await removeMember(action.member);
        setNotice(`${action.member.nama} dikeluarkan dari kelas.`);
      }
      setAction(null);
      setMovingMember(null);
    } catch (err) {
      setActionError(errText(err));
    } finally {
      setActionBusy(false);
    }
  }

  function askRemove(m: LabMember, k: KelasInfo) {
    setActionError('');
    setAction({ kind: 'remove', member: m, last: k.asprak.length + k.praktikan.length === 1 });
  }

  if (!isAslab) {
    return (
      <DecoratedScreen title="Kelola Kelas" tone="aslab">
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Khusus Aslab</Text>
          <Text style={styles.helper}>Halaman ini hanya untuk akun dengan peran Aslab.</Text>
        </View>
      </DecoratedScreen>
    );
  }

  const shared = (
    <>
      <AddKelasSheet
        visible={addKelasOpen}
        onClose={() => setAddKelasOpen(false)}
        labs={labs}
        members={members}
        asprakPeople={asprakPeople}
        defaultLabId={labFilter}
        aslabUid={currentUser?.id ?? ''}
        onCreated={(key, msg) => {
          setAddKelasOpen(false);
          openKelas(key);
          setNotice(msg);
        }}
      />

      {selected && (
        <AddPeopleSheet
          visible={!!pickPeran}
          peran={pickPeran ?? 'PRAKTIKAN'}
          kelas={selected}
          members={members}
          labs={labs}
          source={pickPeran === 'ASPRAK' ? asprakPeople : praktikanPeople}
          aslabUid={currentUser?.id ?? ''}
          onClose={() => setPickPeran(null)}
          onDone={(msg) => {
            setPickPeran(null);
            setNotice(msg);
          }}
        />
      )}

      <BottomSheet visible={!!movingMember && !action} title="Pilih kelas tujuan" onClose={() => setMovingMember(null)}>
        {movingMember && (
          <MoveList
            member={movingMember}
            targets={listMoveTargets(movingMember, labs, members)}
            onPick={(t) => {
              setActionError('');
              setAction({ kind: 'move', member: movingMember, target: t });
            }}
          />
        )}
      </BottomSheet>

      <ConfirmDialog
        visible={!!action}
        title={action?.kind === 'move' ? 'Pindah ke kelas lain?' : 'Keluarkan dari kelas?'}
        message={
          !action
            ? ''
            : action.kind === 'move'
              ? `${action.member.nama} akan dipindah ke ${action.target.mataKuliah} ${kelasLabel(action.target.kelas)} (${action.target.lab.nama}). Sesi kelas yang belum dibuka ikut disesuaikan.`
              : `${action.member.nama} dikeluarkan dari ${action.member.mataKuliah} ${kelasLabel(action.member.kelas)}. Akun dan riwayat presensinya tidak dihapus.` +
                (action.last ? ' Ini anggota terakhir, jadi kelas ini ikut hilang dari daftar.' : '')
        }
        confirmLabel={action?.kind === 'move' ? 'Pindahkan' : 'Keluarkan'}
        danger={action?.kind === 'remove'}
        busy={actionBusy}
        error={actionError}
        onConfirm={confirmAction}
        onCancel={() => !actionBusy && setAction(null)}
      />
    </>
  );

  // ===== Detail kelas =====
  if (selected) {
    const k = selected;
    const praktikan = k.praktikan.filter((m) => matches(m, memberSearch));
    return (
      <DecoratedScreen
        key="detail"
        title={`${kelasLabel(k.kelas)} · ${k.mataKuliah}`}
        tone="aslab"
        onBack={() => setSelectedKey(null)}
        footer={
          <Pressable
            accessibilityRole="button"
            onPress={() => setPickPeran('PRAKTIKAN')}
            style={({ pressed }) => [styles.addButton, shadow.float, pressed && styles.pressed]}
          >
            <Text style={styles.addText}>+ Tambah Praktikan</Text>
          </Pressable>
        }
      >
        <View style={styles.card}>
          <Text style={styles.eyebrow}>{k.mataKuliah}</Text>
          <Text style={styles.title}>{kelasLabel(k.kelas)}</Text>
          <View style={styles.roomRow}>
            <Feather name="map-pin" size={16} color={color.inkSoft} />
            <Text style={styles.roomText} numberOfLines={1}>
              {k.lab ? [k.lab.nama, k.lab.gedung].filter(Boolean).join(' · ') : 'Ruang sudah dihapus'}
            </Text>
          </View>
          <View style={styles.pills}>
            <StatusPill label={`${k.asprak.length} asprak`} tone="neutral" />
            <StatusPill label={`${k.praktikan.length} praktikan`} tone="neutral" />
            {k.conflict && <StatusPill label="Juga tercatat di ruang lain" tone="danger" />}
          </View>
          {k.conflict && (
            <Text style={styles.warnText}>
              Kelas ini tercatat di lebih dari satu ruang. Pindahkan anggotanya ke satu ruang supaya presensi dan jadwal tidak tertukar.
            </Text>
          )}
        </View>

        {!!notice && <Text style={styles.noticeBanner}>{notice}</Text>}

        <Section
          title={`Asprak (${k.asprak.length})`}
          action={{ label: 'Tambah asprak', icon: 'user-plus', onPress: () => setPickPeran('ASPRAK') }}
        >
          {k.asprak.length === 0 ? (
            <Text style={styles.helper}>Belum ada asprak. Tambahkan supaya asprak bisa membuat sesi untuk kelas ini.</Text>
          ) : (
            k.asprak.map((m) => (
              <MemberRow key={m.id} member={m} onRemove={() => askRemove(m, k)} />
            ))
          )}
        </Section>

        <Section
          title={`Praktikan (${k.praktikan.length})`}
          action={{ label: 'Bulk Insert', icon: 'upload', onPress: () => router.push('/aslab/bulk?mode=praktikan') }}
        >
          {k.praktikan.length > 6 && (
            <SearchBox value={memberSearch} onChange={setMemberSearch} placeholder="Cari nama atau NIM di kelas ini" />
          )}
          {k.praktikan.length === 0 ? (
            <Text style={styles.helper}>Belum ada praktikan. Tekan Tambah Praktikan, atau Bulk Insert untuk banyak sekaligus.</Text>
          ) : praktikan.length === 0 ? (
            <Text style={styles.helper}>Tidak ada praktikan yang cocok dengan “{memberSearch}”.</Text>
          ) : (
            praktikan.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                onMove={() => setMovingMember(m)}
                onRemove={() => askRemove(m, k)}
              />
            ))
          )}
        </Section>

        {shared}
      </DecoratedScreen>
    );
  }

  // ===== Daftar kelas =====
  return (
    <DecoratedScreen
      key="list"
      title="Kelola Kelas"
      tone="aslab"
      footer={
        <Pressable
          accessibilityRole="button"
          onPress={() => setAddKelasOpen(true)}
          style={({ pressed }) => [styles.addButton, shadow.float, pressed && styles.pressed]}
        >
          <Text style={styles.addText}>+ Tambah Kelas</Text>
        </Pressable>
      }
    >
      <View style={styles.shortcuts}>
        <Shortcut icon="users" label="Insert Praktikan" onPress={() => router.push('/aslab/bulk?mode=praktikan')} />
        <Shortcut icon="user-check" label="Insert Asprak" onPress={() => router.push('/aslab/bulk?mode=asprak')} />
      </View>

      <SearchBox value={search} onChange={setSearch} placeholder="Cari mata kuliah, kelas, ruang, atau asprak" />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label="Semua ruang" active={!labFilter} onPress={() => setLabFilter(null)} />
        {labs.map((lab) => (
          <Chip key={lab.id} label={lab.nama} active={labFilter === lab.id} onPress={() => setLabFilter(lab.id)} />
        ))}
      </ScrollView>

      {!!notice && <Text style={styles.noticeBanner}>{notice}</Text>}

      {loading ? (
        <View style={styles.empty}>
          <ActivityIndicator color={labUi.primary} />
          <Text style={styles.helper}>Memuat data kelas...</Text>
        </View>
      ) : labsError || membersError ? (
        <View style={styles.empty} accessibilityRole="alert">
          <Text style={styles.emptyTitle}>Data kelas gagal dimuat</Text>
          <Text style={styles.helper}>{labsError || membersError}</Text>
        </View>
      ) : sections.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{kelasList.length === 0 ? 'Belum ada kelas' : 'Tidak ada kelas yang cocok'}</Text>
          <Text style={styles.helper}>
            {kelasList.length === 0
              ? labs.length === 0
                ? 'Tambahkan ruang dulu di Kelola Lab, lalu buat kelas di sini.'
                : 'Tekan Tambah Kelas, atau pakai Insert Praktikan/Asprak untuk memasukkan banyak data sekaligus.'
              : 'Ubah kata kunci atau pilih Semua ruang.'}
          </Text>
        </View>
      ) : (
        sections.map((sec) => (
          <View key={sec.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{sec.title}</Text>
            {sec.items.map((k) => (
              <Pressable
                key={k.key}
                accessibilityRole="button"
                accessibilityLabel={`Buka ${k.mataKuliah} ${kelasLabel(k.kelas)}`}
                onPress={() => openKelas(k.key)}
                style={({ pressed }) => [styles.kelasCard, pressed && styles.pressed]}
              >
                <View style={styles.kelasBadge}>
                  <Text style={styles.kelasBadgeText}>{normalizeKelas(k.kelas) || '?'}</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.kelasTitle} numberOfLines={1}>{kelasLabel(k.kelas)}</Text>
                  <Text style={styles.meta} numberOfLines={1}>{k.lab?.nama ?? 'Ruang sudah dihapus'}</Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {k.asprak.length > 0 ? `Asprak: ${k.asprak.map((a) => a.nama).join(', ')}` : 'Belum ada asprak'}
                  </Text>
                  <View style={styles.pills}>
                    <StatusPill label={`${k.praktikan.length} praktikan`} tone="neutral" />
                    {k.conflict && <StatusPill label="Ruang ganda" tone="danger" />}
                  </View>
                </View>
                <Feather name="chevron-right" size={20} color={labUi.outline} />
              </Pressable>
            ))}
          </View>
        ))
      )}

      {shared}
    </DecoratedScreen>
  );
}

// ===== Komponen kecil =====

function Shortcut({ icon, label, onPress }: { icon: keyof typeof Feather.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
      <Feather name={icon} size={18} color={labUi.outline} />
      <Text style={styles.shortcutText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Chip({ label, active, onPress, disabled }: { label: string; active: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive, disabled && styles.disabled]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <View style={styles.searchBox}>
      <Feather name="search" size={16} color={color.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color.placeholder}
        selectionColor={labUi.primary}
        style={styles.searchInput}
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel={placeholder}
      />
      {!!value && (
        <Pressable accessibilityRole="button" accessibilityLabel="Hapus pencarian" onPress={() => onChange('')} hitSlop={8}>
          <Feather name="x" size={16} color={color.muted} />
        </Pressable>
      )}
    </View>
  );
}

function Section({ title, action, children }: {
  title: string;
  action?: { label: string; icon: keyof typeof Feather.glyphMap; onPress: () => void };
  children: ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.sectionHeader}>
        <Text style={styles.cardTitle}>{title}</Text>
        {action && (
          <Pressable accessibilityRole="button" onPress={action.onPress} style={({ pressed }) => [styles.smallOutline, pressed && styles.pressed]}>
            <Feather name={action.icon} size={14} color={labUi.outline} />
            <Text style={styles.smallOutlineText}>{action.label}</Text>
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

function MemberRow({ member, onMove, onRemove }: { member: LabMember; onMove?: () => void; onRemove: () => void }) {
  return (
    <View style={styles.memberRow}>
      <View style={styles.flex}>
        <Text style={styles.memberName} numberOfLines={1}>{member.nama || '(tanpa nama)'}</Text>
        <Text style={styles.meta} numberOfLines={1}>{[member.nim, member.email].filter(Boolean).join(' · ')}</Text>
      </View>
      {onMove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pindahkan ${member.nama} ke kelas lain`}
          onPress={onMove}
          style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
        >
          <Text style={styles.smallButtonText}>Pindah kelas</Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Keluarkan ${member.nama}`}
        onPress={onRemove}
        hitSlop={8}
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
      >
        <Feather name="user-minus" size={18} color={color.danger} />
      </Pressable>
    </View>
  );
}

function MoveList({ member, targets, onPick }: { member: LabMember; targets: MoveTarget[]; onPick: (t: MoveTarget) => void }) {
  return (
    <View style={styles.sheetBody}>
      <Text style={styles.helper}>
        Memindahkan {member.nama} dari {member.mataKuliah} · {kelasLabel(member.kelas)} ke kelas lain pada mata kuliah yang sama.
      </Text>
      <ScrollView style={styles.sheetList} nestedScrollEnabled>
        {targets.map((t) => (
          <Pressable
            key={t.key}
            accessibilityRole="button"
            onPress={() => onPick(t)}
            style={({ pressed }) => [styles.targetRow, pressed && styles.pressed]}
          >
            <View style={styles.flex}>
              <Text style={styles.memberName} numberOfLines={1}>{t.mataKuliah} · {kelasLabel(t.kelas)}</Text>
              <Text style={styles.meta} numberOfLines={1}>{[t.lab.nama, t.lab.gedung].filter(Boolean).join(' · ')}</Text>
            </View>
            <Feather name="chevron-right" size={18} color={labUi.secondaryInk} />
          </Pressable>
        ))}
        {targets.length === 0 && (
          <Text style={styles.helper}>
            Belum ada kelas lain untuk {member.mataKuliah || 'mata kuliah ini'}. Buat kelasnya dulu lewat Tambah Kelas.
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

// Daftar orang yang bisa dicentang, dengan alasan kalau tidak bisa dipilih.
function PeoplePicker({ people, loading, error, selected, onToggle, reason }: {
  people: Person[];
  loading: boolean;
  error: string;
  selected: Set<string>;
  onToggle: (uid: string) => void;
  reason: (p: Person) => string | undefined;
}) {
  const [q, setQ] = useState('');
  const found = people.filter((p) => matches(p, q));
  const shown = found.slice(0, PICK_LIMIT);
  return (
    <View style={styles.pickerWrap}>
      <SearchBox value={q} onChange={setQ} placeholder="Cari nama atau NIM" />
      {loading ? (
        <ActivityIndicator color={labUi.primary} style={styles.loader} />
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : (
        <ScrollView style={styles.sheetList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {shown.map((p) => {
            const why = reason(p);
            const on = selected.has(p.uid);
            return (
              <Pressable
                key={p.uid}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: !!why }}
                disabled={!!why}
                onPress={() => onToggle(p.uid)}
                style={({ pressed }) => [styles.pickRow, on && styles.pickRowOn, !!why && styles.disabled, pressed && styles.pressed]}
              >
                <Feather name={on ? 'check-square' : 'square'} size={20} color={on ? labUi.primary : color.muted} />
                <View style={styles.flex}>
                  <Text style={styles.memberName} numberOfLines={1}>{p.nama || '(tanpa nama)'}</Text>
                  <Text style={styles.meta} numberOfLines={1}>{why ?? [p.nim, p.email].filter(Boolean).join(' · ')}</Text>
                </View>
              </Pressable>
            );
          })}
          {found.length === 0 && (
            <Text style={styles.helper}>{people.length === 0 ? 'Belum ada akun dengan peran ini.' : `Tidak ada yang cocok dengan “${q}”.`}</Text>
          )}
          {found.length > PICK_LIMIT && (
            <Text style={styles.helper}>Menampilkan {PICK_LIMIT} dari {found.length}. Ketik nama/NIM untuk mempersempit.</Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function AddPeopleSheet({ visible, peran, kelas, members, labs, source, aslabUid, onClose, onDone }: {
  visible: boolean;
  peran: LabMemberRole;
  kelas: KelasInfo;
  members: LabMember[];
  labs: Lab[];
  source: { people: Person[]; loading: boolean; error: string };
  aslabUid: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) {
      setSelected(new Set());
      setError('');
    }
  }, [visible, peran]);

  const inKelas = useMemo(() => new Set([...kelas.asprak, ...kelas.praktikan].map((m) => m.uid + m.peran)), [kelas]);

  function reason(p: Person): string | undefined {
    if (inKelas.has(p.uid + peran)) return 'Sudah di kelas ini';
    if (peran === 'PRAKTIKAN') {
      const other = findPraktikanClass(p.uid, kelas.mataKuliah, members);
      if (other) {
        const room = labs.find((l) => l.id === other.labId)?.nama;
        return `Sudah di ${kelasLabel(other.kelas)}${room ? ` (${room})` : ''}. Pakai Pindah kelas.`;
      }
    }
    return undefined;
  }

  async function save() {
    const people = source.people.filter((p) => selected.has(p.uid));
    if (people.length === 0) {
      setError(`Pilih minimal satu ${peran === 'ASPRAK' ? 'asprak' : 'praktikan'}.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await addPeopleToKelas(
        { labId: kelas.labId, mataKuliah: kelas.mataKuliah, kelas: kelas.kelas },
        people,
        peran,
        { members, labs },
        aslabUid,
      );
      const who = peran === 'ASPRAK' ? 'asprak' : 'praktikan';
      onDone(
        `${res.added} ${who} ditambahkan ke ${kelasLabel(kelas.kelas)}.` +
          (res.skipped.length ? ` Dilewati: ${res.skipped.join(' ')}` : ''),
      );
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet
      visible={visible}
      title={peran === 'ASPRAK' ? 'Tambah asprak' : 'Tambah praktikan'}
      onClose={() => !busy && onClose()}
    >
      <View style={styles.sheetBody}>
        <Text style={styles.helper}>
          {kelas.mataKuliah} · {kelasLabel(kelas.kelas)} · {kelas.lab?.nama ?? '-'}
        </Text>
        <PeoplePicker
          people={source.people}
          loading={source.loading}
          error={source.error}
          selected={selected}
          onToggle={(uid) =>
            setSelected((prev) => {
              const next = new Set(prev);
              if (next.has(uid)) next.delete(uid);
              else next.add(uid);
              return next;
            })
          }
          reason={reason}
        />
        {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={save}
          style={({ pressed }) => [styles.primary, busy && styles.disabled, pressed && styles.pressed]}
        >
          {busy ? <ActivityIndicator color={labUi.onPrimary} /> : <Text style={styles.primaryText}>Tambahkan ({selected.size})</Text>}
        </Pressable>
      </View>
    </BottomSheet>
  );
}

function AddKelasSheet({ visible, onClose, labs, members, asprakPeople, defaultLabId, aslabUid, onCreated }: {
  visible: boolean;
  onClose: () => void;
  labs: Lab[];
  members: LabMember[];
  asprakPeople: { people: Person[]; loading: boolean; error: string };
  defaultLabId: string | null;
  aslabUid: string;
  onCreated: (key: string, msg: string) => void;
}) {
  const [mataKuliah, setMataKuliah] = useState('');
  const [kelas, setKelas] = useState('');
  const [labId, setLabId] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setMataKuliah('');
    setKelas('');
    setLabId(defaultLabId ?? '');
    setSelected(new Set());
    setError('');
  }, [visible, defaultLabId]);

  // Saran mata kuliah dari kelas yang sudah ada (tanpa duplikat).
  const mkSuggestions = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => {
      const k = mataKuliahKey(m.mataKuliah);
      if (k && !map.has(k)) map.set(k, m.mataKuliah);
    });
    const q = mataKuliahKey(mataKuliah);
    return [...map.values()].filter((v) => !q || mataKuliahKey(v).includes(q)).sort().slice(0, 8);
  }, [members, mataKuliah]);

  const choices = useMemo(() => kelasChoices(members), [members]);
  const input = { labId, mataKuliah, kelas };
  const problem = mataKuliah.trim() && normalizeKelas(kelas) && labId ? validateKelas(input, members, labs) : null;

  async function save() {
    const people = asprakPeople.people.filter((p) => selected.has(p.uid));
    setBusy(true);
    setError('');
    try {
      await createKelas(input, people, { members, labs }, aslabUid);
      const slot = kelasSlot(mataKuliah, kelas);
      const room = labs.find((l) => l.id === labId)?.nama ?? '';
      onCreated(`${labId}::${slot}`, `${mataKuliah.trim()} ${kelasLabel(kelas)} dibuat di ${room}. Tambahkan praktikannya.`);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet visible={visible} title="Tambah kelas" onClose={() => !busy && onClose()}>
      <ScrollView style={styles.formScroll} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        <View style={styles.sheetBody}>
          <Text style={styles.label}>Mata kuliah</Text>
          <TextInput
            value={mataKuliah}
            onChangeText={setMataKuliah}
            placeholder="mis. Pemrograman Web"
            placeholderTextColor={color.placeholder}
            selectionColor={labUi.primary}
            style={styles.input}
            accessibilityLabel="Mata kuliah"
          />
          {mkSuggestions.length > 0 && (
            <View style={styles.wrapChips}>
              {mkSuggestions.map((mk) => (
                <Pressable key={mk} accessibilityRole="button" onPress={() => setMataKuliah(mk)} style={styles.suggestChip}>
                  <Text style={styles.suggestText} numberOfLines={1}>{mk}</Text>
                </Pressable>
              ))}
            </View>
          )}

          <Text style={styles.label}>Kelas</Text>
          <View style={styles.wrapChips}>
            {choices.map((c) => (
              <Chip key={c} label={kelasLabel(c)} active={normalizeKelas(kelas) === c} onPress={() => setKelas(c)} />
            ))}
          </View>
          <TextInput
            value={choices.includes(normalizeKelas(kelas)) ? '' : kelas}
            onChangeText={setKelas}
            placeholder="Kelas lain (mis. E atau IUP)"
            placeholderTextColor={color.placeholder}
            selectionColor={labUi.primary}
            style={styles.input}
            autoCapitalize="characters"
            accessibilityLabel="Kelas lain"
          />

          <Text style={styles.label}>Ruang</Text>
          {labs.length === 0 ? (
            <Text style={styles.helper}>Belum ada ruang. Tambahkan dulu di Kelola Lab.</Text>
          ) : (
            <View style={styles.wrapChips}>
              {labs.map((lab) => (
                <Chip key={lab.id} label={lab.nama} active={labId === lab.id} onPress={() => setLabId(lab.id)} />
              ))}
            </View>
          )}
          {!!problem && <Text style={styles.errorText}>{problem}</Text>}

          <Text style={styles.label}>Asprak ({selected.size} dipilih)</Text>
          <PeoplePicker
            people={asprakPeople.people}
            loading={asprakPeople.loading}
            error={asprakPeople.error}
            selected={selected}
            onToggle={(uid) =>
              setSelected((prev) => {
                const next = new Set(prev);
                if (next.has(uid)) next.delete(uid);
                else next.add(uid);
                return next;
              })
            }
            reason={() => undefined}
          />

          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <Pressable
            accessibilityRole="button"
            disabled={busy || !!problem}
            onPress={save}
            style={({ pressed }) => [styles.primary, (busy || !!problem) && styles.disabled, pressed && styles.pressed]}
          >
            {busy ? <ActivityIndicator color={labUi.onPrimary} /> : <Text style={styles.primaryText}>Simpan kelas</Text>}
          </Pressable>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  loader: { marginVertical: 12 },
  helper: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },
  label: { fontFamily: font.medium, fontSize: 13, color: color.ink, marginTop: 6 },
  errorText: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.danger, backgroundColor: color.dangerSoft, borderRadius: r.sm, padding: 10 },
  warnText: { fontFamily: font.medium, fontSize: 12, lineHeight: 18, color: color.danger },
  noticeBanner: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.success, backgroundColor: color.successSoft, borderRadius: r.sm, padding: 12 },

  shortcuts: { flexDirection: 'row', gap: 10 },
  shortcut: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: r.input,
    borderWidth: 1.5,
    borderColor: labUi.outline,
    backgroundColor: color.card,
  },
  shortcutText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 12, color: labUi.outline },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: r.pill,
    borderWidth: 1.5,
    borderColor: labUi.inputBorder,
    backgroundColor: color.card,
  },
  searchInput: { flex: 1, fontFamily: font.regular, fontSize: 14, color: color.ink, paddingVertical: 8 },

  chips: { gap: 8, paddingVertical: 2 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: r.pill,
    borderWidth: 1.5,
    borderColor: labUi.cardBorder,
    backgroundColor: color.card,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: labUi.primary, borderColor: labUi.primary },
  chipText: { fontFamily: font.semibold, fontSize: 13, color: labUi.outline },
  chipTextActive: { color: labUi.onPrimary },
  suggestChip: { maxWidth: '100%', paddingHorizontal: 12, minHeight: 32, borderRadius: r.pill, justifyContent: 'center', backgroundColor: labUi.warmSoft },
  suggestText: { fontFamily: font.semibold, fontSize: 12, color: labUi.warm },

  empty: { backgroundColor: color.card, borderRadius: r.card, padding: 22, gap: 6, alignItems: 'flex-start' },
  emptyTitle: { fontFamily: font.display, fontSize: 18, color: color.ink },

  section: { gap: 10 },
  sectionTitle: { fontFamily: font.display, fontSize: 18, color: color.ink, marginLeft: 4 },
  kelasCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: r.card,
    borderWidth: 3,
    borderColor: labUi.cardBorder,
    backgroundColor: color.card,
  },
  kelasBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: labUi.soft,
  },
  kelasBadgeText: { fontFamily: font.display, fontSize: 20, color: labUi.primary },
  kelasTitle: { fontFamily: font.display, fontSize: 18, color: color.ink },
  meta: { fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: color.muted },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },

  card: {
    backgroundColor: color.card,
    borderRadius: r.card,
    borderWidth: 3,
    borderColor: labUi.cardBorder,
    padding: 16,
    gap: 8,
  },
  eyebrow: { fontFamily: font.medium, fontSize: 13, color: labUi.warm },
  title: { fontFamily: font.display, fontSize: 26, lineHeight: 32, color: color.ink },
  roomRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  roomText: { flex: 1, fontFamily: font.regular, fontSize: 13, color: color.inkSoft },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { flexShrink: 1, fontFamily: font.display, fontSize: 18, color: color.ink },
  smallOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: r.pill,
    borderWidth: 1.5,
    borderColor: labUi.outline,
  },
  smallOutlineText: { fontFamily: font.semibold, fontSize: 12, color: labUi.outline },

  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: color.divider,
  },
  memberName: { fontFamily: font.semibold, fontSize: 14, color: color.ink },
  smallButton: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: r.button,
    backgroundColor: labUi.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: { fontFamily: font.semibold, fontSize: 12, color: color.onDark },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  addButton: { minHeight: 54, borderRadius: r.pill, backgroundColor: labUi.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: font.display, fontSize: 20, color: labUi.onPrimary },

  sheetBody: { gap: 10 },
  sheetList: { maxHeight: 320 },
  formScroll: { flexGrow: 0 },
  pickerWrap: { gap: 8 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: r.sm,
  },
  pickRowOn: { backgroundColor: labUi.soft },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderRadius: r.input,
    backgroundColor: labUi.secondarySoft,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: r.pill,
    borderWidth: 1.5,
    borderColor: labUi.inputBorder,
    backgroundColor: color.card,
    fontFamily: font.regular,
    fontSize: 15,
    color: color.ink,
  },
  primary: {
    minHeight: 50,
    borderRadius: r.pill,
    backgroundColor: labUi.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  primaryText: { fontFamily: font.display, fontSize: 18, color: labUi.onPrimary },
});
