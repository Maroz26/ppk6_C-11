// src/screens/BulkInsertScreen.tsx
// Insert massal/satuan (Sprint 4, khusus Aslab). Tiga fitur terpisah dalam satu halaman,
// dipilih lewat ?mode=lab|praktikan|asprak:
//   unduh template -> unggah CSV/XLSX (atau tambah satu baris manual)
//   -> daftar hasil yang bisa diedit, diterima, atau ditolak -> simpan.
// Kerangka halaman sama seperti LabFormScreen (DecoratedScreen tone "asisten").
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { DecoratedScreen } from '../components/ui/DecoratedScreen';
import { StatusPill } from '../components/ui/StatusPill';
import { useApp } from '../context/AppContext';
import { LAB_PRESETS, LabPreset } from '../data/labPresets';
import { useLabMembers } from '../hooks/useLabMembers';
import { useLabs } from '../hooks/useLabs';
import {
  BULK_MODE_ORDER,
  BULK_MODES,
  BulkMode,
  Candidate,
  checkLabDrafts,
  checkMemberDrafts,
  exportCount as countExport,
  emptyLabDraft,
  emptyMemberDraft,
  LabDraft,
  loadCandidates,
  MemberDraft,
  pickAndParse,
  readyKeys,
  savedKelas,
  saveLabDrafts,
  saveMemberDrafts,
  shareExport,
  shareTemplate,
  TemplateFormat,
} from '../services/bulkInsertService';
import { labErrorMessage } from '../services/labService';
import { kelasChoices, kelasKey, kelasLabel, normalizeKelas } from '../utils/kelas';
import { color, font, radius as r, shadow } from '../theme/tokens';
import { LabMemberRole } from '../types';

const FALLBACK_MODES: Record<BulkMode, { label: string; hint: string }> = {
  lab: {
    label: 'Lab',
    hint: 'Isi data lab (Lab A, Lab AP, Lab B, Lab C, Lab D). Mata kuliah dan kelas (A, B, C, D) opsional.',
  },
  praktikan: {
    label: 'Praktikan',
    hint: 'Hubungkan akun praktikan ke lab (Lab A, Lab AP, Lab B, Lab C, Lab D) dengan email, NIM, nama lokasi, dan kelas (A, B, C, D).',
  },
  asprak: {
    label: 'Asprak',
    hint: 'Hubungkan akun asprak ke lab (Lab A, Lab AP, Lab B, Lab C, Lab D) dengan email, NIM, nama lokasi, dan kelas (A, B, C, D).',
  },
};

const FALLBACK_MODE_ORDER: BulkMode[] = ['lab', 'praktikan', 'asprak'];

function parseMode(value: unknown): BulkMode {
  return value === 'praktikan' || value === 'asprak' ? value : 'lab';
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {!!hint && <Text style={styles.muted}>{hint}</Text>}
      {children}
    </View>
  );
}

function MiniField({ label, invalid, ...props }: TextInputProps & { label: string; invalid?: boolean }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={color.placeholder}
        selectionColor={color.purpleDeep}
        autoCorrect={false}
        style={[styles.input, invalid && styles.inputInvalid]}
        {...props}
      />
    </View>
  );
}

export default function BulkInsertScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const { currentUser, role } = useApp() ?? {};
  const isAslab = role === 'ASLAB';
  const { labs = [] } = useLabs() ?? {};
  const kelasSaran = useMemo(
    () => (typeof savedKelas === 'function' ? savedKelas(labs) : kelasChoices(labs)),
    [labs],
  );
  const { members = [] } = useLabMembers(isAslab) ?? {};

  const [mode, setMode] = useState<BulkMode>(parseMode(params?.mode));
  const modes = BULK_MODES ?? FALLBACK_MODES;
  const modeOrder = BULK_MODE_ORDER ?? FALLBACK_MODE_ORDER;
  const def = modes[mode] ?? FALLBACK_MODES[mode];
  const peran: LabMemberRole = mode === 'asprak' ? 'ASPRAK' : 'PRAKTIKAN';
  const isMember = mode !== 'lab';

  const [labDrafts, setLabDrafts] = useState<LabDraft[]>([]);
  const [memberDrafts, setMemberDrafts] = useState<MemberDraft[]>([]);
  const [fileName, setFileName] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [sharing, setSharing] = useState<TemplateFormat | null>(null);
  const [exporting, setExporting] = useState<TemplateFormat | null>(null);
  const [saving, setSaving] = useState(false);

  // Daftar akun untuk mencocokkan NIM (hanya untuk mode praktikan/asprak).
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidatesReady, setCandidatesReady] = useState(false);
  const [candidatesError, setCandidatesError] = useState('');

  // Ganti mode = mulai dari awal (tiap fitur punya daftar sendiri).
  useEffect(() => {
    setLabDrafts([]);
    setMemberDrafts([]);
    setFileName('');
    setNotice('');
    setError('');
  }, [mode]);

  useEffect(() => {
    if (!isAslab || mode === 'lab') return;
    let active = true;
    setCandidatesReady(false);
    setCandidatesError('');
    if (typeof loadCandidates === 'function') {
      loadCandidates(peran)
        .then((list) => {
          if (!active) return;
          setCandidates(list ?? []);
          setCandidatesReady(true);
        })
        .catch((err) => {
          if (!active) return;
          setCandidatesError(labErrorMessage(err));
        });
    }
    return () => {
      active = false;
    };
  }, [isAslab, mode, peran]);

  const labChecks = useMemo(
    () => (typeof checkLabDrafts === 'function' ? checkLabDrafts(labDrafts, labs) : {}) ?? {},
    [labDrafts, labs],
  );
  const memberChecks = useMemo(
    () =>
      (typeof checkMemberDrafts === 'function'
        ? checkMemberDrafts(memberDrafts, peran, { labs, candidates, members })
        : {}) ?? {},
    [memberDrafts, peran, labs, candidates, members],
  );

  const drafts = isMember ? memberDrafts : labDrafts;
  const checks: Record<string, { errors: string[] } | string[]> = isMember ? memberChecks : labChecks;
  const errorsOf = (key: string): string[] => {
    const c = checks[key];
    return Array.isArray(c) ? c : c?.errors ?? [];
  };

  const accepted = drafts.filter((d) => d.decision === 'ACCEPT');
  const ready = (typeof readyKeys === 'function' ? readyKeys(checks, drafts) : []) ?? [];
  const problemCount = accepted.length - ready.length;
  const waitingAccounts = isMember && !candidatesReady;
  const canSave = isAslab && !saving && !waitingAccounts && ready.length > 0 && problemCount === 0;

  function patchLab(key: string, patch: Partial<LabDraft>) {
    setNotice('');
    setLabDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  }
  function patchMember(key: string, patch: Partial<MemberDraft>) {
    setNotice('');
    setMemberDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  }
  function removeRow(key: string) {
    setLabDrafts((list) => list.filter((d) => d.key !== key));
    setMemberDrafts((list) => list.filter((d) => d.key !== key));
  }
  function clearAll() {
    setLabDrafts([]);
    setMemberDrafts([]);
    setFileName('');
    setNotice('');
    setError('');
  }
  function addManual() {
    setNotice('');
    setError('');
    if (isMember) setMemberDrafts((list) => [...list, emptyMemberDraft()]);
    else setLabDrafts((list) => [...list, emptyLabDraft()]);
  }

  async function downloadTemplate(format: TemplateFormat) {
    setSharing(format);
    setError('');
    try {
      await shareTemplate(mode, format);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Template tidak dapat dibuat. Coba lagi.');
    } finally {
      setSharing(null);
    }
  }

  // Ekspor data yang saat ini tersimpan di Firestore (labs / labMembers), kolom sama dengan template.
  const exportCount = useMemo(
    () => (typeof countExport === 'function' ? countExport(mode, { labs, members, accounts: candidates }) : 0),
    [mode, labs, members, candidates],
  );
  const exportWaiting = isMember && !candidatesReady; // daftar akun belum termuat

  async function exportData(format: TemplateFormat) {
    setExporting(format);
    setError('');
    try {
      await shareExport(mode, format, { labs, members, accounts: candidates });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Data tidak dapat diekspor. Coba lagi.');
    } finally {
      setExporting(null);
    }
  }

  async function upload() {
    setReading(true);
    setError('');
    setNotice('');
    const result = await pickAndParse(mode);
    setReading(false);
    if (!result.ok) {
      if (result.reason !== 'DIBATALKAN') setError(result.message);
      return;
    }
    setFileName(result.fileName);
    if (isMember) setMemberDrafts((list) => [...list, ...(result.drafts as MemberDraft[])]);
    else setLabDrafts((list) => [...list, ...(result.drafts as LabDraft[])]);
    setNotice(`${result.drafts.length} baris dibaca dari ${result.fileName}. Periksa lalu terima atau tolak tiap baris.`);
  }

  async function save() {
    if (!currentUser || !canSave) return;
    setSaving(true);
    setError('');
    try {
      const summary = isMember
        ? await saveMemberDrafts(memberDrafts, peran, { labs, candidates, members }, currentUser.id)
        : await saveLabDrafts(labDrafts, labs, currentUser.id);
      clearAll();
      setNotice(
        `${summary.saved} baris tersimpan${summary.skipped > 0 ? `, ${summary.skipped} baris ditolak/dilewati` : ''}. Data sudah muncul di dashboard.`,
      );
    } catch (err) {
      setError(labErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!isAslab) {
    return (
      <DecoratedScreen title="Insert Data" tone="asisten">
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Khusus Aslab</Text>
          <Text style={styles.muted}>Halaman ini hanya untuk akun dengan peran Aslab.</Text>
        </View>
      </DecoratedScreen>
    );
  }

  return (
    <DecoratedScreen
      title="Insert Data"
      tone="asisten"
      footer={
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSave }}
          disabled={!canSave}
          onPress={save}
          style={({ pressed }) => [styles.saveButton, shadow.float, (!canSave || pressed) && styles.pressed]}
        >
          {saving ? (
            <ActivityIndicator color={color.onDark} />
          ) : (
            <Text style={styles.saveText}>
              {ready.length > 0 ? `Simpan ${ready.length} baris` : 'Simpan'}
            </Text>
          )}
        </Pressable>
      }
    >
      <View style={styles.chips} accessibilityRole="tablist">
        {modeOrder.map((value) => {
          const active = value === mode;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setMode(value)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {modes[value]?.label ?? value}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Section title="1. Unduh Template" hint={def.hint}>
        <View style={styles.row}>
          {(['csv', 'xlsx'] as TemplateFormat[]).map((format) => (
            <Pressable
              key={format}
              accessibilityRole="button"
              disabled={sharing !== null}
              onPress={() => downloadTemplate(format)}
              style={({ pressed }) => [styles.outline, styles.flex, (pressed || sharing !== null) && styles.pressed]}
            >
              {sharing === format ? (
                <ActivityIndicator color={color.purpleInk} />
              ) : (
                <Feather name="download" size={16} color={color.purpleInk} />
              )}
              <Text style={styles.outlineText}>{format.toUpperCase()}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.muted}>Baris contoh di template hanya contoh. Hapus atau tolak saat pratinjau.</Text>

        <Text style={styles.subTitle}>Ekspor data tersimpan ({exportCount} baris)</Text>
        <Text style={styles.muted}>
          {isMember
            ? 'Berisi semua akun terdaftar. Kolom nama_lokasi kosong untuk yang belum masuk lab: isi lalu unggah kembali.'
            : 'Diambil langsung dari Firestore dengan kolom yang sama seperti template.'}
        </Text>
        <View style={styles.row}>
          {(['csv', 'xlsx'] as TemplateFormat[]).map((format) => {
            const disabled = exporting !== null || exportWaiting || exportCount === 0;
            return (
              <Pressable
                key={format}
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => exportData(format)}
                style={({ pressed }) => [styles.outline, styles.flex, (pressed || disabled) && styles.pressed]}
              >
                {exporting === format ? (
                  <ActivityIndicator color={color.purpleInk} />
                ) : (
                  <Feather name="share" size={16} color={color.purpleInk} />
                )}
                <Text style={styles.outlineText}>Ekspor {format.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title="2. Unggah atau Isi Manual" hint="Unggah file yang sudah diisi, atau tambah satu baris untuk insert satuan.">
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            disabled={reading || waitingAccounts}
            onPress={upload}
            style={({ pressed }) => [styles.primary, styles.flex, (pressed || reading || waitingAccounts) && styles.pressed]}
          >
            {reading ? <ActivityIndicator color={color.onDark} /> : <Feather name="upload" size={16} color={color.onDark} />}
            <Text style={styles.primaryText}>{reading ? 'Membaca...' : 'Unggah file'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={addManual}
            style={({ pressed }) => [styles.outline, styles.flex, pressed && styles.pressed]}
          >
            <Feather name="plus" size={16} color={color.purpleInk} />
            <Text style={styles.outlineText}>Tambah baris</Text>
          </Pressable>
        </View>
        {isMember && !candidatesReady && !candidatesError && (
          <Text style={styles.muted}>Memuat daftar akun {peran === 'PRAKTIKAN' ? 'praktikan' : 'asprak'}...</Text>
        )}
        {!!candidatesError && <Text style={styles.hintError}>{candidatesError}</Text>}
        {!!fileName && <Text style={styles.muted}>File: {fileName}</Text>}
      </Section>

      {!!notice && <Text style={styles.noticeBanner} accessibilityRole="alert">{notice}</Text>}
      {!!error && <Text style={styles.errorBanner} accessibilityRole="alert">{error}</Text>}

      <Section
        title={`3. Pratinjau (${drafts.length})`}
        hint={
          drafts.length === 0
            ? 'Belum ada baris. Unggah file atau tambah baris manual.'
            : `${ready.length} siap simpan · ${problemCount} perlu dilengkapi · ${drafts.length - accepted.length} ditolak`
        }
      >
        {drafts.length > 0 && (
          <>
            <ScrollView style={styles.preview} nestedScrollEnabled showsVerticalScrollIndicator contentContainerStyle={styles.previewContent}>
              {isMember
                ? memberDrafts.map((d, i) => (
                    <MemberRow
                      key={d.key}
                      index={i + 1}
                      draft={d}
                      check={memberChecks[d.key]}
                      labNames={labs.map((l) => l.nama)}
                      kelasNames={kelasSaran}
                      onPatch={(patch) => patchMember(d.key, patch)}
                      onRemove={() => removeRow(d.key)}
                    />
                  ))
                : labDrafts.map((d, i) => (
                    <LabRow
                      key={d.key}
                      kelasNames={kelasSaran}
                      index={i + 1}
                      draft={d}
                      errors={labChecks[d.key] ?? []}
                      onPatch={(patch) => patchLab(d.key, patch)}
                      onRemove={() => removeRow(d.key)}
                    />
                  ))}
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={clearAll} hitSlop={6} style={styles.clearLink}>
              <Feather name="trash-2" size={14} color={color.danger} />
              <Text style={styles.clearText}>Kosongkan daftar</Text>
            </Pressable>
          </>
        )}
        {problemCount > 0 && (
          <Text style={styles.hintWarning}>Lengkapi atau tolak baris yang bermasalah sebelum menyimpan.</Text>
        )}
      </Section>

      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backLink}>
        <Text style={styles.outlineText}>Kembali</Text>
      </Pressable>
    </DecoratedScreen>
  );
}

// ===== Baris pratinjau =====

function RowShell({ index, decision, errors, summary, onDecision, onRemove, children }: {
  index: number;
  decision: 'ACCEPT' | 'DENY';
  errors: string[];
  summary: string;
  onDecision: (d: 'ACCEPT' | 'DENY') => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const denied = decision === 'DENY';
  const ok = errors.length === 0;
  return (
    <View style={[styles.rowCard, denied && styles.rowDenied, !denied && !ok && styles.rowProblem]}>
      <View style={styles.rowHeader}>
        <Text style={styles.rowIndex}>#{index}</Text>
        <View style={styles.flex}>
          {denied ? (
            <StatusPill label="Ditolak" tone="neutral" />
          ) : ok ? (
            <StatusPill label="Siap" tone="success" />
          ) : (
            <StatusPill label="Perlu dilengkapi" tone="warning" />
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !denied }}
          onPress={() => onDecision('ACCEPT')}
          style={[styles.decision, !denied && styles.decisionAccept]}
        >
          <Text style={[styles.decisionText, !denied && styles.decisionTextOn]}>Terima</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: denied }}
          onPress={() => onDecision('DENY')}
          style={[styles.decision, denied && styles.decisionDeny]}
        >
          <Text style={[styles.decisionText, denied && styles.decisionTextOn]}>Tolak</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Hapus baris ${index}`} onPress={onRemove} hitSlop={8}>
          <Feather name="x" size={18} color={color.muted} />
        </Pressable>
      </View>

      {denied ? (
        <Text style={styles.muted} numberOfLines={1}>{summary || '(baris kosong)'}</Text>
      ) : (
        <>
          {children}
          {errors.map((e) => (
            <Text key={e} style={styles.hintError}>• {e}</Text>
          ))}
        </>
      )}
    </View>
  );
}

function LabRow({ index, draft, errors, kelasNames, onPatch, onRemove }: {
  index: number;
  draft: LabDraft;
  kelasNames: string[];
  errors: string[];
  onPatch: (patch: Partial<LabDraft>) => void;
  onRemove: () => void;
}) {
  const blank = (v: string) => v.trim() === '';
  const selectedKelas = normalizeKelas(draft.kelas);
  const selectedLabKey = draft.nama.trim().toLowerCase();

  function applyPreset(preset: LabPreset) {
    const patch: Partial<LabDraft> = {
      nama: preset.nama,
      gedung: draft.gedung.trim() ? draft.gedung : preset.gedung,
      radius: draft.radius.trim() ? draft.radius : String(preset.radius),
    };
    if (preset.latitude !== null && preset.longitude !== null) {
      patch.latitude = String(preset.latitude);
      patch.longitude = String(preset.longitude);
    }
    onPatch(patch);
  }

  return (
    <RowShell
      index={index}
      decision={draft.decision}
      errors={errors}
      summary={`${draft.nama || '(tanpa lokasi)'}${draft.mataKuliah ? ` · ${draft.mataKuliah}` : ''}${draft.kelas ? ` · ${kelasLabel(draft.kelas)}` : ''}`}
      onDecision={(decision) => onPatch({ decision })}
      onRemove={onRemove}
    >
      <MiniField label="Nama lokasi" value={draft.nama} onChangeText={(v) => onPatch({ nama: v })} placeholder="Lab A" invalid={blank(draft.nama)} />
      <View style={styles.suggest}>
        {LAB_PRESETS.map((preset) => {
          const active = selectedLabKey === preset.nama.trim().toLowerCase();
          return (
            <Pressable
              key={preset.nama}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => applyPreset(preset)}
              style={[styles.suggestChip, active && styles.suggestChipActive]}
            >
              <Text style={[styles.suggestText, active && styles.suggestTextActive]}>{preset.nama}</Text>
            </Pressable>
          );
        })}
      </View>
      <MiniField label="Mata kuliah (opsional)" value={draft.mataKuliah} onChangeText={(v) => onPatch({ mataKuliah: v })} placeholder="Pemrograman Web" />
      <MiniField label="Kelas (opsional)" value={draft.kelas} onChangeText={(v) => onPatch({ kelas: v })} placeholder="Kelas A" />
      {kelasNames.length > 0 && (
        <View style={styles.suggest}>
          {kelasNames.slice(0, 8).map((k) => {
            const active = selectedKelas !== '' && kelasKey(selectedKelas) === kelasKey(k);
            return (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => onPatch({ kelas: k })}
                style={[styles.suggestChip, active && styles.suggestChipActive]}
              >
                <Text style={[styles.suggestText, active && styles.suggestTextActive]}>{kelasLabel(k)}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <MiniField label="Gedung / lokasi" value={draft.gedung} onChangeText={(v) => onPatch({ gedung: v })} invalid={blank(draft.gedung)} />
      <View style={styles.row}>
        <View style={styles.flex}>
          <MiniField label="Latitude" value={draft.latitude} onChangeText={(v) => onPatch({ latitude: v })} keyboardType="numbers-and-punctuation" invalid={blank(draft.latitude)} />
        </View>
        <View style={styles.flex}>
          <MiniField label="Longitude" value={draft.longitude} onChangeText={(v) => onPatch({ longitude: v })} keyboardType="numbers-and-punctuation" invalid={blank(draft.longitude)} />
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.flex}>
          <MiniField label="Radius (m)" value={draft.radius} onChangeText={(v) => onPatch({ radius: v })} keyboardType="number-pad" invalid={blank(draft.radius)} />
        </View>
        <View style={styles.flex}>
          <MiniField label="Toleransi (menit)" value={draft.toleransi} onChangeText={(v) => onPatch({ toleransi: v })} keyboardType="number-pad" invalid={blank(draft.toleransi)} />
        </View>
      </View>
    </RowShell>
  );
}

function MemberRow({ index, draft, check, labNames, kelasNames, onPatch, onRemove }: {
  index: number;
  draft: MemberDraft;
  check?: { errors: string[]; user?: Candidate };
  labNames: string[];
  kelasNames: string[];
  onPatch: (patch: Partial<MemberDraft>) => void;
  onRemove: () => void;
}) {
  const errors = check?.errors ?? [];
  const blank = (v: string) => v.trim() === '';
  const emailProblem = errors.some((e) => /email/i.test(e));
  const nimProblem = errors.some((e) => /nim/i.test(e));
  const labProblem = errors.some((e) => /lokasi|kelas/i.test(e) && !/Sudah terdaftar/.test(e));
  const selectedLabKey = draft.namaLokasi.trim().toLowerCase();
  const selectedKelas = normalizeKelas(draft.kelas);
  return (
    <RowShell
      index={index}
      decision={draft.decision}
      errors={errors}
      summary={`${draft.email || draft.nim} · ${draft.namaLokasi}${draft.kelas ? ` · ${kelasLabel(draft.kelas)}` : ''}`}
      onDecision={(decision) => onPatch({ decision })}
      onRemove={onRemove}
    >
      <MiniField
        label="Email"
        value={draft.email}
        onChangeText={(v) => onPatch({ email: v })}
        keyboardType="email-address"
        autoCapitalize="none"
        invalid={blank(draft.email) || emailProblem}
      />
      <MiniField
        label="NIM"
        value={draft.nim}
        onChangeText={(v) => onPatch({ nim: v })}
        keyboardType="number-pad"
        invalid={blank(draft.nim) || nimProblem}
      />
      <MiniField
        label="Nama"
        value={draft.nama}
        onChangeText={(v) => onPatch({ nama: v })}
      />
      {check?.user ? (
        <Text style={styles.hintOk}>
          Akun: {check.user.nama} ({check.user.nim} · {check.user.email})
        </Text>
      ) : (
        !!draft.nama && <Text style={styles.muted}>Nama di file: {draft.nama}</Text>
      )}
      <MiniField label="Nama lokasi" value={draft.namaLokasi} onChangeText={(v) => onPatch({ namaLokasi: v })} placeholder="Lab A" invalid={labProblem} />
      {labNames.length > 0 && (
        <View style={styles.suggest}>
          {labNames.slice(0, 8).map((name) => {
            const active = selectedLabKey === name.trim().toLowerCase();
            return (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => onPatch({ namaLokasi: name })}
                style={[styles.suggestChip, active && styles.suggestChipActive]}
              >
                <Text style={[styles.suggestText, active && styles.suggestTextActive]}>{name}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <MiniField label="Kelas (opsional)" value={draft.kelas} onChangeText={(v) => onPatch({ kelas: v })} placeholder="Kelas A" />
      {kelasNames.length > 0 && (
        <View style={styles.suggest}>
          {kelasNames.slice(0, 8).map((k) => {
            const active = selectedKelas !== '' && kelasKey(selectedKelas) === kelasKey(k);
            return (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => onPatch({ kelas: k })}
                style={[styles.suggestChip, active && styles.suggestChipActive]}
              >
                <Text style={[styles.suggestText, active && styles.suggestTextActive]}>{kelasLabel(k)}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <MiniField label="Mata kuliah (opsional)" value={draft.mataKuliah} onChangeText={(v) => onPatch({ mataKuliah: v })} />
    </RowShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: 10 },
  pressed: { opacity: 0.6 },
  card: {
    backgroundColor: color.card,
    borderWidth: 3,
    borderColor: color.lavender,
    borderRadius: r.card,
    padding: 20,
    gap: 10,
  },
  cardTitle: { fontFamily: font.display, fontSize: 20, color: color.ink },
  subTitle: { fontFamily: font.semibold, fontSize: 14, color: color.ink, marginTop: 6 },
  muted: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.muted },

  chips: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1,
    minHeight: 44,
    borderRadius: r.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: color.lavender,
    backgroundColor: color.card,
  },
  chipActive: { backgroundColor: color.plum, borderColor: color.plum },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: color.purpleInk },
  chipTextActive: { color: color.onDark },

  primary: {
    minHeight: 48,
    flexDirection: 'row',
    gap: 8,
    borderRadius: r.pill,
    backgroundColor: color.plum,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontFamily: font.semibold, fontSize: 14, color: color.onDark },
  outline: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: r.pill,
    borderWidth: 1.5,
    borderColor: color.purpleInk,
  },
  outlineText: { fontFamily: font.semibold, fontSize: 14, color: color.purpleInk },
  backLink: { alignSelf: 'center', paddingVertical: 8 },

  noticeBanner: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.success, backgroundColor: color.successSoft, borderRadius: r.sm, padding: 12 },
  errorBanner: { fontFamily: font.medium, fontSize: 13, lineHeight: 19, color: color.danger, backgroundColor: color.dangerSoft, borderRadius: r.sm, padding: 12 },
  hintError: { fontFamily: font.medium, fontSize: 12, lineHeight: 17, color: color.danger },
  hintWarning: { fontFamily: font.medium, fontSize: 12, color: color.warning },
  hintOk: { fontFamily: font.medium, fontSize: 12, color: color.success },

  preview: { maxHeight: 460 },
  previewContent: { gap: 10 },
  rowCard: {
    gap: 8,
    padding: 12,
    borderRadius: r.input,
    backgroundColor: color.surface,
    borderWidth: 1.5,
    borderColor: color.successSoft,
  },
  rowProblem: { borderColor: color.warning },
  rowDenied: { opacity: 0.6, borderColor: color.divider },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowIndex: { fontFamily: font.display, fontSize: 16, color: color.purpleInk },
  decision: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: r.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: color.lavender,
    backgroundColor: color.card,
  },
  decisionAccept: { backgroundColor: color.success, borderColor: color.success },
  decisionDeny: { backgroundColor: color.danger, borderColor: color.danger },
  decisionText: { fontFamily: font.semibold, fontSize: 12, color: color.purpleInk },
  decisionTextOn: { color: color.onDark },

  field: { gap: 4 },
  label: { fontFamily: font.medium, fontSize: 12, color: color.ink },
  input: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: r.pill,
    borderWidth: 1.5,
    borderColor: color.purpleInk,
    backgroundColor: color.card,
    fontFamily: font.regular,
    fontSize: 14,
    color: color.ink,
  },
  inputInvalid: { borderColor: color.danger, backgroundColor: color.dangerSoft },

  suggest: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  suggestChip: { paddingHorizontal: 12, minHeight: 32, borderRadius: r.pill, justifyContent: 'center', backgroundColor: color.lavenderSoft },
  suggestChipActive: { backgroundColor: color.plum },
  suggestText: { fontFamily: font.semibold, fontSize: 12, color: color.purpleInk },
  suggestTextActive: { color: color.onDark },

  clearLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end', minHeight: 32 },
  clearText: { fontFamily: font.semibold, fontSize: 12, color: color.danger },

  saveButton: { minHeight: 54, borderRadius: r.pill, backgroundColor: color.plum, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontFamily: font.display, fontSize: 20, color: color.onDark },
});