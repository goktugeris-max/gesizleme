# Jeotermal ön fizibilite (GEOPHIRES-X) — 1.1.2027, kullanıcı isteği, taslak

- Hesap: `collector/lab_jeotermal.py`, iş akışı `lab-jeotermal.yml` ("Laboratuvar: Jeotermal Ön Fizibilite (GEOPHIRES-X)"; elle ve betik main'de değişince), çıktı `data/lab/jeotermal.json` (bot), sayfa `laboratuvar/jeotermal.js`. Çalışma ~10 sn.
- GEOPHIRES-X PyPI'da YOK: `pip install "geophires-x @ git+https://github.com/NatLabRockies/GEOPHIRES-X@v3.9.8"` (NREL, MIT; numpy 1.26, NREL-PySAM, CoolProp gibi bağımlılıkları var; ayrı ortamda kurun). Kurulum kullanıcı onayıyla (1.1.2027).
- Talep GERÇEK (2.1.2027): listedeki tesislerin ve belediyenin gazından ısı ihtiyacı, sahadaki payı, belediye talebine göre tek kuyu çifti.
- Saha VARSAYIMSAL: 2 üretim + 1 reenjeksiyon, 1 km, 125 °C rezervuar, 40 kg/s/kuyu, reenjeksiyon 60 °C, yılda %0,5 sıcaklık düşüşü, kullanım %40, 25 yıl, iskonto %6; rezervuar modeli 4 (doğrusal çekilme), uyarım maliyeti 0. Duyarlılık: rezervuar 100/125/150 °C, debi 25/40/55 kg/s, kullanım %30/40/55.
- Çıktı: ısı gücü, yıllık GWh, LCOH (USD/MMBTU → USD/MWh), yatırım kırılımı, işletme, gaz eşdeğeri (9,59×0,90 kWh/m³), CO₂ (1,994 kg/m³), belediyenin son tam yıl gazı ile kıyas (`data/dogalgaz.json`).
- İlk yerel hesap (1.1.2027): ~18 MW, ~63 GWh/yıl, LCOH ~33 USD/MWh, yatırım ~17 MUSD, ~7,3 milyon m³ gaz eşdeğeri (belediyenin 2025 gazının ~4,9 katı).
- Maliyetler ABD bağıntıları; şebeke maliyeti yok. Gerçek değerler İzmir Jeotermal A.Ş./MTA raporlarından alınmalı.
- Sınama: `python3 collector/lab_jeotermal.py && node scripts/lab_jeotermal_sayfa_test.js data/lab/jeotermal.json` (çıktıyı commit etmeyin).
