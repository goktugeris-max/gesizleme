# Isı pompası kuyu boyutlandırma (GHEtool) — 1.1.2027, kullanıcı isteği, taslak

- Hesap: `collector/lab_kuyu.py`, iş akışı `lab-kuyu.yml` ("Laboratuvar: Kuyu Boyutlandırma (GHEtool)"; elle ve referans çizgisi iş akışı bitince), çıktı `data/lab/kuyu_boyutlandirma.json` (bot), sayfa `laboratuvar/kuyu-boyutlandirma.js`. Çalışma ~4 dk.
- Tesisler `data/lab_tesisler.json`'dan, son tam yıl. En çok 576 kuyu (ikili arama); Buca SYK'da ısının tamamı buna sığmıyor, hibrit 552 kuyu. Isı = m³ × 9,59 kWh/m³ × 0,90. Soğutma yükü bilinmiyor, yalnız ısıtma.
- Tepe yük: `data/lab/referans_cizgisi.json` önerilen baz modelinin 0 °C'deki günlük gazı (TS 825 İzmir tasarım dış sıcaklığı) ÷ 12 saat; dosya yoksa en soğuk ayın günlük ortalaması.
- GHEtool 2.4.2 (BSD-3; PyPI metadata'sında lisans alanı boş, depo BSD-3): `MonthlyBuildingLoadAbsolute` + `SCOP(4)`, `GroundConstantTemperature(2,0 W/mK, 18 °C)`, Rb 0,12, ortalama akışkan 0–35 °C, 25 yıl, 6 m aralık, dikdörtgen; kuyu boyu 150 m'yi geçmeyen en küçük yerleşim aranır.
- Senaryolar: tam (ısı pompası tüm ısı) ve hibrit (ısı pompası tepe yükün %50'si; aylık enerjisi güç × 12 saat × gün ile sınırlı; kalan gaz kazandan). Duyarlılık: iletkenlik 1,5 / 2,0 / 2,5 W/mK.
- İlk yerel hesap (1.1.2027, gerçek veri): tam 64 kuyu × 146 m ≈ 9,4 km; hibrit 42 kuyu × 148 m ≈ 6,2 km ve ısının %92'si. Sınır, yalnız ısıtmada zeminin 25 yılda soğuması (akışkan 8 °C → 0 °C).
- Sınama: `python3 collector/lab_kuyu.py && node scripts/lab_kuyu_sayfa_test.js data/lab/kuyu_boyutlandirma.json` (çıktıyı commit etmeyin; bot üretir).
