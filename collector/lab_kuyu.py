"""Laboratuvar: toprak kaynaklı ısı pompası için sondaj alanı boyutlandırma (GHEtool) → data/lab/kuyu_boyutlandirma.json.

Ne yapar (her analiz için):
  1) Binanın aylık ısı ihtiyacını panelin doğalgaz verisinden türetir (ortak tesis listesi data/lab_tesisler.json; mutfak gazı katılmaz):
     ısı (kWh) = gaz (Sm³) × alt ısıl değer × kazan verimi.
  2) Tepe ısı yükünü tasarım dış sıcaklığında (İzmir 0 °C) Laboratuvar referans çizgisi modelinin günlük tüketiminden
     hesaplar (data/lab/referans_cizgisi.json); yoksa en soğuk ayın ortalamasından. Günlük ısı, çalışma saatine bölünür.
  3) GHEtool (BSD-3) ile sondajları 6 m aralıklı dikdörtgen yerleşimde, kuyu boyu hedef boyu (150 m) geçmeyecek
     en küçük kuyu sayısına göre boyutlar; 25 yıl boyunca akışkan sıcaklığını hesaplar.
  4) İki senaryo: ısı pompası ısının tamamını karşılar / ısı pompası tepe yükün yarısını karşılar, gerisi mevcut kazan (hibrit).
  5) Zemin ısıl iletkenliği belirsiz olduğu için 1,5 / 2,0 / 2,5 W/mK duyarlılığı verir.

Sonuç ön fizibilite düzeyindedir: gerçek tasarım için sahada ısıl tepki testi (TRT) ve saatlik yük gerekir.
Kullanım: python3 collector/lab_kuyu.py
"""
import json
import math
import os
import sys
import warnings
from datetime import datetime, timezone

warnings.filterwarnings("ignore")
import logging  # noqa: E402

logging.disable(logging.WARNING)

import GHEtool  # noqa: E402
from GHEtool import Borefield, GroundConstantTemperature, MonthlyBuildingLoadAbsolute, SCOP  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab_ortak  # noqa: E402

OUT = os.path.join(lab_ortak.cikti_dizini(), "kuyu_boyutlandirma.json")
EN_COK_KUYU = 576                        # 24 × 24; daha büyük ihtiyaç tek sahada gerçekçi değil
GUN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

# Varsayımlar (sayfada gösterilir)
VARSAYIM = {
    "alt_isil_deger_kwh_m3": 9.59,      # doğalgaz, 8.250 kcal/Sm³
    "kazan_verimi": 0.90,
    "scop": 4.0,                        # ısı pompası mevsimsel ısıtma verimi
    "tasarim_dis_sicaklik_c": 0.0,      # İzmir, TS 825 ısıtma tasarım dış sıcaklığı
    "calisma_saati": 12,                # tepe günde ısıtmanın çalıştığı saat
    "zemin_iletkenlik_w_mk": 2.0,       # TRT yoksa tortul/karışık zemin için tipik değer
    "zemin_sicaklik_c": 18.0,           # bozulmamış zemin ≈ yıllık ortalama hava sıcaklığı (İzmir ~18 °C)
    "rb_mk_w": 0.12,                    # kuyu ısıl direnci, çift U borulu tipik
    "kuyu_araligi_m": 6.0,
    "hedef_kuyu_boyu_m": 150.0,
    "akiskan_min_c": 0.0,               # ortalama akışkan sıcaklığı alt sınırı (antifrizsiz çalışma)
    "akiskan_maks_c": 35.0,
    "sure_yil": 25,
    "hibrit_tepe_payi": 0.5,            # hibrit senaryoda ısı pompasının karşıladığı tepe yük oranı
}

def analiz_listesi():
    """Isı amaçlı doğalgazı ve tam yılı olan tesisler; son tam yıl kullanılır."""
    liste = []
    for t in lab_ortak.tesisler():
        seri = lab_ortak.gaz_serisi(t)
        yillar = lab_ortak.tam_yillar(seri)
        if yillar:
            y = yillar[-1]
            liste.append({"id": t["id"], "ad": t["ad"], "kisa": t["kisa"], "yil": y,
                          "abone": ", ".join(lab_ortak.isi_aboneleri(t)), "referans_id": f"{t['id']}-dogalgaz",
                          "gaz": [seri[f"{y}-{m:02d}"] for m in range(1, 13)],
                          "neden": "Soğutma yükü bilinmediği için yalnız ısı ihtiyacı hesaplandı."
                                   + (" Mutfak gazı katılmadı." if any(g["kullanim"] == "mutfak" for g in t["gaz"]) else "")})
    return liste


def tepe_gunluk_gaz(referans_id, sicaklik):
    """Referans çizgisi modelinin verilen sıcaklıktaki günlük tüketimi (önerilen baz yılı)."""
    try:
        r = None
        for dizin in (lab_ortak.cikti_dizini(), os.path.join(lab_ortak.KOK, "lab")):   # deneme klasörü önce
            yol = os.path.join(dizin, "referans_cizgisi.json")
            if r is None and os.path.exists(yol):
                with open(yol, encoding="utf-8") as f:
                    r = json.load(f)
        a = next(x for x in r["analizler"] if x["id"] == referans_id)
        s = next(x for x in a["sonuclar"] if x["baz"]["bas"][:4] == a["onerilen_baz"])
        t = min(s["tepki"], key=lambda z: abs(z["c"] - sicaklik))
        if abs(t["c"] - sicaklik) > 0.5:
            return None, None
        return float(t["gunluk"]), f"referans çizgisi modeli ({a['onerilen_baz']} bazı), {t['c']:.0f} °C"
    except (OSError, StopIteration, KeyError, ValueError, TypeError):
        return None, None


def izgaralar(en_cok=EN_COK_KUYU):
    """Artan kuyu sayısıyla kareye yakın dikdörtgen yerleşimler."""
    out, gorulen = [], set()
    for k in range(1, 25):
        for a, b in ((k, k), (k + 1, k)):
            if a * b <= en_cok and (a * b) not in gorulen:
                gorulen.add(a * b)
                out.append((a, b))
    return sorted(out, key=lambda x: x[0] * x[1])


def boyutla(isi, tepe, iletkenlik, v):
    """Hedef boyu geçmeyen en küçük yerleşim. Döner: (n1, n2, boy, borefield) ya da None."""
    yuk = MonthlyBuildingLoadAbsolute(baseload_heating=isi, baseload_cooling=[0.0] * 12,
                                      peak_heating=tepe, peak_cooling=[0.0] * 12,
                                      simulation_period=v["sure_yil"], efficiency_heating=SCOP(v["scop"]))

    def dene(n1, n2):
        b = Borefield(load=yuk, ground_data=GroundConstantTemperature(iletkenlik, v["zemin_sicaklik_c"]))
        b.set_Rb(v["rb_mk_w"])
        b.set_min_avg_fluid_temperature(v["akiskan_min_c"])
        b.set_max_avg_fluid_temperature(v["akiskan_maks_c"])
        b.create_rectangular_borefield(n1, n2, v["kuyu_araligi_m"], v["kuyu_araligi_m"], v["hedef_kuyu_boyu_m"], 1, 0.075)
        try:
            boy = float(b.size())
        except Exception:   # çok küçük alanda boyutlama yakınsamayabilir; sığmadı sayılır
            return None
        return (n1, n2, boy, b) if boy <= v["hedef_kuyu_boyu_m"] + 0.5 else None

    # Kuyu sayısı arttıkça gereken boy kısalır: ikili arama (en büyük yerleşimden başlayan doğrusal aramaya göre çok hızlı)
    g, alt, ust, bulunan = izgaralar(), 0, len(izgaralar()) - 1, None
    while alt <= ust:
        orta = (alt + ust) // 2
        r = dene(*g[orta])
        if r:
            bulunan, ust = r, orta - 1
        else:
            alt = orta + 1
    return bulunan


def senaryo(ad, isi, tepe, v):
    r = boyutla(isi, tepe, v["zemin_iletkenlik_w_mk"], v)
    if not r:
        return {"ad": ad, "hata": f"{EN_COK_KUYU} kuyuya kadar sığmadı"}
    n1, n2, boy, b = r
    res = b.results
    tf = [float(x) for x in res.peak_extraction]      # aylık tepe çekişte ortalama akışkan sıcaklığı
    yillik_min = [round(min(tf[i * 12:(i + 1) * 12]), 2) for i in range(len(tf) // 12)]
    duyarlilik = []
    for k in (1.5, 2.0, 2.5):
        rr = boyutla(isi, tepe, k, v) if k != v["zemin_iletkenlik_w_mk"] else r
        duyarlilik.append({"iletkenlik": k, "kuyu": rr[0] * rr[1] if rr else None,
                           "toplam_m": round(rr[0] * rr[1] * rr[2]) if rr else None})
    isi_top = sum(isi)
    return {
        "ad": ad,
        "kuyu_sayisi": n1 * n2, "yerlesim": f"{n1} × {n2}", "kuyu_boyu_m": round(boy, 1),
        "toplam_sondaj_m": round(n1 * n2 * boy),
        "alan_m2": round((n1 - 1) * v["kuyu_araligi_m"] * (n2 - 1) * v["kuyu_araligi_m"]),
        "isi_pompasi_isi_kwh": round(isi_top),
        "isi_pompasi_elektrik_kwh": round(isi_top / v["scop"]),
        "zeminden_cekilen_kwh": round(isi_top * (1 - 1 / v["scop"])),
        "tepe_kw": round(max(tepe), 1),
        "akiskan_min_yillik": yillik_min,
        "akiskan_min_c": round(min(tf), 2),
        "duyarlilik": duyarlilik,
    }


def analiz_et(a, v):
    gaz = a["gaz"]
    carpan = v["alt_isil_deger_kwh_m3"] * v["kazan_verimi"]
    isi = [g * carpan for g in gaz]
    gunluk, kaynak = tepe_gunluk_gaz(a["referans_id"], v["tasarim_dis_sicaklik_c"])
    if gunluk is None:
        i = max(range(12), key=lambda k: gaz[k] / GUN[k])
        gunluk = gaz[i] / GUN[i]
        kaynak = f"en soğuk ayın ({i + 1}. ay) günlük ortalaması"
    tepe_kw = gunluk * carpan / v["calisma_saati"]
    tepe = [tepe_kw if isi[k] > 0 else 0.0 for k in range(12)]
    # Hibrit: ısı pompası tepe yükün bir payını karşılar; aylık enerjisi bu güç × çalışma saati × gün ile sınırlı
    hp_kw = tepe_kw * v["hibrit_tepe_payi"]
    isi_h = [min(isi[k], hp_kw * v["calisma_saati"] * GUN[k]) for k in range(12)]
    tepe_h = [hp_kw if isi_h[k] > 0 else 0.0 for k in range(12)]
    tam = senaryo("Isı pompası ısının tamamını karşılar", isi, tepe, v)
    hib = senaryo(f"Hibrit: ısı pompası tepe yükün %{v['hibrit_tepe_payi'] * 100:.0f}'i, gerisi mevcut kazan", isi_h, tepe_h, v)
    hib["isi_payi_yuzde"] = round(sum(isi_h) / sum(isi) * 100, 1)
    hib["kalan_gaz_m3"] = round((sum(isi) - sum(isi_h)) / carpan)
    return {
        "id": a["id"], "ad": a["ad"], "kisa": a["kisa"], "neden": a["neden"],
        "kaynak": {"dosya": "data/dogalgaz.json", "abone": a["abone"], "yil": a["yil"]},
        "gaz_m3": round(sum(gaz)), "aylik_gaz_m3": [round(g) for g in gaz],
        "isi_kwh": round(sum(isi)), "aylik_isi_kwh": [round(x) for x in isi],
        "tepe": {"kw": round(tepe_kw, 1), "gunluk_gaz_m3": round(gunluk, 1), "kaynak": kaynak},
        "senaryolar": [tam, hib],
    }


def main():
    v = dict(VARSAYIM)
    analizler, hata = [], False
    for a in analiz_listesi():
        print(f"[{a['id']}] hesaplanıyor", flush=True)
        try:
            s = analiz_et(a, v)
            for sc in s["senaryolar"]:
                print(f"  {sc['ad']}: {sc.get('kuyu_sayisi')} kuyu × {sc.get('kuyu_boyu_m')} m = {sc.get('toplam_sondaj_m')} m", flush=True)
            analizler.append(s)
        except Exception as e:
            hata = True
            print(f"  HATA: {type(e).__name__}: {e}", flush=True)
    if not analizler:
        sys.exit(1)
    cikti = {
        "guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "arac": {"ad": "GHEtool", "surum": getattr(GHEtool, "__version__", None) or _surum(), "lisans": "BSD-3-Clause",
                 "kaynak": "GHEtool (github.com/wouterpeere/GHEtool)"},
        "varsayim": v,
        "analizler": analizler,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Yazıldı: {os.path.relpath(OUT)}")
    if hata:
        sys.exit(1)


def _surum():
    try:
        from importlib.metadata import version
        return version("GHEtool")
    except Exception:
        return None


if __name__ == "__main__":
    main()
