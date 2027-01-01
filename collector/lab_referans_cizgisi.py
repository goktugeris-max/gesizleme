"""Laboratuvar: opendsm ile havaya göre düzeltilmiş enerji referans çizgisi ve tasarruf doğrulama → data/lab/referans_cizgisi.json.

Ne yapar (her analiz için):
  1) Tesisin aylık tüketimini panelin mevcut veri dosyasından okur (pilot: data/dogalgaz.json, ŞİFRESİZ ve herkese açık,
     kullanıcı kararı 8.12.2026; bu yüzden sonuç da şifresiz yazılır. Şifreli bir kaynak eklenirse sonucu da şifreli yazın,
     düz veri depoya ve günlüğe girmez).
  2) Tesisin konumu için Open-Meteo Historical API'den (ERA5, CC BY 4.0, anahtarsız) saatlik 2 m sıcaklığı çeker.
  3) opendsm (LF Energy, Apache-2.0) BillingModel ile baz dönemde (12 ay) tüketim ~ sıcaklık modelini kurar.
     Bu, CalTRACK'in aylık fatura yöntemidir: ısıtma/soğutma denge sıcaklığı ve eğimi veriden seçilir.
  4) Modeli baz dönemden sonraki aylara uygular: "hava bu ayki gibi olsaydı baz dönemdeki işletme ne tüketirdi".
     Tasarruf = model tahmini − gerçekleşen (pozitif = tasarruf). ISO 50015 / IPMVP C seçeneği mantığıdır.
  5) Baz dönem uyumunu ASHRAE Guideline 14 aylık eşikleriyle (CV(RMSE) ≤ %15, |NMBE| ≤ %5) değerlendirir.

Resmî EnB/EnRÇ'nin yerine geçmez; teorik çalışma ve karşılaştırma içindir (Laboratuvar bölümü).
Günlüğe yalnız analiz kimliği ve sayılar yazılır (Actions günlükleri herkese açık).

Kullanım:
  python3 collector/lab_referans_cizgisi.py
  python3 collector/lab_referans_cizgisi.py --sicaklik DOSYA.csv   (çevrimdışı deneme: saat,sicaklik_c; Open-Meteo çağrılmaz)
"""
import argparse
import json
import math
import os
import sys
import time
import warnings
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
import requests

warnings.filterwarnings("ignore")
import logging  # noqa: E402

logging.getLogger("eemeter").setLevel(logging.ERROR)

import opendsm  # noqa: E402
import opendsm.eemeter as em  # noqa: E402

ARSIV_URL = "https://archive-api.open-meteo.com/v1/archive"
TZ = "Europe/Istanbul"
KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
OUT = os.path.join(KOK, "lab", "referans_cizgisi.json")
GECIKME_GUN = 6          # ERA5 verisi birkaç gün gecikmeli gelir
CVRMSE_ESIK, NMBE_ESIK = 15.0, 5.0   # ASHRAE Guideline 14, aylık veri

# Analiz listesi. Yeni tesis = yeni satır. "abone": data/dogalgaz.json'daki anonim abone kimliği (SHA-256 ilk 8 hane).
# Konum: isoharita.js KONUM listesindeki kamuya açık nokta. "bazlar": 12 aylık baz dönemler (ilk ve son ay dahil).
ANALIZLER = [
    {
        "id": "aassm-dogalgaz",
        "ad": "Ahmed Adnan Saygun Sanat Merkezi",
        "kisa": "AASSM",
        "enerji": "Doğalgaz",
        "birim": "m³",
        "kaynak": "dogalgaz",
        "abone": "8072ac95",
        "konum": (38.39694, 27.07833),
        # Birden çok baz yılı denenir (ISO EnRÇ baz dönemi 2022–2023); sayfa hepsini gösterir, uyumu en iyi olan önerilir
        "bazlar": [("2022-01", "2022-12"), ("2023-01", "2023-12")],
        "iso_tesis": "aassm",
        "neden": "ISO 50001 kapsamındaki tek binalı tesis; doğalgaz yalnız ısıtmada, yazın sıfır. Veri herkese açık "
                 "(data/dogalgaz.json) ve 2022'den beri kesintisiz; ISO'daki EnRÇ (derece-gün regresyonu) ile kıyaslanabilir.",
    },
]


def yuvar(v, n=0):
    try:
        return None if v is None or not np.isfinite(v) else round(float(v), n)
    except TypeError:
        return None


def f_to_c(f):
    return (f - 32.0) / 1.8


def c_to_f(c):
    return c * 1.8 + 32.0


def ay_listesi(bas, bit):
    y, a = map(int, bas.split("-"))
    yb, ab = map(int, bit.split("-"))
    out = []
    while (y, a) <= (yb, ab):
        out.append(f"{y:04d}-{a:02d}")
        a += 1
        if a > 12:
            y, a = y + 1, 1
    return out


def sonraki_ay(ay):
    y, a = map(int, ay.split("-"))
    return f"{y + (a == 12):04d}-{1 if a == 12 else a + 1:02d}"


def aylik_dogalgaz(abone):
    with open(os.path.join(KOK, "dogalgaz.json"), encoding="utf-8") as f:
        d = json.load(f)
    seri = {}
    for yil, aboneler in d["m3"].items():
        for i, v in enumerate(aboneler.get(abone) or []):
            if v is not None:
                seri[f"{int(yil):04d}-{i + 1:02d}"] = float(v)
    son = d.get("son_donem") or {}
    if son:
        sinir = f"{son['yil']:04d}-{son['ay']:02d}"
        seri = {k: v for k, v in seri.items() if k <= sinir}
    return dict(sorted(seri.items())), d.get("olusturma")


def sicaklik_cek(lat, lon, bas, bit):
    """Saatlik 2 m sıcaklık (°C), yerel saat. 429'da bekleyip yeniden dener."""
    for _ in range(4):
        r = requests.get(ARSIV_URL, params={
            "latitude": lat, "longitude": lon, "start_date": bas.isoformat(), "end_date": bit.isoformat(),
            "hourly": "temperature_2m", "timezone": TZ,
        }, timeout=180)
        if r.status_code == 200:
            js = r.json()["hourly"]
            s = pd.Series(js["temperature_2m"], index=pd.to_datetime(js["time"]), dtype="float64")
            return s
        try:
            neden = r.json().get("reason", "")
        except ValueError:
            neden = r.text[:120]
        if r.status_code == 429:
            print(f"  429 ({neden}); 65 sn beklenip yeniden denenecek", flush=True)
            time.sleep(65)
            continue
        raise RuntimeError(f"Open-Meteo HTTP {r.status_code}: {neden}")
    raise RuntimeError("Open-Meteo 429: yeniden deneme hakkı bitti")


def sicaklik_dosyadan(yol):
    df = pd.read_csv(yol)
    return pd.Series(df["sicaklik_c"].astype(float).values, index=pd.to_datetime(df["saat"]))


def yerel(s):
    """Saf yerel saat dizinini Europe/Istanbul'a bağlar (Türkiye 2016'dan beri yaz saati uygulamıyor)."""
    return s.tz_localize(TZ, ambiguous="NaT", nonexistent="shift_forward")


def sayac_serisi(seri, aylar):
    """Aylık tüketimi opendsm fatura biçimine çevirir: dizin = okuma dönemi başı, son satır = kapanış (NaN)."""
    idx = [pd.Timestamp(f"{a}-01") for a in aylar] + [pd.Timestamp(f"{sonraki_ay(aylar[-1])}-01")]
    val = [seri[a] for a in aylar] + [np.nan]
    return yerel(pd.Series(val, index=pd.DatetimeIndex(idx), dtype="float64"))


def uyari_adlari(veri):
    adlar = []
    for w in list(getattr(veri, "disqualification", []) or []) + list(getattr(veri, "warnings", []) or []):
        ad = getattr(w, "qualified_name", str(w))
        if ad not in adlar:
            adlar.append(ad)
    return adlar


def aylik_topla(tahmin):
    """opendsm günlük çıktısını takvim ayına toplar."""
    df = tahmin.copy()
    df.index = df.index.tz_convert(TZ)
    g = pd.DataFrame({
        "gercek": df["observed"].resample("MS").sum(min_count=1),
        "tahmin": df["predicted"].resample("MS").sum(min_count=1),
        "sicaklik": df["temperature"].resample("MS").mean(),
        "gun": df["predicted"].resample("MS").count(),
    })
    if "predicted_unc" in df.columns:
        # günlük belirsizlikler birbirinden bağımsız varsayılır (karelerin toplamının kökü)
        g["belirsizlik"] = np.sqrt((df["predicted_unc"] ** 2).resample("MS").sum(min_count=1))
    return g


def uyum(gercek, tahmin, p=1):
    """Baz dönem uyumu (ASHRAE Guideline 14): CV(RMSE), NMBE, R². p = model parametre sayısı (serbestlik derecesi
    düzeltmesi; 12 aylık bazda 3 parametre kullanılır)."""
    o = np.asarray(gercek, dtype=float)
    t = np.asarray(tahmin, dtype=float)
    n = len(o)
    ort = o.mean()
    if n <= p or ort == 0:
        return None
    cvrmse = math.sqrt(((o - t) ** 2).sum() / (n - p)) / ort * 100
    nmbe = (o - t).sum() / ((n - p) * ort) * 100
    ss_tot = ((o - ort) ** 2).sum()
    r2 = 1 - ((o - t) ** 2).sum() / ss_tot if ss_tot > 0 else None
    return {"cvrmse": round(float(cvrmse), 1), "nmbe": round(float(nmbe), 1), "r2": None if r2 is None else round(float(r2), 3),
            "ay_sayisi": n, "parametre": p,
            "uygun": bool(abs(nmbe) <= NMBE_ESIK and cvrmse <= CVRMSE_ESIK)}


# opendsm alt model adları: mevsim (su yaz, sh geçiş, wi kış) ve gün türü (fw tüm hafta, wd hafta içi, we hafta sonu)
MEVSIM = {"su": "yaz", "sh": "geçiş", "wi": "kış"}
GUN = {"fw": "tüm günler", "wd": "hafta içi", "we": "hafta sonu"}


def _alt_model_adi(ad):
    try:
        gun, mevsimler = ad.split("-", 1)
        return f"{GUN.get(gun, gun)}, " + " + ".join(MEVSIM.get(m, m) for m in mevsimler.split("_"))
    except ValueError:
        return ad


def model_ozeti(model):
    """opendsm katsayılarını okunur hale getirir. Sıcaklıklar °C; eğim birim/(°C·gün); sabit birim/gün.
    opendsm ısıtma eğimini sıcaklığa göre (negatif) verir; burada derece-gün başına pozitif tüketim olarak yazılır."""
    d = model.to_dict()
    alt = []
    for ad, sm in (d.get("submodels") or {}).items():
        k = sm.get("coefficients") or {}

        def f(v):
            return None if v is None else float(v)
        hbp, hb, cbp, cb = f(k.get("hdd_bp")), f(k.get("hdd_beta")), f(k.get("cdd_bp")), f(k.get("cdd_beta"))
        alt.append({
            "ad": ad, "aciklama": _alt_model_adi(ad), "tip": k.get("model_type"),
            "sabit_gunluk": yuvar(f(k.get("intercept")), 2),
            "isitma_denge_c": yuvar(f_to_c(hbp), 1) if hbp is not None else None,
            "isitma_egim": yuvar(abs(hb) * 1.8, 2) if hb is not None else None,
            "sogutma_denge_c": yuvar(f_to_c(cbp), 1) if cbp is not None else None,
            "sogutma_egim": yuvar(abs(cb) * 1.8, 2) if cb is not None else None,
            "yumusatma": k.get("hdd_k") is not None or k.get("cdd_k") is not None,
        })
    m = ((d.get("info") or {}).get("metrics") or {})
    return {
        "alt_modeller": alt,
        "parametre_sayisi": m.get("num_model_params"),
        "gunluk_r2": yuvar(m.get("r_squared"), 3),
        "gunluk_cvrmse": yuvar(m.get("cvrmse") * 100, 1) if m.get("cvrmse") is not None else None,
    }


def tepki_egrisi(model):
    """Modelin sıcaklığa tepkisi: -5…35 °C sabit sıcaklıkta (gün boyu) günlük tahmin (birim/gün). Grafik için.
    Sıcaklık günden güne 1 °C artar; hafta içi/sonu ve mevsim ayrımı olan modellerde değer günün türüne göre az oynayabilir."""
    sic_c = np.arange(-5, 36, 1.0)
    saat = pd.date_range("2030-01-01", periods=len(sic_c) * 24 + 24, freq="h", tz=TZ)
    temp_f = pd.Series(np.repeat(c_to_f(np.append(sic_c, sic_c[-1])), 24), index=saat)
    try:
        rd = em.BillingReportingData.from_series(None, temp_f, is_electricity_data=False, tzinfo=saat.tz)
        p = model.predict(rd)
        p.index = p.index.tz_convert(TZ)
        gunluk = p["predicted"].values[:len(sic_c)]
        return [{"c": float(c), "gunluk": round(float(v), 1)} for c, v in zip(sic_c, gunluk) if np.isfinite(v)]
    except Exception as e:  # tepki eğrisi süs; hesap bozulmasın
        print(f"  tepki eğrisi hesaplanamadı: {type(e).__name__}", flush=True)
        return []


def baz_hesapla(seri, baz_aylar, rap_aylar, temp_f):
    """Bir baz dönem için model, aylık tahmin, uyum ve yıllık tasarruf."""
    baz = em.BillingBaselineData.from_series(sayac_serisi(seri, baz_aylar), temp_f, is_electricity_data=False)
    baz_uyarilari = uyari_adlari(baz)
    if baz.disqualification:
        raise ValueError("baz dönem opendsm yeterlilik ölçütlerini geçemedi: " + ", ".join(baz_uyarilari))
    model = em.BillingModel().fit(baz)

    satirlar = [(ay.strftime("%Y-%m"), "baz", r) for ay, r in aylik_topla(model.predict(baz)).iterrows()]
    rap_uyarilari = []
    if rap_aylar:
        rap = em.BillingReportingData.from_series(sayac_serisi(seri, rap_aylar), temp_f, is_electricity_data=False)
        rap_uyarilari = uyari_adlari(rap)
        satirlar += [(ay.strftime("%Y-%m"), "raporlama", r) for ay, r in aylik_topla(model.predict(rap)).iterrows()]
    gecerli = set(baz_aylar) | set(rap_aylar)

    aylar = []
    for k, donem, r in satirlar:
        if k not in gecerli or (donem == "baz") != (k in baz_aylar):
            continue
        aylar.append({
            "ay": k, "donem": donem,
            "gercek": yuvar(seri.get(k)),          # kaynak dosyadaki ay değeri (opendsm'in gün dağıtımı değil)
            "tahmin": yuvar(r["tahmin"]),
            "belirsizlik": yuvar(r["belirsizlik"]) if "belirsizlik" in r else None,
            "sicaklik_c": yuvar(f_to_c(r["sicaklik"]), 1),
        })

    ozet = model_ozeti(model)
    baz_satir = [x for x in aylar if x["donem"] == "baz"]
    u = uyum([x["gercek"] for x in baz_satir], [x["tahmin"] for x in baz_satir], p=ozet["parametre_sayisi"] or 1)

    yillar = {}
    for x in aylar:
        if x["donem"] != "raporlama" or x["tahmin"] is None:
            continue
        y = yillar.setdefault(int(x["ay"][:4]), {"gercek": 0.0, "tahmin": 0.0, "ay_sayisi": 0, "unc2": 0.0})
        y["gercek"] += x["gercek"]
        y["tahmin"] += x["tahmin"]
        y["ay_sayisi"] += 1
        y["unc2"] += (x["belirsizlik"] or 0) ** 2
    yil_listesi = []
    for yil in sorted(yillar):
        y = yillar[yil]
        g, t = round(y["gercek"]), round(y["tahmin"])
        yil_listesi.append({
            "yil": yil, "ay_sayisi": y["ay_sayisi"], "gercek": g, "tahmin": t, "tasarruf": t - g,
            "yuzde": round((t - g) / t * 100, 1) if t else None,
            "belirsizlik": round(math.sqrt(y["unc2"])) if y["unc2"] else None,
        })

    return {
        "baz": {"bas": baz_aylar[0], "bit": baz_aylar[-1], "toplam": round(sum(seri[m] for m in baz_aylar))},
        "raporlama": {"bas": rap_aylar[0], "bit": rap_aylar[-1]} if rap_aylar else None,
        "uyum": u,
        "model": ozet,
        "tepki": tepki_egrisi(model),
        "uyarilar": sorted(set(baz_uyarilari + rap_uyarilari)),
        "aylar": aylar,
        "yillar": yil_listesi,
    }


def analiz_et(a, sicaklik_kaynagi, bugun):
    if a["kaynak"] != "dogalgaz":
        raise ValueError(f"bilinmeyen kaynak: {a['kaynak']}")
    seri, kaynak_tarih = aylik_dogalgaz(a["abone"])
    if not seri:
        raise ValueError("tüketim verisi yok")
    ilk_ay, son_ay = min(seri), max(seri)

    # Hava: ilk aydan son tüketim ayının ertesi gününe (opendsm son dönemi kapatmak için bir gün fazlasını ister),
    # ERA5 gecikmesini aşmadan
    bas = date.fromisoformat(f"{ilk_ay}-01")
    bit = min(date.fromisoformat(f"{sonraki_ay(son_ay)}-01"), bugun - timedelta(days=GECIKME_GUN))
    sic_c = sicaklik_kaynagi(a["konum"][0], a["konum"][1], bas, bit)
    sic_c = sic_c[(sic_c.index >= pd.Timestamp(bas)) & (sic_c.index < pd.Timestamp(bit) + pd.Timedelta(days=1))]
    temp_f = yerel(c_to_f(sic_c)).dropna()
    temp_f = temp_f[~temp_f.index.duplicated()]
    hava_son = temp_f.index.max().tz_localize(None).date()   # son saatin günü
    # Havası tam gelmemiş ay hesaplanmaz (ayın son günü tam ve ertesi gün başlamış olmalı)
    tam = [m for m in seri if date.fromisoformat(f"{sonraki_ay(m)}-01") <= hava_son]

    sonuclar, hatalar = [], []
    for bas_ay, bit_ay in a["bazlar"]:
        baz_aylar = ay_listesi(bas_ay, bit_ay)
        eksik = [m for m in baz_aylar if m not in seri]
        if eksik:
            hatalar.append(f"{bas_ay[:4]} baz: eksik ay {', '.join(eksik)}")
            continue
        rap_aylar = [m for m in tam if m > baz_aylar[-1]]
        try:
            sonuclar.append(baz_hesapla(seri, baz_aylar, rap_aylar, temp_f))
        except Exception as e:
            hatalar.append(f"{bas_ay[:4]} baz: {type(e).__name__}: {e}")
    if not sonuclar:
        raise ValueError("; ".join(hatalar) or "sonuç yok")

    def puan(x):
        u = x["uyum"] or {}
        return (not u.get("uygun", False), u.get("cvrmse", 1e9))
    onerilen = min(sonuclar, key=puan)

    return {
        "id": a["id"], "ad": a["ad"], "kisa": a["kisa"], "enerji": a["enerji"], "birim": a["birim"],
        "iso_tesis": a.get("iso_tesis"), "neden": a["neden"],
        "kaynak": {"dosya": f"data/{a['kaynak']}.json", "abone": a["abone"], "olusturma": kaynak_tarih,
                   "ilk_ay": ilk_ay, "son_ay": son_ay},
        "konum": {"lat": a["konum"][0], "lon": a["konum"][1]},
        "hava_son_gun": hava_son.isoformat(),
        "onerilen_baz": onerilen["baz"]["bas"][:4],
        "hesaplanamayan": hatalar,
        "sonuclar": sonuclar,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sicaklik", help="çevrimdışı deneme: saat,sicaklik_c CSV (Open-Meteo çağrılmaz)")
    ap.add_argument("--cikti", default=OUT)
    args = ap.parse_args()

    if args.sicaklik:
        tum = sicaklik_dosyadan(args.sicaklik)
        kaynak = lambda lat, lon, bas, bit: tum  # noqa: E731
        hava_kaynak = "çevrimdışı deneme dosyası (gerçek hava değil)"
        bugun = (tum.index.max() + pd.Timedelta(days=GECIKME_GUN + 1)).date()
    else:
        kaynak = sicaklik_cek
        hava_kaynak = "Open-Meteo.com (ERA5 / ECMWF), CC BY 4.0"
        bugun = datetime.now(timezone.utc).date()

    try:
        with open(args.cikti, encoding="utf-8") as f:
            eski = json.load(f)
    except (FileNotFoundError, ValueError):
        eski = {}
    eski_analiz = {x["id"]: x for x in eski.get("analizler", [])}

    analizler, hata_var = [], False
    for a in ANALIZLER:
        print(f"[{a['id']}] hesaplanıyor", flush=True)
        try:
            s = analiz_et(a, kaynak, bugun)
            for r in s["sonuclar"]:
                u = r["uyum"] or {}
                print(f"  baz {r['baz']['bas']}..{r['baz']['bit']}: CV(RMSE) %{u.get('cvrmse')}, NMBE %{u.get('nmbe')}, "
                      f"raporlama ayı {sum(1 for x in r['aylar'] if x['donem'] == 'raporlama')}", flush=True)
            for h in s["hesaplanamayan"]:
                print(f"  hesaplanamadı: {h}", flush=True)
            analizler.append(s)
        except Exception as e:
            hata_var = True
            print(f"  HATA: {type(e).__name__}: {e}", flush=True)
            if a["id"] in eski_analiz:
                k = dict(eski_analiz[a["id"]])
                k["hata"] = f"Son çalıştırma hesaplayamadı ({type(e).__name__}); önceki sonuç gösteriliyor."
                analizler.append(k)

    if not analizler:
        print("Hiçbir analiz hesaplanamadı; dosya yazılmadı.")
        sys.exit(1)

    cikti = {
        "guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "arac": {"ad": "opendsm", "surum": getattr(opendsm, "__version__", None) or _surum(),
                 "lisans": "Apache-2.0", "kaynak": "LF Energy OpenDSM (github.com/opendsm/opendsm)",
                 "model": "BillingModel (CalTRACK aylık fatura yöntemi)"},
        "hava": {"kaynak": hava_kaynak, "degisken": "saatlik 2 m sıcaklık, tesis konumu"},
        "esik": {"cvrmse": CVRMSE_ESIK, "nmbe": NMBE_ESIK, "kaynak": "ASHRAE Guideline 14, aylık veri"},
        "analizler": analizler,
    }
    os.makedirs(os.path.dirname(args.cikti), exist_ok=True)
    with open(args.cikti, "w", encoding="utf-8") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Yazıldı: {os.path.relpath(args.cikti)}")
    if hata_var:
        sys.exit(1)


def _surum():
    try:
        from importlib.metadata import version
        return version("opendsm")
    except Exception:
        return None


if __name__ == "__main__":
    main()
