"""Laboratuvar referans çizgisi betiği için çevrimdışı deneme (Open-Meteo çağrılmaz).

İzmir'e benzeyen SENTETİK saatlik sıcaklık üretir (aylık normaller + gün içi salınım + rastgele sapma),
collector/lab_referans_cizgisi.py'yi geçici bir çıktıya çalıştırır ve çıktının yapısını, baz dönem uyumunu ve
tasarruf toplamlarını denetler. Gerçek hava çekimi yalnız GitHub Actions'ta sınanır.
Kullanım: python3 scripts/lab_referans_test.py  [--sakla SONUC.json]  (ardından: node scripts/lab_sayfa_test.js SONUC.json)
"""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import pandas as pd

KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
NORMAL = [8.8, 9.5, 11.7, 15.9, 20.9, 25.7, 28.0, 27.6, 23.6, 18.8, 14.0, 10.3]   # İzmir aylık ortalama (yaklaşık)

rng = np.random.default_rng(42)
saat = pd.date_range("2022-01-01", "2026-12-20 23:00", freq="h")
gunluk_sapma = pd.Series(rng.normal(0, 2.5, len(saat) // 24 + 2)).rolling(3, min_periods=1).mean().values
sic = np.array([NORMAL[t.month - 1] for t in saat]) \
    + 4.0 * np.sin((saat.hour.values - 9) / 24 * 2 * np.pi) \
    + gunluk_sapma[(np.arange(len(saat)) // 24)]

with tempfile.TemporaryDirectory() as d:
    yol = os.path.join(d, "sicaklik.csv")
    pd.DataFrame({"saat": saat.strftime("%Y-%m-%dT%H:%M"), "sicaklik_c": sic.round(1)}).to_csv(yol, index=False)
    cikti = os.path.join(d, "sonuc.json")
    r = subprocess.run([sys.executable, os.path.join(KOK, "collector", "lab_referans_cizgisi.py"),
                        "--sicaklik", yol, "--cikti", cikti], capture_output=True, text=True)
    print(r.stdout)
    if r.returncode != 0:
        print(r.stderr[-3000:])
        sys.exit("BAŞARISIZ: betik hata verdi")
    js = json.load(open(cikti, encoding="utf-8"))
    if len(sys.argv) > 2 and sys.argv[1] == "--sakla":      # sayfa denemesi için sentetik sonucu sakla
        with open(sys.argv[2], "w", encoding="utf-8") as f:
            json.dump(js, f, ensure_ascii=False)

a = js["analizler"][0]
hatalar = []
sys.path.insert(0, os.path.join(KOK, "collector"))
import lab_ortak  # noqa: E402

beklenen = [f"{t['id']}-dogalgaz" for t in lab_ortak.tesisler() if lab_ortak.tam_yillar(lab_ortak.gaz_serisi(t))]
if [x["id"] for x in js["analizler"]] != beklenen:
    hatalar.append(f"tesis listesiyle sonuç uyuşmuyor: {[x['id'] for x in js['analizler']]} / {beklenen}")
for x in js["analizler"]:
    print(x["id"], [(r["baz"]["bas"][:4], r["uyum"]["cvrmse"], r["uyum"]["r2"]) for r in x["sonuclar"]], x["hesaplanamayan"])
if a.get("onerilen_baz") not in [r["baz"]["bas"][:4] for r in a["sonuclar"]]:
    hatalar.append("önerilen baz sonuçlarda yok")
if len(a["sonuclar"]) != 2:
    hatalar.append(f"2 baz yılı yerine {len(a['sonuclar'])} sonuç ({a.get('hesaplanamayan')})")
for r in a["sonuclar"]:
    ad = r["baz"]["bas"][:4]
    baz = [x for x in r["aylar"] if x["donem"] == "baz"]
    rap = [x for x in r["aylar"] if x["donem"] == "raporlama"]
    if len(baz) != 12:
        hatalar.append(f"{ad}: baz dönemde 12 ay yerine {len(baz)}")
    if not rap or rap[-1]["ay"] != a["kaynak"]["son_ay"]:
        hatalar.append(f"{ad}: raporlama son ayı kaynağın son ayı değil")
    if any(x["tahmin"] is None or x["gercek"] is None for x in r["aylar"]):
        hatalar.append(f"{ad}: boş tahmin ya da gerçek değer")
    if abs(sum(x["gercek"] for x in baz) - sum(x["tahmin"] for x in baz)) / sum(x["gercek"] for x in baz) > 0.05:
        hatalar.append(f"{ad}: baz dönem toplamı modelle %5'ten fazla ayrışıyor")
    for y in r["yillar"]:
        ay = [x for x in rap if x["ay"].startswith(str(y["yil"]))]
        if round(sum(x["gercek"] for x in ay)) != y["gercek"] or y["tasarruf"] != y["tahmin"] - y["gercek"]:
            hatalar.append(f"{ad}: {y['yil']} yıl toplamı tutmuyor")
    if any(x["tahmin"] > 500 for x in r["aylar"] if x["ay"][5:] in ("07", "08")):
        hatalar.append(f"{ad}: yaz aylarında ısıtma gazı tahmini beklenmedik yüksek")
    if not r["tepki"] or r["tepki"][0]["gunluk"] < r["tepki"][-1]["gunluk"]:
        hatalar.append(f"{ad}: tepki eğrisi yok ya da soğukta düşük")
    if not r["model"]["alt_modeller"]:
        hatalar.append(f"{ad}: model katsayısı okunamadı")
    print(ad, "uyum:", r["uyum"])
    print(ad, "model:", r["model"])
    print(ad, "yıllar:", r["yillar"])
    print(ad, "tepki:", r["tepki"][::8])
if hatalar:
    sys.exit("BAŞARISIZ: " + "; ".join(hatalar))
print("TAMAM")
