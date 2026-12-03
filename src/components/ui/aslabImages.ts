// src/components/ui/aslabImages.ts
// Gambar khusus Aslab (Figma: Home Screen Aslab & "Group 29").
// Dipisah dari src/theme/assets.ts supaya perubahan branding Aslab tidak menyentuh file bersama.
import { ImageSourcePropType } from 'react-native';

export const aslabImages = {
  // Kepala bunny Aslab berkacamata satu, kanvas 384 x 405 (sama dengan mascot-head.png),
  // dipakai di BottomNav dan GreetingHeader.
  mascotHead: require('../../../assets/images/ui/mascot-head-aslab.png') as ImageSourcePropType,
  // Badan bunny Aslab utuh (504 x 629), dipakai di HeroCard variant "aslab".
  mascotHero: require('../../../assets/images/ui/mascot-hero-aslab.png') as ImageSourcePropType,
  // Ikon menu "Kelola Lab": labu Erlenmeyer + roda gigi. Ikon PNG lain bergaya sama (garis tebal, ujung bulat).
  iconKelolaLab: require('../../../assets/images/ui/icon-kelola-lab.png') as ImageSourcePropType,
} as const;
