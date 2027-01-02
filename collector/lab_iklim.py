"""Laboratuvar: İzmir iklim göstergeleri (xclim) → data/lab/iklim_gostergeleri.json.

Ne yapar:
  1) İzmir merkez (Konak, hava_cek.py'deki derece-gün noktası) için Open-Meteo Historical API'den (ERA5, CC BY 4.0,
     anahtarsız) 1991'den bu yana günlük en yüksek, en düşük, ortalama sıcaklık ve yağışı çeker.
  2) Ouranos xclim (Apache-2.0) ile yıllık iklim göstergelerini hesaplar: ısıtma ve soğutma derece-günü, sıcak gün,
     tropik gece, don günü, toplam yağış, en uzun kurak dönem.
  3) Her gösterge için 1991–2020 iklim normali, son 10 yıl ortalaması ve on yıllık doğrusal eğilim verir.

  4) Bizim tesisler: ortak listedeki (data/lab_tesisler.json) binaların aylık doğalgazını aylık derece-güne bağlar
     (gaz = a × gün + b × derece-gün) ve iklim normali ile son 10 yıl arasındaki farkın yılda kaç m³ ettiğini yazar.

Enerjiyle bağı: ısıtma derece-günü doğalgaz ihtiyacını, soğutma derece-günü ve tropik gece klima yükünü belirler.
Isıtma eşiği 15 °C, panelin doğalgaz uyarılarındaki derece-gün ile aynıdır (hava_cek.py). Soğutma eşiği 22 °C (MGM).
Yalnız gözlem (ERA5 yeniden analiz) verisidir; gelecek projeksiyonu (CMIP6) sonraki adımdır.

Kullanım:
  python3 collector/lab_iklim.py
  python3 collector/lab_iklim.py --gunluk DOSYA.csv   (çevrimdışı deneme: tarih,tmax,tmin,tmean,yagis; Open-Meteo çağrılmaz)
"""
import argparse
import json
import os
import sys
import time
import warnings
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
import requests
import xarray as xr

warnings.filterwarnings("ignore")
import xclim  # noqa: E402
from xclim.indicators import atmos as xi  # noqa: E402
from xclim.core.units import convert_units_to  # noqa: E402

xclim.set_options(cf_compliance="log", data_validation="log")

ARSIV_URL = "https://archive-api.open-meteo.com/v1/archive"
TZ = "Europe/Istanbul"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab_ortak  # noqa: E402

OUT = os.path.join(lab_ortak.cikti_dizini(), "iklim_gostergeleri.json")
KONUM = (38.42, 27.14)        # Konak, il merkezi (hava_cek.py DG_KONUM ile aynı)
ILK_YIL = 1991
NORMAL = (1991, 2020)         # WMO iklim normali
GECIKME_GUN = 6

# Göstergeler: kimlik, ad, birim, açıklama, hesap (xclim), ondalık
GOSTERGELER = [
    ("isitma_dg", "Isıtma derece-günü", "°C·gün", "Günlük ortalama 15 °C'nin altında kalan derecelerin toplamı; doğalgaz ihtiyacıyla orantılı.",
     lambda d: xi.heating_degree_days(tas=d.tas, thresh="15 degC", freq="YS"), 0),
    ("sogutma_dg", "Soğutma derece-günü", "°C·gün", "Günlük ortalama 22 °C'nin üstündeki derecelerin toplamı; klima yüküyle orantılı.",
     lambda d: xi.cooling_degree_days(tas=d.tas, thresh="22 degC", freq="YS"), 0),
    ("sicak_gun", "Çok sıcak gün (en yüksek > 35 °C)", "gün", "En yüksek sıcaklığın 35 °C'nin üstüne çıktığı gün sayısı.",
     lambda d: xi.tx_days_above(tasmax=d.tasmax, thresh="35 degC", freq="YS"), 0),
    ("tropik_gece", "Tropik gece (en düşük > 20 °C)", "gün", "Gece en düşük sıcaklığın 20 °C'nin üstünde kaldığı gün; binalar gece soğuyamaz.",
     lambda d: xi.tropical_nights(tasmin=d.tasmin, thresh="20 degC", freq="YS"), 0),
    ("don_gunu", "Don günü (en düşük < 0 °C)", "gün", "En düşük sıcaklığın 0 °C'nin altına indiği gün sayısı.",
     lambda d: xi.frost_days(tasmin=d.tasmin, freq="YS"), 0),
    ("yagis", "Yıllık toplam yağış", "mm", "Yıl içindeki toplam yağış.",
     lambda d: xi.precip_accumulation(pr=d.pr, freq="YS"), 0),
    ("kurak_donem", "En uzun kurak dönem", "gün", "Günlük yağışın 1 mm'nin altında kaldığı en uzun kesintisiz dönem.",
     lambda d: xi.maximum_consecutive_dry_days(pr=d.pr, thresh="1 mm/day", freq="YS"), 0),
    ("ort_sicaklik", "Yıllık ortalama sıcaklık", "°C", "Günlük ortalama sıcaklıkların yıllık ortalaması.",
     lambda d: xi.tg_mean(tas=d.tas, freq="YS"), 1),
]


def gunluk_cek(lat, lon, bas, bit):
    for deneme in range(4):
        try:
            r = requests.get(ARSIV_URL, params={
            "latitude": lat, "longitude": lon, "start_date": bas.isoformat(), "end_date": bit.isoformat(),
            "daily": "temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum", "timezone": TZ,
        }, timeout=90)
        except (requests.Timeout, requests.ConnectionError) as e:   # servis ara sıra yanıt vermiyor
            if deneme == 3:
                raise
            print(f"  {type(e).__name__}; 20 sn beklenip yeniden denenecek", flush=True)
            time.sleep(20)
            continue
        if r.status_code == 200:
            d = r.json()["daily"]
            return pd.DataFrame({"tmax": d["temperature_2m_max"], "tmin": d["temperature_2m_min"],
                                 "tmean": d["temperature_2m_mean"], "yagis": d["precipitation_sum"]},
                                index=pd.to_datetime(d["time"]))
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


def veri_kumesi(df):
    """xclim'in beklediği CF birimli xarray veri kümesi."""
    t = xr.DataArray(df.index.values, dims="time", name="time")
    std = {"tasmax": "air_temperature", "tasmin": "air_temperature", "tas": "air_temperature", "pr": "precipitation_flux"}
    hucre = {"tasmax": "time: maximum within days", "tasmin": "time: minimum within days",
             "tas": "time: mean within days", "pr": "time: mean"}

    def da(seri, birim, ad):
        x = xr.DataArray(seri.astype(float).values, coords={"time": t}, dims="time", name=ad)
        x.attrs.update({"units": birim, "standard_name": std[ad], "cell_methods": hucre[ad]})
        return x
    return xr.Dataset({
        "tasmax": da(df["tmax"], "degC", "tasmax"),
        "tasmin": da(df["tmin"], "degC", "tasmin"),
        "tas": da(df["tmean"], "degC", "tas"),
        "pr": da(df["yagis"], "mm/day", "pr"),
    })


def yuvar(v, n):
    return None if v is None or not np.isfinite(v) else round(float(v), n)


def hesapla(df):
    # Yalnız tam yıllar (eksik gün en çok 5)
    say = df.groupby(df.index.year).size()
    eksik = df.isna().any(axis=1).groupby(df.index.year).sum()
    tam_yillar = [int(y) for y in say.index if say[y] >= 365 and eksik.get(y, 0) <= 5]
    df = df[df.index.year.isin(tam_yillar)].interpolate(limit=3)
    ds = veri_kumesi(df)
    sonuc = []
    for kimlik, ad, birim, aciklama, f, n in GOSTERGELER:
        seri = f(ds)
        if isinstance(seri, tuple):       # bazı göstergeler ek çıktı da verir; ilki değerdir
            seri = seri[0]
        if isinstance(seri, xr.Dataset):  # xclim 1.x göstergeleri tek değişkenli Dataset döndürür
            seri = seri[list(seri.data_vars)[0]]
        if birim == "°C":
            seri = convert_units_to(seri, "degC")
        degerler = [float(v) for v in seri.values]
        yillar = [int(pd.Timestamp(t).year) for t in seri.time.values]
        cift = [(y, v) for y, v in zip(yillar, degerler) if np.isfinite(v)]
        x = np.array([c[0] for c in cift], dtype=float)
        y = np.array([c[1] for c in cift], dtype=float)
        egim = float(np.polyfit(x, y, 1)[0]) * 10 if len(x) >= 10 else None
        nrm = [v for yy, v in cift if NORMAL[0] <= yy <= NORMAL[1]]
        son10 = [v for yy, v in cift if yy > cift[-1][0] - 10]
        nort = float(np.mean(nrm)) if len(nrm) >= 20 else None
        s10 = float(np.mean(son10)) if son10 else None
        sonuc.append({
            "id": kimlik, "ad": ad, "birim": birim, "aciklama": aciklama,
            "yillar": [{"yil": yy, "deger": yuvar(v, n)} for yy, v in cift],
            "normal": yuvar(nort, n),
            "son10": yuvar(s10, n),
            "son10_aralik": [son10 and cift[-len(son10)][0], cift[-1][0]],
            "fark": yuvar(s10 - nort, n) if nort is not None and s10 is not None else None,
            # yüzde yalnız anlamlı büyüklükte sayımlarda ve toplamlarda (sıcaklıkta yüzde anlamsız)
            "fark_yuzde": yuvar((s10 - nort) / nort * 100, 1)
            if nort is not None and s10 is not None and birim != "°C" and abs(nort) >= 5 else None,
            "egilim_on_yil": yuvar(egim, n + 1) if egim is not None else None,
        })
    return sonuc, tam_yillar


def tesis_etkisi(df, gostergeler):
    """Tesis başına: m³ / derece-gün ve iklim normalinden son 10 yıla derece-gün değişiminin yıllık gaz karşılığı."""
    dg = next(g for g in gostergeler if g["id"] == "isitma_dg")
    tam = df["tmean"].dropna()
    aylik = (15.0 - tam).clip(lower=0).resample("MS").agg(["sum", "count"])
    out = []
    for t in lab_ortak.tesisler():
        x, y = [], []
        for ay, m3 in lab_ortak.gaz_serisi(t).items():
            ts = pd.Timestamp(f"{ay}-01")
            if ts in aylik.index and aylik.loc[ts, "count"] == ts.days_in_month:
                x.append([ts.days_in_month, aylik.loc[ts, "sum"]])
                y.append(m3)
        if len(y) < 24:
            continue
        x, y = np.array(x, float), np.array(y, float)
        k, *_ = np.linalg.lstsq(x, y, rcond=None)
        r2 = 1 - ((y - x @ k) ** 2).sum() / ((y - y.mean()) ** 2).sum()
        out.append({"id": t["id"], "ad": t["kisa"], "ay_sayisi": len(y), "m3_derece_gun": yuvar(k[1], 1), "r2": yuvar(r2, 2),
                    "yillik_m3": round(float(y.mean() * 12)),
                    "iklim_farki_m3": None if dg["fark"] is None else round(float(k[1] * dg["fark"]))})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gunluk", help="çevrimdışı deneme: tarih,tmax,tmin,tmean,yagis CSV")
    ap.add_argument("--cikti", default=OUT)
    args = ap.parse_args()
    if args.gunluk:
        df = pd.read_csv(args.gunluk, parse_dates=["tarih"]).set_index("tarih")
        kaynak = "çevrimdışı deneme dosyası (gerçek hava değil)"
    else:
        bugun = datetime.now(timezone.utc).date()
        df = gunluk_cek(KONUM[0], KONUM[1], date(ILK_YIL, 1, 1), bugun - timedelta(days=GECIKME_GUN))
        kaynak = "Open-Meteo.com (ERA5 / ECMWF), CC BY 4.0"
    gostergeler, yillar = hesapla(df)
    if len(yillar) < 20:
        print(f"Yeterli tam yıl yok ({len(yillar)}); dosya yazılmadı.")
        sys.exit(1)
    for g in gostergeler:
        print(f"  {g['id']}: normal {g['normal']}, son 10 yıl {g['son10']}, eğilim {g['egilim_on_yil']}/10 yıl", flush=True)
    try:
        tesisler = tesis_etkisi(df, gostergeler)
        print("  tesisler:", [(t["id"], t["m3_derece_gun"], t["r2"], t["iklim_farki_m3"]) for t in tesisler], flush=True)
    except Exception as e:      # tesis bölümü düşse de göstergeler yazılsın
        tesisler = []
        print(f"  tesis etkisi hesaplanamadı: {type(e).__name__}: {e}", flush=True)
    cikti = {
        "guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "arac": {"ad": "xclim", "surum": xclim.__version__, "lisans": "Apache-2.0",
                 "kaynak": "Ouranos xclim (github.com/Ouranosinc/xclim)"},
        "hava": {"kaynak": kaynak, "konum": {"ad": "İzmir merkez (Konak)", "lat": KONUM[0], "lon": KONUM[1]},
                 "degisken": "günlük en yüksek, en düşük, ortalama sıcaklık ve yağış"},
        "yillar": {"ilk": yillar[0], "son": yillar[-1], "sayi": len(yillar)},
        "normal": {"bas": NORMAL[0], "bit": NORMAL[1]},
        "gostergeler": gostergeler,
        "tesisler": tesisler,
    }
    os.makedirs(os.path.dirname(args.cikti), exist_ok=True)
    with open(args.cikti, "w", encoding="utf-8") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Yazıldı: {os.path.relpath(args.cikti)} ({yillar[0]}–{yillar[-1]})")


if __name__ == "__main__":
    main()
