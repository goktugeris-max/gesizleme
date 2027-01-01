"""Laboratuvar iklim göstergeleri betiği için çevrimdışı deneme (Open-Meteo çağrılmaz).

1991–2026 için İzmir'e benzeyen SENTETİK günlük veri üretir (mevsim döngüsü + on yılda 0,5 °C ısınma + rastgele sapma),
collector/lab_iklim.py'yi geçici çıktıya çalıştırır ve sonuçları denetler.
Kullanım: python3 scripts/lab_iklim_test.py  [--sakla SONUC.json]
"""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import pandas as pd

KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
rng = np.random.default_rng(7)
gun = pd.date_range("1991-01-01", "2026-12-25", freq="D")
yil = gun.year + gun.dayofyear / 366
tmean = 17.8 - 9.5 * np.cos((gun.dayofyear - 20) / 365.25 * 2 * np.pi) + 0.05 * (yil - 1991) + \
    pd.Series(rng.normal(0, 2.2, len(gun))).rolling(3, min_periods=1).mean().values
df = pd.DataFrame({"tarih": gun.strftime("%Y-%m-%d"), "tmax": (tmean + 6).round(1), "tmin": (tmean - 6).round(1),
                   "tmean": tmean.round(1),
                   "yagis": np.where(rng.random(len(gun)) < 0.2 * (1 + np.cos((gun.dayofyear - 15) / 365.25 * 2 * np.pi)),
                                     rng.gamma(1.5, 6, len(gun)), 0).round(1)})
with tempfile.TemporaryDirectory() as d:
    yol, cikti = os.path.join(d, "g.csv"), os.path.join(d, "s.json")
    df.to_csv(yol, index=False)
    r = subprocess.run([sys.executable, os.path.join(KOK, "collector", "lab_iklim.py"), "--gunluk", yol, "--cikti", cikti],
                       capture_output=True, text=True)
    print(r.stdout)
    if r.returncode:
        print(r.stderr[-3000:])
        sys.exit("BAŞARISIZ: betik hata verdi")
    js = json.load(open(cikti, encoding="utf-8"))
    if len(sys.argv) > 2 and sys.argv[1] == "--sakla":
        json.dump(js, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)

h = []
G = {g["id"]: g for g in js["gostergeler"]}
if js["yillar"]["son"] != 2025:
    h.append(f"son tam yıl 2025 olmalı (2026 eksik): {js['yillar']['son']}")
if js["yillar"]["ilk"] != 1991:
    h.append("ilk yıl 1991 değil")
for k in ("isitma_dg", "sogutma_dg", "sicak_gun", "tropik_gece", "don_gunu", "yagis", "kurak_donem", "ort_sicaklik"):
    g = G.get(k)
    if not g or len(g["yillar"]) != 35 or g["normal"] is None:
        h.append(f"{k}: eksik")
if not (G["ort_sicaklik"]["egilim_on_yil"] and 0.3 < G["ort_sicaklik"]["egilim_on_yil"] < 0.7):
    h.append(f"sıcaklık eğilimi ~0,5 °C/10 yıl olmalı: {G['ort_sicaklik']['egilim_on_yil']}")
if not G["isitma_dg"]["egilim_on_yil"] < 0 < G["sogutma_dg"]["egilim_on_yil"]:
    h.append("ısınmada ısıtma DG azalmalı, soğutma DG artmalı")
if not 14 < G["ort_sicaklik"]["normal"] < 22:
    h.append(f"ortalama sıcaklık °C olmalı: {G['ort_sicaklik']['normal']}")
if G["don_gunu"]["fark_yuzde"] is not None:
    h.append("normali çok küçük göstergede yüzde verilmemeli")
if not 500 < G["isitma_dg"]["normal"] < 1500:
    h.append(f"ısıtma DG normali beklenmedik: {G['isitma_dg']['normal']}")
for g in js["gostergeler"]:
    print(g["id"], g["normal"], g["son10"], g["fark_yuzde"], g["egilim_on_yil"])
if h:
    sys.exit("BAŞARISIZ: " + "; ".join(h))
print("TAMAM")
