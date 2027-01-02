"""Laboratuvar: GES + batarya boyutlandırma (NREL REopt.jl) → data/lab/mikro_sebeke.json.

İki adımda çalışır (arada Julia'da REopt.jl çözer; iş akışı lab-mikro-sebeke.yml):
  1) hazirla: saatlik tüketim profili, saatlik GES üretim katsayısı (pvlib + Open-Meteo 2023) ve üç REopt senaryosunu
     yazar (varsayılan klasör /tmp/mikro_sebeke).
  2) sonuc:   REopt sonuçlarını (sonuc_<senaryo>.json) okuyup sayfanın dosyasını yazar.

Senaryolar:
  planlanan     — listedeki GES ve batarya gücü sabit. Ekonomisi ve saatlik işletmesi.
  optimum       — REopt en düşük 25 yıllık maliyeti verecek GES (üst sınır planlanan güç) ve batarya boyunu seçer.
  dayaniklilik  — optimum + 15 Ocak 18:00'den 8 saatlik şebeke kesintisinde kritik yükün beslenmesi
                  şartı; bu şartın batarya boyuna ve maliyete etkisi.

Tesisler ortak listeden (data/lab_tesisler.json) gelir: GES gücü ve yıllık elektriği olan her tesis hesaplanır.
GERÇEK olan: yıllık elektrik tüketimi (enerji etüdü raporu, data/etut.json), planlanan GES ve batarya gücü, GES'in yıllık verimi
(belediye santrallerinin gerçekleşen kWh/kWp ortancası; pvlib yalnız saatlik şekli verir).
VARSAYIM olan: tüketimin saatlik ŞEKLİ (ABD DOE referans bina profilleri, listedeki "profil" karışımı; "Duz" = gün boyu sabit),
birim fiyatlar ve maliyetler (USD). Gerçek saatlik tüketim (OSOS) şifrelidir; kullanılırsa sonuç da şifreli yazılmalıdır.

Kullanım:
  python3 collector/lab_mikro_sebeke.py hazirla --reopt-veri <REopt paket klasörü>/data [--isinim-sentetik]
  python3 collector/lab_mikro_sebeke.py sonuc
"""
import argparse
import json
import math
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab_ortak  # noqa: E402

OUT = os.path.join(lab_ortak.cikti_dizini(), "mikro_sebeke.json")
ARA = os.environ.get("MIKRO_SEBEKE_ARA", "/tmp/mikro_sebeke")

EGIM, YON = 30, 0                            # pvlib aracıyla aynı varsayılan (30°, güney)

YUK = {
    "sehir": "LosAngeles",                   # DOE referans profili iklim bölgesi (Akdeniz iklimine en yakın)
    "kritik_oran": 0.30,                     # kesintide beslenmesi gereken pay (acil yükler), varsayım
    "profil_yili": 2017,                     # DOE profilleri 2017 takvimine göre (Pazar başlar)
}


def tesis_listesi():
    liste = []
    for t in lab_ortak.tesisler():
        kwh, kaynak = lab_ortak.elektrik_yillik(t)
        g = t.get("ges")
        if not g or not kwh:
            continue
        liste.append({"id": t["id"], "ad": t["ad"], "kisa": t["kisa"], "lat": t["konum"][0], "lon": t["konum"][1],
                      "ges_kwp": float(g["kwp"]), "batarya_kwh": float(g.get("batarya_kwh") or 0), "batarya_kw": float(g.get("batarya_kw") or 0),
                      "egim": EGIM, "yon": YON, "yillik_kwh": kwh, "yuk_kaynak": kaynak,
                      "karisim": [(a, float(p)) for a, p in t["elektrik"].get("profil") or [["MediumOffice", 1.0]]]})
    return liste


FIYAT = {
    "alis_usd_kwh": 0.10,                    # şebekeden alış (tek zamanlı, vergiler dahil; jeotermal aracıyla aynı)
    "satis_usd_kwh": 0.06,                   # saatlik mahsup sonrası fazla üretimin satışı (PTF düzeyi, varsayım)
    "ges_usd_kwp": 600.0,                    # çatı GES kurulum
    "ges_bakim_usd_kwp_yil": 10.0,
    "batarya_usd_kwh": 300.0,                # LiFePO4 modül + BMS
    "batarya_usd_kw": 200.0,                 # çift yönlü invertör / PCS
    "batarya_yenileme_usd_kwh": 150.0, "batarya_yenileme_usd_kw": 100.0, "batarya_yenileme_yil": 12,
    "omur_yil": 25, "iskonto": 0.06, "elektrik_artis": 0.02, "bakim_artis": 0.02,
    "co2_kg_kwh": 0.479,                     # panelin Karbon sekmesindeki şebeke faktörü
}

KESINTI = {"bas_saat": 14 * 24 + 18 + 1, "sure_saat": 8}   # REopt zaman adımı 1'den başlar: 15 Ocak 18:00
LB_KG = 2.20462

SENARYOLAR = [
    {"ad": "planlanan", "baslik": "Planlanan sistem", "bau": True},
    {"ad": "optimum", "baslik": "En düşük maliyet", "bau": True},
    {"ad": "dayaniklilik", "baslik": "8 saat kesintiye dayanıklı", "bau": False},
]


# ---------------- hazırlık ----------------

def yuk_profili(reopt_veri, tesis):
    """DOE referans profillerinin (her biri yıllık toplamı 1 olan 8760 değer) karışımı × yıllık kWh."""
    klasor = os.path.join(reopt_veri, "load_profiles", "electric")
    toplam = [0.0] * 8760
    for ad, pay in tesis["karisim"]:
        if ad == "Duz":
            toplam = [x + pay / 8760 for x in toplam]
            continue
        yol = os.path.join(klasor, f"crb8760_norm_{YUK['sehir']}_{ad}.dat")
        with open(yol) as f:
            d = [float(x) for x in f.read().split()]
        if len(d) != 8760:
            raise SystemExit(f"{yol}: 8760 değer bekleniyordu, {len(d)} geldi")
        s = sum(d)
        for i, v in enumerate(d):
            toplam[i] += pay * v / s
    return [round(v * tesis["yillik_kwh"], 3) for v in toplam]


def ges_katsayisi(TESIS, ozgul, sentetik=False):
    """1 kWp için saatlik AC üretim (kW/kWp), 8760 değer. Şekil pvlib_beklenen.py modelinden; yıllık toplam belediye
    santrallerinin gerçekleşen ortancasına (ozgul, kWh/kWp) ölçeklenir."""
    import pandas as pd
    import pvlib
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import pvlib_beklenen as pb
    if sentetik:
        # Ağsız sınama: açık gök × 0,75 (bulut payı), 18 °C, 2 m/s
        idx = pd.date_range("2023-01-01 01:00", periods=8760, freq="h", tz=pb.TZ)
        orta = idx - pd.Timedelta(minutes=30)
        cs = pvlib.location.Location(TESIS["lat"], TESIS["lon"], tz=pb.TZ).get_clearsky(orta)
        hava = pd.DataFrame({"ghi": cs["ghi"].values * 0.75, "dni": cs["dni"].values * 0.65, "dhi": cs["dhi"].values * 1.2,
                             "temp": 18.0, "wind": 2.0}, index=idx)
        kaynak = "pvlib açık gök × 0,75 (sınama)"
    else:
        from datetime import date
        js = pb.arsiv_cek(TESIS["lat"], TESIS["lon"], date(2023, 1, 1), date(2023, 12, 31))
        hava = pb.json_to_df(js)
        kaynak = "Open-Meteo Historical (ERA5), 2023 saatlik, CC BY 4.0"
    m = pb.model_saatlik(hava, TESIS["lat"], TESIS["lon"], 0, TESIS["egim"], TESIS["yon"], 1.0)
    e = [max(0.0, float(x)) for x in m["e"].values][:8760]
    if len(e) != 8760:
        raise SystemExit(f"GES katsayısı 8760 saat olmalı, {len(e)} geldi")
    model = sum(e)
    return [round(x * ozgul / model, 5) for x in e], kaynak, round(model)


def senaryo(ad, TESIS, yuk, katsayi):
    f = FIYAT
    d = {
        "Site": {"latitude": TESIS["lat"], "longitude": TESIS["lon"]},
        "Settings": {"time_steps_per_hour": 1, "include_climate_in_objective": False, "include_health_in_objective": False},
        "ElectricLoad": {"loads_kw": yuk, "year": YUK["profil_yili"], "critical_load_fraction": YUK["kritik_oran"]},
        "ElectricTariff": {"blended_annual_energy_rate": f["alis_usd_kwh"], "blended_annual_demand_rate": 0.0,
                           "wholesale_rate": f["satis_usd_kwh"]},
        "ElectricUtility": {
            # ABD dışı: emisyon ve yenilenebilir pay serileri elle verilir (yoksa REopt ABD veritabanına bakar)
            "emissions_factor_series_lb_CO2_per_kwh": round(f["co2_kg_kwh"] * LB_KG, 4),
            "emissions_factor_CO2_decrease_fraction": 0.0,
            "emissions_factor_series_lb_NOx_per_kwh": 0.0, "emissions_factor_series_lb_SO2_per_kwh": 0.0,
            "emissions_factor_series_lb_PM25_per_kwh": 0.0, "renewable_energy_fraction_series": [0.0],   # REopt bu anahtarı dizi bekliyor
        },
        "Financial": {
            "analysis_years": f["omur_yil"], "offtaker_discount_rate_fraction": f["iskonto"],
            "owner_discount_rate_fraction": f["iskonto"], "offtaker_tax_rate_fraction": 0.0, "owner_tax_rate_fraction": 0.0,
            "elec_cost_escalation_rate_fraction": f["elektrik_artis"], "om_cost_escalation_rate_fraction": f["bakim_artis"],
        },
        "PV": {
            "production_factor_series": katsayi, "max_kw": TESIS["ges_kwp"],
            "installed_cost_per_kw": f["ges_usd_kwp"], "om_cost_per_kw": f["ges_bakim_usd_kwp_yil"],
            # Kamu kurumu: ABD vergi indirimi ve amortisman teşviki yok
            "federal_itc_fraction": 0.0, "macrs_option_years": 0, "macrs_bonus_fraction": 0.0,
            "can_net_meter": False, "can_wholesale": True,
        },
        "ElectricStorage": {
            "installed_cost_per_kwh": f["batarya_usd_kwh"], "installed_cost_per_kw": f["batarya_usd_kw"],
            "replace_cost_per_kwh": f["batarya_yenileme_usd_kwh"], "replace_cost_per_kw": f["batarya_yenileme_usd_kw"],
            "battery_replacement_year": f["batarya_yenileme_yil"], "inverter_replacement_year": f["batarya_yenileme_yil"],
            "total_itc_fraction": 0.0, "macrs_option_years": 0, "macrs_bonus_fraction": 0.0,
        },
    }
    if ad == "planlanan":
        d["PV"]["min_kw"] = TESIS["ges_kwp"]
        s = d["ElectricStorage"]
        s["min_kwh"] = s["max_kwh"] = TESIS["batarya_kwh"]
        s["min_kw"] = s["max_kw"] = TESIS["batarya_kw"]
    if ad == "dayaniklilik":
        d["ElectricUtility"]["outage_start_time_step"] = KESINTI["bas_saat"]
        d["ElectricUtility"]["outage_end_time_step"] = KESINTI["bas_saat"] + KESINTI["sure_saat"] - 1
    return d


def hazirla(args):
    import glob
    os.makedirs(ARA, exist_ok=True)
    for f in glob.glob(os.path.join(ARA, "*.json")):      # önceki çalıştırmanın dosyası yeni sonuç sanılmasın
        os.remove(f)
    ozgul = lab_ortak.ges_ozgul()
    meta = {"senaryolar": [], "tesisler": [], "ozgul": ozgul}
    for t in tesis_listesi():
        yuk = yuk_profili(args.reopt_veri, t)
        katsayi, kaynak, model = ges_katsayisi(t, ozgul["kwh_kwp"], args.isinim_sentetik)
        for s in SENARYOLAR:
            # Julia tarafı "ad" alanını dosya adı olarak kullanır: <tesis>__<senaryo>
            meta["senaryolar"].append({**s, "ad": f"{t['id']}__{s['ad']}"})
            with open(os.path.join(ARA, f"senaryo_{t['id']}__{s['ad']}.json"), "w") as f:
                json.dump(senaryo(s["ad"], t, yuk, katsayi), f)
        meta["tesisler"].append({**t, "isinim_kaynak": kaynak, "model_kwh_kwp": model})
        print(f"Hazır: {t['id']}; yük {sum(yuk) / 1000:.0f} MWh, tepe {max(yuk):.0f} kW; GES {sum(katsayi):.0f} kWh/kWp "
              f"(pvlib modeli {model}; {kaynak})", flush=True)
    if not meta["tesisler"]:
        raise SystemExit("Tesis listesinde GES gücü ve yıllık elektriği olan tesis yok")
    with open(os.path.join(ARA, "meta.json"), "w") as f:
        json.dump(meta, f, ensure_ascii=False)


# ---------------- sonuç ----------------

def g(d, *yol, v=None):
    for k in yol:
        if not isinstance(d, dict) or k not in d or d[k] is None:
            return v
        d = d[k]
    return d


def yuvarla(x, n=0):
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return None
    return round(float(x), n) if n else int(round(float(x)))


def seri(r, *yol):
    s = g(r, *yol)
    return [float(x) for x in s] if isinstance(s, list) and len(s) == 8760 else [0.0] * 8760


def tipik_gun(r, ay):
    """Ayın ortalama günü (saat 0–23): yük, GES'ten yüke, bataryadan yüke, şebekeden yüke, GES'ten şebekeye (kW)."""
    import calendar
    bas = sum(calendar.monthrange(YUK["profil_yili"], a)[1] for a in range(1, ay)) * 24
    gun = calendar.monthrange(YUK["profil_yili"], ay)[1]
    alan = {
        "yuk": seri(r, "ElectricLoad", "load_series_kw"),
        "ges_yuke": seri(r, "PV", "electric_to_load_series_kw"),
        "batarya_yuke": seri(r, "ElectricStorage", "storage_to_load_series_kw"),
        "sebeke_yuke": seri(r, "ElectricUtility", "electric_to_load_series_kw"),
        "ges_sebekeye": seri(r, "PV", "electric_to_grid_series_kw"),
        "ges_bataryaya": seri(r, "PV", "electric_to_storage_series_kw"),
    }
    return {k: [round(sum(v[bas + d * 24 + h] for d in range(gun)) / gun, 1) for h in range(24)] for k, v in alan.items()}


def aylik(r):
    import calendar
    yuk, ges = seri(r, "ElectricLoad", "load_series_kw"), seri(r, "PV", "year_one_power_production_series_kw")
    if not any(ges):
        a, b, c = (seri(r, "PV", k) for k in ("electric_to_load_series_kw", "electric_to_grid_series_kw", "electric_to_storage_series_kw"))
        ges = [x + y + z for x, y, z in zip(a, b, c)]
    out, i = [], 0
    for ay in range(1, 13):
        n = calendar.monthrange(YUK["profil_yili"], ay)[1] * 24
        out.append({"ay": ay, "yuk_mwh": round(sum(yuk[i:i + n]) / 1000, 1), "ges_mwh": round(sum(ges[i:i + n]) / 1000, 1)})
        i += n
    return out


def ozet(r, lcc_bau=None):
    ges_kw = g(r, "PV", "size_kw", v=0.0) or 0.0
    uretim = g(r, "PV", "year_one_energy_produced_kwh") or g(r, "PV", "annual_energy_produced_kwh") or 0.0
    yuke = sum(seri(r, "PV", "electric_to_load_series_kw")) + sum(seri(r, "PV", "electric_to_storage_series_kw"))
    sebekeye = sum(seri(r, "PV", "electric_to_grid_series_kw"))
    lcc = g(r, "Financial", "lcc")
    lcc_b = g(r, "Financial", "lcc_bau", v=lcc_bau)
    npv = g(r, "Financial", "npv")
    if npv is None and lcc is not None and lcc_b is not None:
        npv = lcc_b - lcc
    alis = g(r, "ElectricUtility", "annual_energy_supplied_kwh")
    alis_b = g(r, "ElectricUtility", "annual_energy_supplied_kwh_bau")
    yuk = sum(seri(r, "ElectricLoad", "load_series_kw"))
    geri = g(r, "Financial", "simple_payback_years")
    return {
        "ges_kwp": yuvarla(ges_kw), "batarya_kwh": yuvarla(g(r, "ElectricStorage", "size_kwh", v=0.0)),
        "batarya_kw": yuvarla(g(r, "ElectricStorage", "size_kw", v=0.0)),
        "ges_uretim_mwh": yuvarla(uretim / 1000, 1), "oz_tuketim_orani": yuvarla(yuke / uretim, 3) if uretim else None,
        "sebekeye_mwh": yuvarla(sebekeye / 1000, 1), "yuk_mwh": yuvarla(yuk / 1000, 1),
        "yenilenebilir_pay": yuvarla(yuke / yuk, 3) if yuk else None,
        "sebekeden_mwh": yuvarla(alis / 1000, 1) if alis is not None else None,
        "sebekeden_bau_mwh": yuvarla(alis_b / 1000, 1) if alis_b is not None else yuvarla(yuk / 1000, 1),
        "yatirim_usd": yuvarla(g(r, "Financial", "initial_capital_costs")),
        "nbd_usd": yuvarla(npv), "omur_maliyeti_usd": yuvarla(lcc), "omur_maliyeti_bau_usd": yuvarla(lcc_b),
        "geri_odeme_yil": yuvarla(geri, 1) if geri and geri > 0 else None,
        "fatura_ilk_yil_usd": yuvarla(g(r, "ElectricTariff", "year_one_bill_before_tax")),
        "fatura_ilk_yil_bau_usd": yuvarla(g(r, "ElectricTariff", "year_one_bill_before_tax_bau")),
        "satis_ilk_yil_usd": yuvarla(g(r, "ElectricTariff", "year_one_export_benefit_before_tax")),
        # Şebekeden alımdaki düşüşün CO₂'si (panelle aynı yöntem; REopt'un şebekeye satışı da düşen toplamı kullanılmaz)
        "co2_azalis_t_yil": yuvarla(((alis_b if alis_b is not None else yuk) - alis) * FIYAT["co2_kg_kwh"] / 1000)
        if alis is not None else None,
    }


def kesinti(r):
    b = KESINTI["bas_saat"] - 1
    sl = slice(b, b + KESINTI["sure_saat"])
    kritik = seri(r, "ElectricLoad", "critical_load_series_kw")[sl]
    if not any(kritik):
        kritik = [x * YUK["kritik_oran"] for x in seri(r, "ElectricLoad", "load_series_kw")[sl]]
    soc = seri(r, "ElectricStorage", "soc_series_fraction")[sl]
    return {"baslangic": "15 Ocak 18:00", "sure_saat": KESINTI["sure_saat"],
            "kritik_ort_kw": round(sum(kritik) / len(kritik), 1), "kritik_kwh": round(sum(kritik), 0),
            "doluluk": [round(x, 3) for x in soc]}


def tesis_sonucu(t, ozgul):
    R, hatalar = {}, []
    for s in SENARYOLAR:
        yol = os.path.join(ARA, f"sonuc_{t['id']}__{s['ad']}.json")
        if not os.path.exists(yol):
            hatalar.append(f"{s['ad']}: sonuç dosyası yok")
            continue
        with open(yol) as f:
            r = json.load(f)
        if str(r.get("status", "")).lower() not in ("optimal", "feasible"):
            msg = g(r, "Messages", "errors", v=[]) or []
            hatalar.append(f"{s['ad']}: durum {r.get('status')}; {str(msg)[:300]}")
            continue
        R[s["ad"]] = r
    for h in hatalar:
        print(f"HATA {t['id']} {h}", flush=True)
    if "planlanan" not in R:
        return None
    lcc_bau = g(R.get("optimum", R["planlanan"]), "Financial", "lcc_bau")
    out = {
        "id": t["id"], "kisa": t["kisa"],
        "tesis": {k: t[k] for k in ("ad", "ges_kwp", "batarya_kwh", "batarya_kw", "egim", "yon")},
        "varsayim": {
            "yillik_kwh": t["yillik_kwh"], "yuk_kaynak": t["yuk_kaynak"], "sehir": YUK["sehir"],
            "karisim": [{"tur": x, "pay": p} for x, p in t["karisim"]], "kritik_oran": YUK["kritik_oran"],
            **FIYAT, "isinim_kaynak": t["isinim_kaynak"], "model_kwh_kwp": t["model_kwh_kwp"], "ozgul": ozgul,
        },
        "senaryolar": [], "hatalar": hatalar,
    }
    for s in SENARYOLAR:
        if s["ad"] not in R:
            continue
        r = R[s["ad"]]
        o = {"ad": s["ad"], "baslik": s["baslik"], "bau": s["bau"], **ozet(r, lcc_bau)}
        if s["ad"] == "planlanan":
            o["tipik_gun"] = {"temmuz": tipik_gun(r, 7), "ocak": tipik_gun(r, 1)}
            o["aylik"] = aylik(r)
        if s["ad"] == "dayaniklilik":
            o["kesinti"] = kesinti(r)
        out["senaryolar"].append(o)
        print(f"{t['id']} {o['ad']}: GES {o['ges_kwp']} kWp, batarya {o['batarya_kwh']} kWh/{o['batarya_kw']} kW, "
              f"yatırım {o['yatirim_usd']} USD, NBD {o['nbd_usd']} USD, geri ödeme {o['geri_odeme_yil']} yıl", flush=True)
    return out


def sonuc(args):
    with open(os.path.join(ARA, "meta.json")) as f:
        meta = json.load(f)
    sonuclar = [(t, tesis_sonucu(t, meta["ozgul"])) for t in meta["tesisler"]]
    tamam = [r for _, r in sonuclar if r]
    if not tamam:
        raise SystemExit("Hiçbir tesiste planlanan senaryo çözülemedi; sonuç yazılmadı")
    cikti = {
        "guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "arac": {"kaynak": "NREL REopt.jl", "surum": os.environ.get("REOPT_SURUM", "?"), "lisans": "BSD-3-Clause",
                 "cozucu": "HiGHS"},
        "tesisler": tamam,
        "cozulemeyen": [t["ad"] for t, r in sonuclar if not r],
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=1)


def main(argv=None):
    p = argparse.ArgumentParser()
    alt = p.add_subparsers(dest="adim", required=True)
    h = alt.add_parser("hazirla")
    h.add_argument("--reopt-veri", required=True)
    h.add_argument("--isinim-sentetik", action="store_true")
    alt.add_parser("sonuc")
    a = p.parse_args(argv)
    (hazirla if a.adim == "hazirla" else sonuc)(a)


if __name__ == "__main__":
    main()
