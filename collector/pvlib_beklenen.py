"""GES beklenen üretim (pvlib): her santral için hava verisinden fiziksel model ile beklenen üretim → data/pvlib.json.

İki iş yapar, ikisi de artımlıdır (aynı çalıştırmada):
  1) Aylık: tamamlanmış aylar için beklenen üretim (kWh) ve eğik yüzey ışınımı (POA, kWh/m²). Işınım Open-Meteo
     Historical API'den (ERA5, ~6 gün gecikmeli). Daha önce hesaplanan aylar tekrar çekilmez; santralin eğim/yön/kWp
     değeri değişirse o santralin ayları yeniden hesaplanır.
  2) Günlük: data/durum.json'daki canlı okumada santralin o günkü üretimi (bugun_kwh) varsa, aynı günün okuma saatine
     kadarki beklenen üretimi hesaplar. Işınım Open-Meteo Forecast API'nin geçmiş günlerinden (past_days, model analizi,
     gecikmesiz). Son 400 gün saklanır. Uyarı kararı (eşik) panelde verilir; PVLIB_ESIK yalnız varsayılanı yazar.

Model (pvlib, BSD-3): güneş konumu saat ortasında (Open-Meteo ışınımı önceki saatin ortalamasıdır), Perez eğik yüzey
dönüşümü (albedo 0,2), ASHRAE açı kaybı (doğrudan bileşen), SAPM hücre sıcaklığı (açık raf), PVWatts DC (γ = −0,37 %/°C),
sistem kaybı pvwatts_losses (kullanılabilirlik ve yaşlanma HARİÇ, ≈ %11,4: kirlenme 2, gölge 3, uyumsuzluk 2, kablo 2,
bağlantı 0,5, LID 1,5, etiket 1), PVWatts invertör (%96, DC/AC 1,1). Yaşa bağlı kayıp panelde uygulanır.
Varsayılan yüzey 30° eğim, güney (hava_cek.py ile aynı); data/santral_konumlari.json'da santrale "egim", "yon"
(0 = güney, −90 = doğu, 90 = batı), "kwp" ve "kwac" yazılabilir. kwp yoksa performans.json'daki kw kullanılır.
İki güç (2.1.2027): "kwp" = panel (DC) gücü, kWp; "kwac" = AC güç, kWe (invertör/bağlantı sınırı). kwac verilirse
invertör çıkışı bu değerde kırpılır (PVWatts pdc0 = kwac / %96); verilmezse eski davranış sürer (pdc0 = kWp / 1,1).

Kaynak: Open-Meteo.com (CC BY 4.0, ücretsiz kullanım yalnız ticari olmayan amaçla). Anahtar gerekmez.
Günlüğe yalnız santral kimliği ve sayılar yazılır (depo ve Actions günlükleri herkese açık).
Kullanım: python3 collector/pvlib_beklenen.py  [--yalniz-aylik | --yalniz-gunluk]
"""
import json
import os
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone

import pandas as pd
import pvlib
import requests

ARSIV_URL = "https://archive-api.open-meteo.com/v1/archive"
TAHMIN_URL = "https://api.open-meteo.com/v1/forecast"
DEGISKEN = "shortwave_radiation,direct_normal_irradiance,diffuse_radiation,temperature_2m,wind_speed_10m"
TZ = "Europe/Istanbul"
KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
OUT = os.path.join(KOK, "pvlib.json")
GECIKME_GUN = 6                       # ERA5 gecikmesi
ILK_YIL = int(os.environ.get("PVLIB_ILK_YIL", "2022"))   # API yükünü sınırlamak için aylık geçmiş bu yıldan başlar
GUNLUK_SAKLA = 400
GUNLUK_EN_ERKEN_SAAT = 15             # okuması bu saatten önce olan gün kaydedilmez (gün yarım kalmış olur)
# Aylık çekim süre bütçesi (dk): iş akışındaki 45 dk adım sınırına takılmadan düzgün durur, kalan aylar sonraki gece.
# 2.1.2027 gecesi arşiv API'si isteklerin yaklaşık üçte birinde 120 sn yanıt vermedi ve adım 45 dk'da kesildi.
SURE_BUTCE_DK = float(os.environ.get("PVLIB_SURE_DK", "38"))
TEKRAR_BEKLE_SN = 60                  # zaman aşımına uğrayan istekler çalıştırma sonunda bu kadar beklenip bir kez daha denenir

VARSAYILAN_EGIM, VARSAYILAN_YON = 30, 0
ALBEDO = 0.2
GAMMA_PDC = -0.0037
DC_AC = 1.1
ETA_INV = 0.96
KAYIP_YUZDE = round(float(pvlib.pvsystem.pvwatts_losses(availability=0, age=0)), 2)
SICAKLIK = pvlib.temperature.TEMPERATURE_MODEL_PARAMETERS["sapm"]["open_rack_glass_polymer"]
MODEL_SURUM = 1                       # model değişirse artırın: tüm aylar yeniden hesaplanır

# Koordinatı yayımlanmayan santral ilçe merkezinden hesaplanır (hava_cek.py ile aynı)
ILCE_MERKEZ = {"Çiğli": (38.50, 27.07)}


class GunlukSinir(Exception):
    pass


def yukle(yol, varsayilan):
    try:
        with open(yol, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return varsayilan


def tr_norm(s):
    """dashboard / index.html norm() ile aynı: küçük harf (Türkçe), 'ges' sözcüğü ve harf/rakam dışı atılır."""
    s = str(s or "").replace("I", "ı").replace("İ", "i").lower()
    s = re.sub(r"\bges\b", "", s)
    return re.sub(r"[^a-zçğıöşü0-9]", "", s)


# ---------------- Model ----------------

def invertor_pdc0(kwp, kwac=None):
    """PVWatts invertör DC giriş sınırı (W). kwac (AC, kWe) verilirse AC çıkış en çok kwac olur; yoksa kWp / DC_AC."""
    return kwac * 1000 / ETA_INV if kwac else kwp * 1000 / DC_AC


def model_saatlik(hava, lat, lon, yukseklik, egim, yon, kwp, kwac=None):
    """hava: DataFrame (index = saat sonu, tz'li; sütunlar ghi, dni, dhi, temp, wind). kwp: DC (kWp), kwac: AC (kWe, isteğe bağlı).
    Dönüş: DataFrame e (kWh), poa (kWh/m²)."""
    orta = hava.index - pd.Timedelta(minutes=30)
    konum = pvlib.location.Location(lat, lon, tz=TZ, altitude=yukseklik or 0)
    gk = konum.get_solarposition(orta)
    az = (180 + yon) % 360
    dni_extra = pvlib.irradiance.get_extra_radiation(orta)
    am = pvlib.atmosphere.get_relative_airmass(gk["apparent_zenith"].values)
    ghi, dni, dhi = (hava[k].fillna(0).clip(lower=0).values for k in ("ghi", "dni", "dhi"))
    poa = pvlib.irradiance.get_total_irradiance(egim, az, gk["apparent_zenith"].values, gk["azimuth"].values, dni, ghi, dhi,
                                                dni_extra=dni_extra.values, airmass=am, albedo=ALBEDO, model="perez")
    aoi = pvlib.irradiance.aoi(egim, az, gk["apparent_zenith"].values, gk["azimuth"].values)
    iam = pvlib.iam.ashrae(aoi)
    poa_dir = pd.Series(poa["poa_direct"], index=hava.index).fillna(0).clip(lower=0)
    poa_dif = pd.Series(poa["poa_diffuse"], index=hava.index).fillna(0).clip(lower=0)
    poa_top = poa_dir + poa_dif
    etkin = poa_dir * pd.Series(iam, index=hava.index).fillna(0) + poa_dif
    tcell = pvlib.temperature.sapm_cell(poa_top, hava["temp"].fillna(15), hava["wind"].fillna(1), **SICAKLIK)
    pdc = pvlib.pvsystem.pvwatts_dc(etkin, tcell, pdc0=kwp * 1000, gamma_pdc=GAMMA_PDC) * (1 - KAYIP_YUZDE / 100)
    pac = pvlib.inverter.pvwatts(pdc.clip(lower=0), pdc0=invertor_pdc0(kwp, kwac), eta_inv_nom=ETA_INV).clip(lower=0)
    return pd.DataFrame({"e": pac.fillna(0) / 1000, "poa": poa_top / 1000}, index=hava.index)


def aylara_topla(m):
    """Saatlik model → {(yıl, ay): (kWh, poa kWh/m²)}. Saat sonu 00:00 olan değer önceki güne/aya aittir."""
    g = m.copy()
    g.index = g.index - pd.Timedelta(minutes=30)
    t = g.groupby([g.index.year, g.index.month]).sum()
    return {(int(y), int(a)): (round(float(r.e), 1), round(float(r.poa), 2)) for (y, a), r in t.iterrows()}


def gun_kadar(m, zaman):
    """Saatlik modelden 'zaman' gününün başından 'zaman' anına kadar beklenen kWh (son saat orantılı)."""
    gun_bas = zaman.normalize()
    toplam = 0.0
    for t_son, e in m["e"].items():
        t_bas = t_son - pd.Timedelta(hours=1)
        if t_son <= gun_bas or t_bas >= zaman:
            continue
        if t_son <= zaman:
            toplam += e
        else:
            toplam += e * (zaman - t_bas) / pd.Timedelta(hours=1)
    return round(toplam, 1)


# ---------------- Open-Meteo ----------------

def json_to_df(js):
    h = js["hourly"]
    idx = pd.DatetimeIndex(pd.to_datetime(h["time"])).tz_localize(TZ, ambiguous="NaT", nonexistent="shift_forward") + pd.Timedelta(hours=1)
    df = pd.DataFrame({"ghi": h["shortwave_radiation"], "dni": h["direct_normal_irradiance"], "dhi": h["diffuse_radiation"],
                       "temp": h["temperature_2m"], "wind": h["wind_speed_10m"]}, index=idx, dtype="float64")
    return df[df.index.notna()]


def istek(url, params):
    for _ in range(4):
        r = requests.get(url, params=params, timeout=120)
        if r.status_code == 200:
            return r.json()
        try:
            neden = r.json().get("reason", "")
        except ValueError:
            neden = r.text[:120]
        if r.status_code == 429:
            if "Daily" in neden or "Hourly" in neden:
                raise GunlukSinir(neden)
            print(f"  429 ({neden}); 65 sn beklenip yeniden denenecek", flush=True)
            time.sleep(65)
            continue
        raise RuntimeError(f"HTTP {r.status_code}: {neden}")
    raise RuntimeError("429: yeniden deneme hakkı bitti")


def arsiv_cek(lat, lon, bas, son):
    return istek(ARSIV_URL, {"latitude": lat, "longitude": lon, "start_date": bas.isoformat(), "end_date": son.isoformat(),
                             "hourly": DEGISKEN, "timezone": TZ, "wind_speed_unit": "ms"})


def tahmin_cek(lat, lon):
    return istek(TAHMIN_URL, {"latitude": lat, "longitude": lon, "hourly": DEGISKEN, "past_days": 2, "forecast_days": 1,
                              "timezone": TZ, "wind_speed_unit": "ms"})


# ---------------- Santral listesi ----------------

def santraller(perf, konum):
    """Modellenebilir santraller: (id, lat, lon, egim, yon, kwp (DC), kwac (AC ya da None), başlangıç yılı, canlı eşleşme)."""
    out = []
    for s in perf.get("santraller", []):
        k = konum.get(s["id"])
        if not k:
            continue
        if "lat" not in k:
            if k.get("ilce") not in ILCE_MERKEZ:
                continue
            k = {**k, "lat": ILCE_MERKEZ[k["ilce"]][0], "lon": ILCE_MERKEZ[k["ilce"]][1]}
        kwp = k.get("kwp") or s.get("kw")
        if not kwp:
            continue
        akt = (s.get("aktivasyon") or "")[:4]
        yil0 = int(akt) if akt.isdigit() else min((int(y) for y in s.get("aylik", {})), default=ILK_YIL)
        kwac = k.get("kwac")
        out.append({"id": s["id"], "lat": k["lat"], "lon": k["lon"], "egim": k.get("egim", VARSAYILAN_EGIM),
                    "yon": k.get("yon", VARSAYILAN_YON), "kwp": float(kwp), "kwac": float(kwac) if kwac else None,
                    "yil0": max(yil0, ILK_YIL), "canli": s.get("canli")})
    return out


def parametre(s):
    p = {"egim": s["egim"], "yon": s["yon"], "kwp": s["kwp"], "surum": MODEL_SURUM}
    if s.get("kwac"):                                 # yalnız girilmişse: diğer santraller yeniden hesaplanmasın
        p["kwac"] = s["kwac"]
    return p


def son_tam_ay(bugun):
    ref = bugun - timedelta(days=GECIKME_GUN)
    ay_sonu = (ref.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    onceki = ref.replace(day=1) - timedelta(days=1)
    return (ref.year, ref.month) if ref >= ay_sonu else (onceki.year, onceki.month)


def eksik_aylar(kayit, yil0, son_tam):
    liste, y, a = [], yil0, 1
    while (y, a) <= son_tam:
        if kayit.get(str(y), {}).get("e", [None] * 12)[a - 1] is None:
            liste.append((y, a))
        a += 1
        if a > 12:
            y, a = y + 1, 1
    return liste


# ---------------- İşler ----------------

def aylik_guncelle(veri, liste, bugun, cek=arsiv_cek, bekle=True, ara_kayit=None, butce_sn=None, saat=time.monotonic):
    son_tam = son_tam_ay(bugun)
    butce_sn = SURE_BUTCE_DK * 60 if butce_sn is None else butce_sn
    t0 = saat()
    aylik, prm = veri.setdefault("aylik", {}), veri.setdefault("parametre", {})
    gorevler = []
    for s in liste:
        if prm.get(s["id"]) != parametre(s):         # eğim/yön/kWp ya da model değişti: yeniden hesapla
            aylik[s["id"]] = {}
            prm[s["id"]] = parametre(s)
        kayit = aylik.setdefault(s["id"], {})
        eksik = eksik_aylar(kayit, s["yil0"], son_tam)
        for yil in sorted({y for y, _ in eksik}, reverse=True):
            gorevler.append((yil, s, kayit, [a for y, a in eksik if y == yil]))
    gorevler.sort(key=lambda g: -g[0])              # önce en yeni yıllar
    yeni, basarisiz = 0, []
    for tur in (1, 2):                                # 2. tur: 1. turda hata veren istekler bir kez daha
        if tur == 2:
            if not basarisiz:
                break
            if saat() - t0 + TEKRAR_BEKLE_SN > butce_sn:
                print(f"UYARI: süre bütçesi doldu, {len(basarisiz)} istek sonraki çalıştırmada", flush=True)
                return yeni, True
            print(f"{len(basarisiz)} istek hata verdi; {TEKRAR_BEKLE_SN} sn sonra bir kez daha denenecek", flush=True)
            if bekle:
                time.sleep(TEKRAR_BEKLE_SN)
            gorevler, basarisiz = basarisiz, []
        for g in gorevler:
            if saat() - t0 > butce_sn:
                print("UYARI: süre bütçesi doldu, kalan aylar sonraki çalıştırmada", flush=True)
                return yeni, True
            n, durdu = _aylik_gorev(veri, g, son_tam, cek, bekle, ara_kayit)
            if durdu:
                return yeni + n, True
            if n is None:
                basarisiz.append(g)
            else:
                yeni += n
    return yeni, False


def _aylik_gorev(veri, gorev, son_tam, cek, bekle, ara_kayit):
    """Tek santral-yıl isteği. Dönüş: (yeni ay sayısı ya da hata ise None, API sınırı mı)."""
    yil, s, kayit, aylar = gorev
    yeni = 0
    bas = date(yil, min(aylar), 1)
    son = date(yil, 12, 31) if yil < son_tam[0] else (date(yil, son_tam[1], 28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    print(f"{s['id']} {yil}: {bas} → {son}", flush=True)
    try:
        js = cek(s["lat"], s["lon"], bas, son)
    except GunlukSinir as e:
        print("UYARI: API sınırına ulaşıldı, kalan aylar sonraki çalıştırmada:", e, flush=True)
        return 0, True
    except Exception as e:  # tek santralin hatası diğerlerini durdurmasın
        print(f"  hata: {e}", flush=True)
        return None, False
    m = model_saatlik(json_to_df(js), s["lat"], s["lon"], js.get("elevation"), s["egim"], s["yon"], s["kwp"], s.get("kwac"))
    for (y, a), (e, poa) in aylara_topla(m).items():
        if y == yil and a in aylar:
            d = kayit.setdefault(str(y), {"e": [None] * 12, "poa": [None] * 12})
            d["e"][a - 1], d["poa"][a - 1] = e, poa
            yeni += 1
    if ara_kayit:
        ara_kayit(veri)                           # iş yarıda kalsa bile o ana kadarki aylar korunur
    if bekle:
        time.sleep(max(1.5, (son - bas).days / 14 / 9))
    return yeni, False


def canli_okuma(durum, s):
    """durum.json'dan santralin bugünkü üretimi: (zaman tz'li, kWh) ya da None."""
    c = s.get("canli")
    if not c:
        return None
    kaynak = (durum.get("kaynaklar") or {}).get(c.get("portal"), {})
    if not kaynak.get("ok"):
        return None
    for x in durum.get("santraller", []):
        if x.get("kaynak") == c.get("portal") and tr_norm(x.get("ad")) == tr_norm(c.get("ad")):
            if x.get("bugun_kwh") is None or not x.get("zaman"):
                return None
            z = pd.Timestamp(datetime.fromisoformat(x["zaman"].replace("Z", "+00:00"))).tz_convert(TZ)
            return z, float(x["bugun_kwh"])
    return None


def gunluk_guncelle(veri, liste, durum, cek=tahmin_cek, bugun=None):
    gunluk = veri.setdefault("gunluk", {})
    yeni = 0
    for s in liste:
        ok = canli_okuma(durum, s)
        if not ok:
            continue
        zaman, gercek = ok
        if zaman.hour < GUNLUK_EN_ERKEN_SAAT:
            print(f"{s['id']}: okuma saati {zaman:%H:%M}, gün yarım; kaydedilmedi", flush=True)
            continue
        if bugun and (bugun - zaman.date()).days > 1:
            continue                                  # canlı veri eski (portal çalışmıyor)
        try:
            js = cek(s["lat"], s["lon"])
        except GunlukSinir as e:
            print("UYARI: API sınırı:", e, flush=True)
            break
        except Exception as e:
            print(f"  {s['id']} hata: {e}", flush=True)
            continue
        m = model_saatlik(json_to_df(js), s["lat"], s["lon"], js.get("elevation"), s["egim"], s["yon"], s["kwp"], s.get("kwac"))
        beklenen = gun_kadar(m, zaman)
        gun = zaman.date().isoformat()
        kayitlar = [k for k in gunluk.get(s["id"], []) if k["t"] != gun]
        kayitlar.append({"t": gun, "saat": f"{zaman:%H:%M}", "b": beklenen, "g": round(gercek, 1)})
        kayitlar.sort(key=lambda k: k["t"])
        gunluk[s["id"]] = kayitlar[-GUNLUK_SAKLA:]
        oran = gercek / beklenen if beklenen > 0 else None
        print(f"{s['id']} {gun} {zaman:%H:%M}: gerçek {gercek:.0f} kWh, beklenen {beklenen:.0f} kWh"
              + (f", oran %{oran * 100:.0f}" if oran is not None else ""), flush=True)
        yeni += 1
    return yeni


def kaydet(veri, yol=OUT):
    veri["kaynak"] = "Open-Meteo.com (aylık: ERA5 arşivi; günlük: tahmin modelinin geçmiş günleri), CC BY 4.0"
    veri["model"] = {
        "kutuphane": f"pvlib {pvlib.__version__}", "surum": MODEL_SURUM, "donusum": "Perez", "albedo": ALBEDO,
        "sicaklik": "SAPM açık raf (open_rack_glass_polymer)", "gamma_yuzde_c": GAMMA_PDC * 100, "kayip_yuzde": KAYIP_YUZDE,
        "invertor_verim": ETA_INV, "dc_ac": DC_AC, "ac_guc": "santralde kwac varsa AC sınırı o (kWe), yoksa kWp / dc_ac", "varsayilan_egim": VARSAYILAN_EGIM, "varsayilan_yon": "güney (0)",
        "yaslanma": "dahil değil (panelde uygulanır)",
    }
    veri["esik_varsayilan"] = float(os.environ.get("PVLIB_ESIK", "0.70"))
    veri["guncelleme"] = datetime.now(timezone.utc).astimezone().date().isoformat()
    with open(yol, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, separators=(",", ":"))


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    perf = yukle(os.path.join(KOK, "performans.json"), {"santraller": []})
    konum = yukle(os.path.join(KOK, "santral_konumlari.json"), {})
    durum = yukle(os.path.join(KOK, "durum.json"), {})
    veri = yukle(OUT, {})
    liste = santraller(perf, konum)
    bugun = date.today()
    print(f"{len(liste)} santral modellenecek (pvlib {pvlib.__version__}, kayıp %{KAYIP_YUZDE})", flush=True)
    if "--yalniz-aylik" not in argv:
        n = gunluk_guncelle(veri, liste, durum, bugun=bugun)
        print(f"Günlük: {n} santral kaydedildi", flush=True)
        kaydet(veri)
    if "--yalniz-gunluk" not in argv:
        n, durdu = aylik_guncelle(veri, liste, bugun, ara_kayit=kaydet)
        print(f"Aylık: {n} yeni ay" + (" (sınıra takıldı, sürecek)" if durdu else ""), flush=True)
    kaydet(veri)
    return 0


if __name__ == "__main__":
    sys.exit(main())
