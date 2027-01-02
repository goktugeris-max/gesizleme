"""Laboratuvar: jeotermal doğrudan ısı kullanımı ön fizibilitesi (GEOPHIRES-X) → data/lab/jeotermal.json.

Ne yapar:
  İzmir'deki sığ hidrotermal sahalara benzeyen VARSAYIMSAL bir kuyu grubu (2 üretim + 1 reenjeksiyon, ~1 km) için
  NREL GEOPHIRES-X (MIT) ile 25 yıllık üretim sıcaklığı, ısı üretimi, yatırım, işletme gideri ve seviyelendirilmiş
  ısı maliyetini (LCOH) hesaplar; rezervuar sıcaklığı, kuyu debisi ve kullanım oranı için duyarlılık verir.
  Isı üretimini doğalgaz eşdeğerine (m³) ve önlenen CO₂'ye çevirir.

Maliyetler GEOPHIRES-X'in ABD maliyet bağıntılarıyla ve USD'dir; Türkiye koşulları için yalnız büyüklük fikri verir.
Gerçek değerler (rezervuar sıcaklığı, debi, derinlik, maliyet) İzmir Jeotermal A.Ş. ve MTA sondaj raporlarından alınmalıdır.
Saha varsayımsaldır ama TALEP GERÇEKTİR: ortak tesis listesindeki (data/lab_tesisler.json) binaların ve belediyenin tamamının
son tam yıl doğalgazından ısı ihtiyacı çıkarılır; sahanın bunun ne kadarını karşılayacağı ve tek kuyu çiftinin gerçek talebe göre
(düşük kullanım oranında) ısı maliyeti hesaplanır.
Kullanım: python3 collector/lab_jeotermal.py
"""
import json
import os
import sys
import warnings
from datetime import datetime, timezone

warnings.filterwarnings("ignore")
import logging  # noqa: E402

logging.disable(logging.WARNING)

from geophires_x_client import GeophiresXClient  # noqa: E402
from geophires_x_client.geophires_input_parameters import GeophiresInputParameters  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab_ortak  # noqa: E402

KOK = lab_ortak.KOK
OUT = os.path.join(lab_ortak.cikti_dizini(), "jeotermal.json")
MMBTU_MWH = 0.293071                     # 1 MMBTU = 0,293071 MWh
GAZ_KWH_M3 = 9.59 * 0.90                 # doğalgaz alt ısıl değeri × kazan verimi (kuyu aracıyla aynı)
GAZ_CO2_KG_M3 = 1.994                    # panelin Ekran sayfasındaki doğalgaz katsayısı

# Temel senaryo (sayfada gösterilir). Sıcaklık = yüzey + gradyan × derinlik.
TEMEL = {
    "ad": "Sığ hidrotermal kuyu grubu (varsayımsal)",
    "derinlik_km": 1.0,
    "yuzey_c": 18.0,
    "rezervuar_c": 125.0,
    "uretim_kuyu": 2,
    "enjeksiyon_kuyu": 1,
    "debi_kg_s": 40.0,
    "enjeksiyon_c": 60.0,                # bölgesel ısıtma dönüş sıcaklığı
    "sicaklik_dususu_yil": 0.005,        # yılda %0,5 üretim sıcaklığı düşüşü (doğrusal)
    "kullanim_orani": 0.40,              # yıllık kapasite kullanımı (İzmir'de ısıtma mevsimi kısa, sıcak su ile birlikte)
    "son_kullanim_verimi": 0.90,
    "pompa_verimi": 0.80,
    "omur_yil": 25,
    "iskonto": 0.06,
    "elektrik_usd_kwh": 0.10,            # pompa elektriği
}

DUYARLILIK = [
    ("rezervuar_c", "Rezervuar sıcaklığı", "°C", [100.0, 125.0, 150.0]),
    ("debi_kg_s", "Kuyu başına debi", "kg/s", [25.0, 40.0, 55.0]),
    ("kullanim_orani", "Yıllık kullanım oranı", "", [0.30, 0.40, 0.55]),
]


def girdi(s):
    gradyan = (s["rezervuar_c"] - s["yuzey_c"]) / s["derinlik_km"]
    return GeophiresInputParameters({
        "Reservoir Model": 4,                          # doğrusal ısıl çekilme (hidrotermal ön fizibilite)
        "Drawdown Parameter": s["sicaklik_dususu_yil"],
        "Reservoir Depth": s["derinlik_km"],
        "Number of Segments": 1,
        "Gradient 1": round(gradyan, 2),
        "Number of Production Wells": s["uretim_kuyu"],
        "Number of Injection Wells": s["enjeksiyon_kuyu"],
        "Production Well Diameter": 9.625,
        "Injection Well Diameter": 9.625,
        "Ramey Production Wellbore Model": 1,
        "Injection Wellbore Temperature Gain": 0,
        "Production Flow Rate per Well": s["debi_kg_s"],
        "Reservoir Volume Option": 4,
        "Reservoir Volume": 1e9,
        "Reservoir Impedance": 0.05,
        "Injection Temperature": s["enjeksiyon_c"],
        "Maximum Drawdown": 1,
        "Reservoir Heat Capacity": 1000,
        "Reservoir Density": 2600,
        "Reservoir Thermal Conductivity": 2.5,
        "End-Use Option": 2,                           # doğrudan ısı kullanımı
        "Circulation Pump Efficiency": s["pompa_verimi"],
        "Utilization Factor": s["kullanim_orani"],
        "End-Use Efficiency Factor": s["son_kullanim_verimi"],
        "Surface Temperature": s["yuzey_c"],
        "Plant Lifetime": s["omur_yil"],
        "Economic Model": 2,                           # standart seviyelendirilmiş maliyet
        "Discount Rate": s["iskonto"],
        "Inflation Rate During Construction": 0,
        "Reservoir Stimulation Capital Cost": 0,       # hidrotermal: çatlatma yok
        "Electricity Rate": s["elektrik_usd_kwh"],
        "Time steps per year": 4,
        "Print Output to Console": 0,
    })


def deger(r, bolum, ad):
    x = (r.get(bolum) or {}).get(ad)
    return x.get("value") if isinstance(x, dict) else None


def calistir(s):
    r = GeophiresXClient(enable_caching=False).get_geophires_result(girdi(s)).result
    lcoh_mmbtu = deger(r, "SUMMARY OF RESULTS", "Direct-Use heat breakeven price (LCOH)")
    yillik_gwh = deger(r, "SURFACE EQUIPMENT SIMULATION RESULTS", "Average Annual Heat Production")
    profil = []
    tablo = r.get("HEAT AND/OR ELECTRICITY EXTRACTION AND GENERATION PROFILE") or []
    # Tablo: başlık satırı + yıl satırları; ilk sütun yıl, ısı üretimi GWh/yıl sütunu adından bulunur
    if isinstance(tablo, list) and len(tablo) > 1:
        baslik = [str(b) for b in tablo[0]]
        try:
            i_isi = next(i for i, b in enumerate(baslik) if "HEAT PROVIDED" in b.upper() and "GWH" in b.upper())
            profil = [{"yil": int(satir[0]), "isi_gwh": round(float(satir[i_isi]), 2)} for satir in tablo[1:]]
        except (StopIteration, ValueError, TypeError, IndexError):
            profil = []
    return {
        "lcoh_usd_mwh": round(lcoh_mmbtu / MMBTU_MWH, 1) if lcoh_mmbtu is not None else None,
        "isi_ort_mw": deger(r, "SURFACE EQUIPMENT SIMULATION RESULTS", "Average Net Heat Production"),
        "isi_ilk_mw": deger(r, "SURFACE EQUIPMENT SIMULATION RESULTS", "Initial Net Heat Production"),
        "yillik_isi_gwh": yillik_gwh,
        "uretim_c_ilk": deger(r, "RESERVOIR SIMULATION RESULTS", "Initial Production Temperature"),
        "uretim_c_son": deger(r, "RESERVOIR SIMULATION RESULTS", "Minimum Production Temperature"),
        "pompa_mw": deger(r, "SURFACE EQUIPMENT SIMULATION RESULTS", "Average Pumping Power"),
        "yatirim_musd": deger(r, "CAPITAL COSTS (M$)", "Total capital costs"),
        "sondaj_musd": deger(r, "CAPITAL COSTS (M$)", "Drilling and completion costs"),
        "kuyu_basina_musd": deger(r, "CAPITAL COSTS (M$)", "Drilling and completion costs per well"),
        "yuzey_musd": deger(r, "CAPITAL COSTS (M$)", "Total surface equipment costs"),
        "arama_musd": deger(r, "CAPITAL COSTS (M$)", "Exploration costs"),
        "isletme_musd_yil": deger(r, "OPERATING AND MAINTENANCE COSTS (M$/yr)", "Total operating and maintenance costs"),
        "gaz_esdegeri_m3_yil": round(yillik_gwh * 1e6 / GAZ_KWH_M3) if yillik_gwh else None,
        "co2_t_yil": round(yillik_gwh * 1e6 / GAZ_KWH_M3 * GAZ_CO2_KG_M3 / 1000) if yillik_gwh else None,
        "profil": profil,
    }


def kurum_gazi():
    """Belediyenin son tam yıldaki toplam doğalgaz tüketimi (data/dogalgaz.json, herkese açık); kıyas için."""
    try:
        with open(os.path.join(KOK, "dogalgaz.json"), encoding="utf-8") as f:
            d = json.load(f)
        son = d["son_donem"]
        yil = str(son["yil"] if son["ay"] == 12 else son["yil"] - 1)     # son tam yıl
        return {"yil": int(yil), "m3": round(sum(v or 0 for x in d["m3"][yil].values() for v in x))}
    except (OSError, KeyError, ValueError):
        pass
    return None


def talep(temel, kurum):
    """Listedeki tesislerin gerçek ısı ihtiyacı ve belediye toplamına göre boyutlanan tek kuyu çifti."""
    satir = []
    for t in lab_ortak.tesisler():
        seri = lab_ortak.gaz_serisi(t)
        yillar = lab_ortak.tam_yillar(seri)
        if yillar:
            m3 = sum(v for k, v in seri.items() if k[:4] == str(yillar[-1]))
            satir.append({"id": t["id"], "ad": t["kisa"], "yil": yillar[-1], "gaz_m3": round(m3),
                          "isi_gwh": round(m3 * GAZ_KWH_M3 / 1e6, 2),
                          "saha_payi_yuzde": round(m3 * GAZ_KWH_M3 / 1e4 / temel["yillik_isi_gwh"], 1)})
    out = {"tesisler": satir}
    if kurum:
        ihtiyac = kurum["m3"] * GAZ_KWH_M3 / 1e6
        s = dict(TEMEL, uretim_kuyu=1, enjeksiyon_kuyu=1)
        cift = calistir(s)
        tam_yuk = cift["yillik_isi_gwh"] / s["kullanim_orani"]         # kuyu çifti yıl boyu tam yükte çalışsa
        oran = round(ihtiyac / tam_yuk, 3)
        out["kurum_isi_gwh"] = round(ihtiyac, 1)
        if 0.1 <= oran <= 1:                                          # GEOPHIRES-X alt sınırı %10
            r = calistir(dict(s, kullanim_orani=oran))
            out["cift"] = {"kullanim_orani": oran, "lcoh_usd_mwh": r["lcoh_usd_mwh"], "yatirim_musd": r["yatirim_musd"],
                           "yillik_isi_gwh": r["yillik_isi_gwh"], "isi_ort_mw": r["isi_ort_mw"]}
    return out


def main():
    try:
        temel = calistir(TEMEL)
    except Exception as e:
        print(f"HATA: {type(e).__name__}: {e}")
        sys.exit(1)
    print(f"  temel: {temel['isi_ort_mw']} MW, {temel['yillik_isi_gwh']} GWh/yıl, LCOH {temel['lcoh_usd_mwh']} USD/MWh, "
          f"yatırım {temel['yatirim_musd']} MUSD", flush=True)
    duy = []
    for anahtar, ad, birim, degerler in DUYARLILIK:
        satirlar = []
        for v in degerler:
            s = dict(TEMEL, **{anahtar: v})
            try:
                x = calistir(s)
                satirlar.append({"deger": v, "lcoh_usd_mwh": x["lcoh_usd_mwh"], "isi_ort_mw": x["isi_ort_mw"],
                                 "yillik_isi_gwh": x["yillik_isi_gwh"], "yatirim_musd": x["yatirim_musd"]})
            except Exception as e:
                satirlar.append({"deger": v, "hata": type(e).__name__})
        duy.append({"anahtar": anahtar, "ad": ad, "birim": birim, "satirlar": satirlar})
        print(f"  duyarlılık {anahtar}: {[r.get('lcoh_usd_mwh') for r in satirlar]}", flush=True)
    kurum = kurum_gazi()
    try:
        ihtiyac = talep(temel, kurum)
        print(f"  talep: {ihtiyac}", flush=True)
    except Exception as e:      # talep bölümü düşse de temel senaryo yazılsın
        ihtiyac = None
        print(f"  talep hesaplanamadı: {type(e).__name__}: {e}", flush=True)
    cikti = {
        "guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "arac": {"ad": "GEOPHIRES-X", "surum": _surum(), "lisans": "MIT",
                 "kaynak": "NREL GEOPHIRES-X (github.com/NatLabRockies/GEOPHIRES-X)"},
        "varsayim": dict(TEMEL, gaz_kwh_m3=round(GAZ_KWH_M3, 3), gaz_co2_kg_m3=GAZ_CO2_KG_M3),
        "temel": temel,
        "kurum_gazi": kurum,
        "talep": ihtiyac,
        "duyarlilik": duy,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Yazıldı: {os.path.relpath(OUT)}")


def _surum():
    try:
        from importlib.metadata import version
        return version("geophires-x")
    except Exception:
        return None


if __name__ == "__main__":
    main()
