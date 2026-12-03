import { Feather } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { images } from '../../theme/assets';
import { font, radius, roleTheme } from '../../theme/tokens';
import { aslabImages } from './aslabImages';

type Variant = 'praktikan' | 'asisten' | 'aslab';

// ===== Posisi maskot (dari Figma, kartu 354 x 194) =====
// Kalau maskot terlihat terlalu tinggi/rendah, ubah `bottom`:
// angka lebih kecil (lebih negatif) = maskot turun.
// Gambar mascot-hero*.png sudah utuh & sudah diputar, jadi di sini cukup diletakkan.
// `bottom` diukur dari TEPI BAWAH kartu (sama seperti kaki), supaya wajah dan kaki tetap
// menempel walaupun kartu lebih tinggi karena teksnya dua baris.
// Negatif = bagian bawah gambar keluar di bawah kartu (tertutup kaki).
const MASCOT: Record<Variant, { width: number; height: number; left: number; bottom: number }> = {
  // Figma "Group 4 1": top -22 & tinggi 221 pada kartu 194 -> bottom -5.
  praktikan: { width: 200, height: 221, left: 166, bottom: -5 },
  asisten: { width: 200, height: 221, left: 166, bottom: -5 },
  // Figma Home Screen Aslab: bunny "Group 29" x 162..330, telinga 10 px di atas kartu,
  // tali kacamata berakhir di belakang kaki.
  aslab: { width: 168, height: 210, left: 162, bottom: -6 },
};
// Kaki maskot menutupi bagian bawah wajah dan tepi bawah kartu.
const PAWS: Record<Variant, { left: number }[]> = {
  praktikan: [{ left: 184 }, { left: 271 }],
  asisten: [{ left: 184 }, { left: 271 }],
  aslab: [{ left: 184 }, { left: 271 }],
};
const PAW = { width: 51, height: 40, bottom: -14 };

const HERO_IMAGE = {
  praktikan: images.mascotHero,
  asisten: images.mascotHeroAsisten,
  aslab: aslabImages.mascotHero,
} as const;

// Kartu sorotan di beranda: tanggal, ringkasan hari ini, tombol aksi, dan maskot.
// praktikan: kartu oranye; asisten: kartu mint, maskot berkacamata; aslab: kartu ungu, bunny Aslab.
export function HeroCard({ dayLabel, dateLabel, summary, highlight, actionLabel, onAction, variant = 'praktikan' }: {
  variant?: Variant;
  dayLabel: string;
  dateLabel: string;
  summary: string;
  highlight?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const theme = roleTheme[variant];
  const m = MASCOT[variant];
  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: theme.heroBg, paddingRight: FIGMA_CARD_WIDTH - m.left + 6 }]}>
        <View style={styles.texts}>
          <Text style={[styles.date, { color: theme.heroText }]}>
            {dayLabel},{'\n'}{dateLabel}
          </Text>
          <Text style={[styles.summary, { color: theme.heroText }]} numberOfLines={2}>
            {summary}
            {highlight ? <Text style={styles.highlight}>{highlight}</Text> : null}
          </Text>
          {actionLabel && onAction && (
            <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8} style={styles.action}>
              <Text style={[styles.actionText, { color: theme.heroText }]}>{actionLabel}</Text>
              <Feather name="chevron-right" size={18} color={theme.heroText} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Lapisan maskot selebar kartu, supaya posisinya mengikuti koordinat Figma. */}
      <View style={styles.mascotLayer} pointerEvents="none">
        <View style={styles.mascotArea}>
          <Image
            source={HERO_IMAGE[variant]}
            resizeMode="contain"
            style={[styles.mascot, { width: m.width, height: m.height, left: m.left, bottom: m.bottom }]}
          />
          {PAWS[variant].map((paw) => (
            <Image key={paw.left} source={images.mascotPaw} style={[styles.paw, { left: paw.left }]} resizeMode="contain" />
          ))}
        </View>
      </View>
    </View>
  );
}

// Lebar kartu di Figma. Pada layar yang lebih sempit/lebar, area maskot
// ditempel ke kanan kartu sehingga jarak ke tepi kanan tetap sama seperti Figma.
const FIGMA_CARD_WIDTH = 354;

const styles = StyleSheet.create({
  wrap: { position: 'relative', marginTop: 28, marginBottom: 14 },
  card: {
    minHeight: 194,
    borderRadius: radius.card,
    paddingVertical: 22,
    paddingLeft: 25,
    justifyContent: 'center',
  },
  texts: { gap: 8 },
  date: { fontFamily: font.display, fontSize: 32, lineHeight: 36 },
  summary: { fontFamily: font.display, fontSize: 14, lineHeight: 19 },
  highlight: { textDecorationLine: 'underline' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, alignSelf: 'flex-start' },
  actionText: { fontFamily: font.semiboldItalic, fontSize: 15 },
  mascotLayer: { position: 'absolute', top: 0, bottom: 0, right: 0, width: FIGMA_CARD_WIDTH },
  mascotArea: { flex: 1 },
  mascot: { position: 'absolute' },
  paw: { position: 'absolute', width: PAW.width, height: PAW.height, bottom: PAW.bottom },
});
