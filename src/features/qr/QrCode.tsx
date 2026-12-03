// src/features/qr/QrCode.tsx
// menggambar qr code dengan view biasa (tanpa svg/modul native).
// matriks qr dibuat oleh qrcode-generator, lalu tiap baris digambar per potongan modul gelap.
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { View } from 'react-native';

// qr butuh kontras tinggi agar mudah dipindai, jadi sengaja hitam di atas putih
const dark = '#000000';
const light = '#FFFFFF';
const quietZone = 4; // margin wajib qr, dalam satuan modul

type Run = { row: number; col: number; len: number };

export function QrCode({ value, size = 240 }: { value: string; size?: number }) {
  const { count, runs } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    const result: Run[] = [];
    for (let row = 0; row < n; row++) {
      let col = 0;
      while (col < n) {
        if (!qr.isDark(row, col)) {
          col++;
          continue;
        }
        const start = col;
        while (col < n && qr.isDark(row, col)) col++;
        result.push({ row, col: start, len: col - start });
      }
    }
    return { count: n, runs: result };
  }, [value]);

  // ukuran modul dibulatkan supaya tidak ada garis tipis di antara modul
  const cell = Math.max(1, Math.floor(size / (count + quietZone * 2)));
  const total = cell * (count + quietZone * 2);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Kode QR presensi"
      style={{ width: total, height: total, backgroundColor: light }}
    >
      {runs.map((r) => (
        <View
          key={`${r.row}-${r.col}`}
          style={{
            position: 'absolute',
            top: (r.row + quietZone) * cell,
            left: (r.col + quietZone) * cell,
            width: r.len * cell,
            height: cell,
            backgroundColor: dark,
          }}
        />
      ))}
    </View>
  );
}
