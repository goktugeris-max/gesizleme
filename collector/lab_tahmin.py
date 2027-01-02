"""Laboratuvar: PTF ve tüketim tahmini (Nixtla statsforecast, Apache-2.0) → data/lab/tahmin.json.

Ne yapar:
  Panelin zaten topladığı, ŞİFRESİZ verilerden istatistiksel tahmin üretir:
    ptf_saatlik   — son günlerin saatlik PTF'si (data/ptf.json "saatlik") → 48 saat ileri
    ptf_gunluk    — günlük ortalama PTF (data/ptf.json "gunluk", son 2 yıl) → 14 gün ileri
    dogalgaz      — belediyenin aylık toplam doğalgaz tüketimi (data/dogalgaz.json) → 12 ay ileri
    ges           — belediye santrallerinin kurulu güç başına aylık üretimi (data/performans.json) → 12 ay ileri
    su            — belediyenin aylık su tüketimi (data/kaynak_raporu.json) → 6 ay ileri (yalnız 2024'ten beri var)
    kent_elektrik — İzmir ilinin aylık elektrik tüketimi (data/izmir_epias.json) → 12 ay ileri
  Her seri için birkaç yöntem (AutoETS, AutoARIMA, AutoTheta, MSTL, mevsimsel naif) geçmiş dönemlerde denenir
  (kayan pencere geri testi); ortalama mutlak hatası (MAE) en düşük yöntemin tahmini ve %80 aralığı yazılır. Göreli hata =
  MAE ÷ gerçek değerlerin ortalaması (PTF'de sıfır saatler olduğu için yüzde hata/MAPE kullanılmaz). Tahmin ve aralık
  0'ın altına inmez; PTF'de geçmişteki en yüksek değerin de üstüne çıkmaz (tavan fiyat).
  Elektrik tüketimi şifreli olduğu için kullanılmaz (düz veri depoya/günlüğe girmez).

Tahminler istatistikseldir: hava, tatil, kur, piyasa kararı gibi dış etkenleri bilmez. Karar için değil, fikir içindir.
Kullanım: python3 collector/lab_tahmin.py
"""
import json
import os
import sys
import warnings
from datetime import datetime, timezone

warnings.filterwarnings("ignore")

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from statsforecast import StatsForecast  # noqa: E402
from statsforecast.models import MSTL, AutoARIMA, AutoETS, AutoTheta, SeasonalNaive  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab_ortak  # noqa: E402

KOK = lab_ortak.KOK
OUT = os.path.join(lab_ortak.cikti_dizini(), "tahmin.json")
SEVIYE = 80
MODEL_AD = {"AutoETS": "Üstel düzeltme (ETS)", "AutoARIMA": "ARIMA", "AutoTheta": "Theta", "MSTL": "Mevsimsel ayrıştırma (MSTL)",
            "SeasonalNaive": "Mevsimsel naif (geçen dönemin aynısı)"}


def oku(ad):
    with open(os.path.join(KOK, ad), encoding="utf-8") as f:
        return json.load(f)


def seri_ptf_saatlik(ptf):
    satir = []
    for gun, d in sorted(ptf.get("saatlik", {}).items()):
        for h, v in enumerate(d):
            if v is not None:
                satir.append((pd.Timestamp(gun) + pd.Timedelta(hours=h), float(v)))
    return pd.DataFrame(satir, columns=["ds", "y"])


def seri_ptf_gunluk(ptf, gun=730):
    s = pd.Series({pd.Timestamp(k): float(v) for k, v in ptf.get("gunluk", {}).items() if v is not None}).sort_index()
    s = s.asfreq("D").interpolate(limit=3).dropna()
    return s.iloc[-gun:].rename_axis("ds").reset_index(name="y")


def seri_dogalgaz(dg):
    son = dg["son_donem"]
    satir = []
    for yil in sorted(dg["m3"], key=int):
        for ay in range(12):
            if (int(yil), ay + 1) > (son["yil"], son["ay"]):
                break
            t = sum((v[ay] or 0) for v in dg["m3"][yil].values() if len(v) > ay)
            satir.append((pd.Timestamp(int(yil), ay + 1, 1), float(t)))
    return pd.DataFrame(satir, columns=["ds", "y"])


def aylik_df(satir):
    return pd.DataFrame(satir, columns=["ds", "y"])


def seri_ges(p):
    """Devredeki santrallerin toplam üretimi ÷ toplam gücü (kWh/kWp). Santral sayısı yıllar içinde arttığı için
    toplam üretim değil kurulu güç başına üretim tahmin edilir. Santral, ilk üretim ayından SONRAKİ aydan sayılır."""
    son = (p["son_donem"]["yil"], p["son_donem"]["ay"])
    uretim, guc = {}, {}
    for s in p["santraller"]:
        aylar = sorted(((int(y), m + 1), v) for y, a in (s.get("aylik") or {}).items() for m, v in enumerate(a))
        basladi = False
        for k, v in aylar:
            if k > son or not s.get("kw"):
                break
            if basladi:
                uretim[k] = uretim.get(k, 0) + (v or 0)
                guc[k] = guc.get(k, 0) + s["kw"]
            basladi = basladi or bool(v)
    return aylik_df([(pd.Timestamp(y, m, 1), uretim[(y, m)] / guc[(y, m)]) for y, m in sorted(uretim) if y >= 2021])


def seri_su(k):
    su = k["su"]
    return aylik_df([(pd.Timestamp(int(y), m + 1, 1), float(v)) for y in sorted(su["aylik"]) for m, v in enumerate(su["aylik"][y]) if v is not None])


def seri_kent(z):
    return aylik_df([(pd.Timestamp(int(y), m + 1, 1), float(v) / 1000) for y in sorted(z["mwh"])
                     for m, v in enumerate(z["mwh"][y]["toplam"]) if v is not None])


SERILER = [
    {"id": "ptf_saatlik", "ad": "Saatlik PTF", "birim": "TL/MWh", "siklik": "h", "sezon": 24, "ufuk": 48, "pencere": 3,
     "gecmis": 72, "tavan": True, "kaynak": "EPİAŞ Gün Öncesi Piyasası (panelin PTF verisi)", "yap": lambda: seri_ptf_saatlik(oku("ptf.json"))},
    {"id": "ptf_gunluk", "ad": "Günlük ortalama PTF", "birim": "TL/MWh", "siklik": "D", "sezon": 7, "ufuk": 14, "pencere": 4,
     "gecmis": 90, "tavan": True, "kaynak": "EPİAŞ Gün Öncesi Piyasası (panelin PTF verisi), son 2 yıl", "yap": lambda: seri_ptf_gunluk(oku("ptf.json"))},
    {"id": "dogalgaz", "ad": "Belediyenin aylık doğalgaz tüketimi", "birim": "m³", "siklik": "MS", "sezon": 12, "ufuk": 12, "pencere": 2,
     "gecmis": 60, "kaynak": "Kurumun doğalgaz tüketim çizelgesi (panelin Doğalgaz sekmesi), tüm aboneler", "yap": lambda: seri_dogalgaz(oku("dogalgaz.json"))},
    {"id": "ges", "ad": "GES üretimi (kurulu güç başına)", "birim": "kWh/kWp", "siklik": "MS", "sezon": 12, "ufuk": 12, "pencere": 2,
     "gecmis": 60, "kaynak": "Belediye santrallerinin aylık üretimi (panelin Güneş Enerjisi sekmesi)", "yap": lambda: seri_ges(oku("performans.json"))},
    {"id": "su", "ad": "Belediyenin aylık su tüketimi", "birim": "m³", "siklik": "MS", "sezon": 12, "ufuk": 6, "pencere": 1,
     "gecmis": 36, "kaynak": "Kurumun su tüketim raporu (panelin Su ve akaryakıt sekmesi); yalnız 2024'ten beri, hata payı büyük",
     "yap": lambda: seri_su(oku("kaynak_raporu.json"))},
    {"id": "kent_elektrik", "ad": "İzmir ili elektrik tüketimi", "birim": "GWh", "siklik": "MS", "sezon": 12, "ufuk": 12, "pencere": 3,
     "gecmis": 60, "kaynak": "EPİAŞ Şeffaflık Platformu (panelin İzmir kent elektriği)", "yap": lambda: seri_kent(oku("izmir_epias.json"))},
]


def modeller(sezon, n):
    m = [AutoETS(season_length=sezon), AutoARIMA(season_length=sezon), AutoTheta(season_length=sezon), SeasonalNaive(season_length=sezon)]
    if n >= 3 * sezon:
        m.append(MSTL(season_length=sezon))
    return m


def mae(g, t):
    g, t = np.asarray(g, float), np.asarray(t, float)
    m = np.isfinite(g) & np.isfinite(t)
    return float(np.mean(np.abs(g[m] - t[m]))) if m.any() else None


def calistir(s):
    df = s["yap"]()
    if len(df) < 2 * s["sezon"] + s["ufuk"]:
        raise ValueError(f"veri kısa ({len(df)} nokta)")
    df = df.assign(unique_id=s["id"])[["unique_id", "ds", "y"]]
    sf = StatsForecast(models=modeller(s["sezon"], len(df)), freq=s["siklik"], n_jobs=1)
    cv = sf.cross_validation(df=df, h=s["ufuk"], n_windows=s["pencere"], step_size=s["ufuk"])
    adlar = [c for c in cv.columns if c not in ("unique_id", "ds", "cutoff", "y") and "-lo-" not in c and "-hi-" not in c]
    hata = {a: mae(cv["y"], cv[a]) for a in adlar}
    hata = {a: v for a, v in hata.items() if v is not None and np.isfinite(v)}
    en_iyi = min(hata, key=hata.get)
    olcek = float(np.mean(np.abs(cv["y"]))) or 1.0
    alt_sinir, ust_sinir = 0.0, (float(df["y"].max()) if s.get("tavan") else float("inf"))
    kirp = lambda x: round(min(max(float(x), alt_sinir), ust_sinir), 1)  # noqa: E731
    sf = StatsForecast(models=modeller(s["sezon"], len(df)), freq=s["siklik"], n_jobs=1)
    tah = sf.forecast(df=df, h=s["ufuk"], level=[SEVIYE])
    gecmis = df.iloc[-s["gecmis"]:]
    bicim = "%Y-%m-%dT%H:00" if s["siklik"] == "h" else "%Y-%m-%d"
    return {
        "id": s["id"], "ad": s["ad"], "birim": s["birim"], "siklik": s["siklik"], "ufuk": s["ufuk"], "kaynak": s["kaynak"],
        "nokta": len(df), "ilk": df["ds"].iloc[0].strftime(bicim), "son": df["ds"].iloc[-1].strftime(bicim),
        "en_iyi": en_iyi, "en_iyi_ad": MODEL_AD.get(en_iyi, en_iyi),
        "hata": [{"model": a, "ad": MODEL_AD.get(a, a), "mae": round(v, 1), "goreli": round(v / olcek * 100, 1)}
                 for a, v in sorted(hata.items(), key=lambda x: x[1])],
        "geri_test": f"{s['pencere']} pencere × {s['ufuk']} adım",
        "gecmis": [{"t": t.strftime(bicim), "v": round(float(v), 1)} for t, v in zip(gecmis["ds"], gecmis["y"])],
        "tahmin": [{"t": t.strftime(bicim), "v": kirp(r[en_iyi]),
                    "alt": kirp(r[f"{en_iyi}-lo-{SEVIYE}"]), "ust": kirp(r[f"{en_iyi}-hi-{SEVIYE}"])}
                   for t, (_, r) in zip(tah["ds"], tah.iterrows())],
    }


def main():
    import statsforecast
    cikti = {"guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "seviye": SEVIYE,
             "arac": {"kaynak": "Nixtla statsforecast", "surum": statsforecast.__version__, "lisans": "Apache-2.0"},
             "seriler": [], "hatalar": []}
    for s in SERILER:
        try:
            r = calistir(s)
            cikti["seriler"].append(r)
            print(f"{s['id']}: {r['nokta']} nokta, en iyi {r['en_iyi']} (hata %{r['hata'][0]['goreli']}), "
                  f"ilk tahmin {r['tahmin'][0]['t']} {r['tahmin'][0]['v']}", flush=True)
        except Exception as e:  # bir seri düşerse diğerleri yine yazılır
            cikti["hatalar"].append(f"{s['ad']}: {type(e).__name__}: {e}")
            print(f"HATA {s['id']}: {type(e).__name__}: {e}", flush=True)
    if not cikti["seriler"]:
        raise SystemExit("Hiçbir seri hesaplanamadı")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=0)


if __name__ == "__main__":
    main()
