# İzmir iklim göstergeleri (xclim) — 1.1.2027, kullanıcı isteği, taslak

- Hesap: `collector/lab_iklim.py`, iş akışı `lab-iklim.yml` ("Laboratuvar: İklim Göstergeleri (xclim)"; elle ve her yıl 10 Ocak), çıktı `data/lab/iklim_gostergeleri.json` (bot), sayfa `laboratuvar/iklim-gostergeleri.js`.
- Veri: Open-Meteo Historical (ERA5), İzmir merkez (Konak 38,42 / 27,14, `hava_cek.py` derece-gün noktası), 1991'den bu yana günlük en yüksek/en düşük/ortalama sıcaklık ve yağış; yalnız tam yıllar (eksik gün ≤ 5).
- xclim 1.0.2 (Ouranos, Apache-2.0); 1.x'te `xclim.indices` yok, `xclim.indicators.atmos` kullanılır ve tek değişkenli Dataset döner.
- Göstergeler: ısıtma DG (15 °C, panelle aynı), soğutma DG (22 °C, MGM), >35 °C gün, tropik gece (>20 °C), don günü, toplam yağış, en uzun kurak dönem (<1 mm), yıllık ortalama sıcaklık. Her biri için 1991–2020 normali, son 10 yıl ortalaması, fark, on yıllık doğrusal eğilim. Yüzde yalnız normali ≥ 5 olan sayım/toplamlarda.
- Sınama (çevrimdışı, sentetik veri): `python3 scripts/lab_iklim_test.py --sakla /tmp/iklim.json && node scripts/lab_iklim_sayfa_test.js /tmp/iklim.json`.
- Sıradaki: CMIP6 projeksiyonu (Open-Meteo Climate API) ile 2050 derece-gün tahmini.
