"""Laboratuvar deneme alanı: araçların ortak yardımcıları (2.1.2027).

Yeni bir `collector/lab_*.py` bu dosyayı kullanırsa veri okuma/yazma kuralları tek yerde kalır:
  veri("ptf.json")              panelin ŞİFRESİZ veri dosyasını okur; `.enc.json` (şifreli) dosyayı REDDEDER
  yaz("ornek.json", sozluk)     sonucu data/lab/ altına (ya da LAB_CIKTI_DIZIN ile başka yere) yazar, `guncelleme` damgası ekler
  tesisler()                    ortak tesis listesi (data/lab_tesisler.json), denetlenmiş; konumu yazılmayan tesis ilçe merkezini alır
  gaz_serisi(t)                 tesisin ısı amaçlı aylık doğalgazı {"2025-01": m³}; mutfak gazı katılmaz
  elektrik_yillik(t)            tesisin yıllık elektriği (kWh) ve kaynağı; etüt raporundan ya da listede yazandan
  ges_ozgul()                   belediye santrallerinin gerçekleşen yıllık üretimi, kWh/kWp (ortanca)
  mevcut()                      hangi açık veri dosyalarının olduğunu ve tazeliğini listeler

Deneme sırasında çıktıyı depoya yazmamak için: LAB_CIKTI_DIZIN=/tmp/lab python3 collector/lab_<arac>.py
(`python3 scripts/lab_dene.py <kimlik>` bunu kendiliğinden yapar.)
Komut satırı: `python3 collector/lab_ortak.py` → kullanılabilir açık veriler tablosu.
"""
import json
import os
import re
from datetime import datetime, timezone
from statistics import median

KOK = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data"))


def cikti_dizini():
    return os.environ.get("LAB_CIKTI_DIZIN") or os.path.join(KOK, "lab")


def veri(ad):
    """data/ altındaki şifresiz JSON'u okur. Şifreli dosya (elektrik, ISO, iştirak…) okunmaz:
    çözülmüş düz veri depoya ya da Actions günlüğüne girmemeli."""
    if ".enc." in ad or not ad.endswith((".json", ".geojson")):
        raise ValueError(f"{ad}: şifreli ya da desteklenmeyen dosya. Laboratuvar yalnız açık veriyi okur.")
    yol = os.path.abspath(os.path.join(KOK, ad))
    if not yol.startswith(KOK + os.sep):
        raise ValueError(f"{ad}: data/ dışına çıkılamaz")
    with open(yol, encoding="utf-8") as f:
        return json.load(f)


def yaz(ad, sozluk, indent=0):
    """Sonucu yazar; `guncelleme` (UTC) alanını ekler. Yol döndürür."""
    dizin = cikti_dizini()
    os.makedirs(dizin, exist_ok=True)
    sozluk = {"guncelleme": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), **sozluk}
    yol = os.path.join(dizin, ad)
    with open(yol, "w", encoding="utf-8") as f:
        json.dump(sozluk, f, ensure_ascii=False, indent=indent)
    return yol


KULLANIM = {"isitma": "ısıtma", "sicak_su": "sıcak su", "karma": "ısıtma ve sıcak su", "mutfak": "mutfak"}


def ilce_merkezi(ilce):
    """İlçe sınırının köşe ortalaması (en büyük parça); hava verisi için yeterli, kesin adres değildir."""
    def ad(x):
        return x.replace("i", "İ").replace("ı", "I").upper()
    for f in veri("izmir_ilceler.geojson")["features"]:
        if ad(f["properties"]["adi"]) == ad(ilce):
            g = f["geometry"]
            halkalar = [g["coordinates"][0]] if g["type"] == "Polygon" else [p[0] for p in g["coordinates"]]
            h = max(halkalar, key=len)
            return (round(sum(p[1] for p in h) / len(h), 4), round(sum(p[0] for p in h) / len(h), 4))
    raise ValueError(f"ilçe bulunamadı: {ilce}")


def tesisler(ham=None):
    """data/lab_tesisler.json'u okur ve denetler. Hatalı kayıt hangi tesiste ne olduğu yazılarak reddedilir."""
    ham = ham if ham is not None else veri("lab_tesisler.json")
    aboneler = {a["id"]: a for a in veri("dogalgaz.json")["aboneler"]}
    etutler = {b["id"] for b in veri("etut.json")["binalar"]}
    gorulen, kullanilan, out = set(), {}, []
    for i, t in enumerate(ham.get("tesisler") or []):
        yer = t.get("id") or f"{i + 1}. kayıt"
        if not re.fullmatch(r"[a-z0-9-]+", t.get("id") or ""):
            raise ValueError(f"{yer}: 'id' yalnız a-z, 0-9 ve tire içerebilir")
        if t["id"] in gorulen:
            raise ValueError(f"{yer}: aynı 'id' iki kez yazılmış")
        gorulen.add(t["id"])
        for k in ("ad", "kisa", "ilce"):
            if not t.get(k):
                raise ValueError(f"{yer}: '{k}' boş")
        for g in t.get("gaz") or []:
            a = aboneler.get(g.get("abone"))
            if not a:
                raise ValueError(f"{yer}: doğalgaz verisinde olmayan abone kimliği ({g.get('abone')})")
            if "gizli" in (a["ad"] + (a.get("bina") or "")).lower():
                raise ValueError(f"{yer}: gizli tesis Laboratuvar listesine eklenemez")
            if g["abone"] in kullanilan:
                raise ValueError(f"{yer}: {g['abone']} zaten {kullanilan[g['abone']]} tesisinde")
            kullanilan[g["abone"]] = t["id"]
            if g.get("kullanim") not in KULLANIM:
                raise ValueError(f"{yer}: 'kullanim' şunlardan biri olmalı: {', '.join(KULLANIM)}")
        e = t.get("elektrik") or {}
        if e.get("etut") and e["etut"] not in etutler:
            raise ValueError(f"{yer}: etüt verisinde '{e['etut']}' yok")
        if e.get("yillik_kwh") is not None and not e["yillik_kwh"] > 0:
            raise ValueError(f"{yer}: yıllık elektrik sıfırdan büyük olmalı")
        if t.get("ges") and not (t["ges"].get("kwp") or 0) > 0:
            raise ValueError(f"{yer}: GES gücü (kwp) sıfırdan büyük olmalı")
        t = dict(t, konum_yaklasik=not t.get("konum"), konum=tuple(t.get("konum") or ilce_merkezi(t["ilce"])))
        out.append(t)
    return out


def isi_aboneleri(t):
    return [g["abone"] for g in t.get("gaz") or [] if g["kullanim"] != "mutfak"]


def gaz_serisi(t):
    """Isı amaçlı abonelerin aylık toplamı. Abonelerden birinin o ayı boşsa ay yazılmaz (eksik toplam tasarruf sanılmasın)."""
    d = veri("dogalgaz.json")
    son = (d["son_donem"]["yil"], d["son_donem"]["ay"])
    aboneler, seri = isi_aboneleri(t), {}
    for yil in sorted(d["m3"], key=int):
        for ay in range(12):
            if not aboneler or (int(yil), ay + 1) > son:
                break
            v = [(d["m3"][yil].get(a) or [None] * 12)[ay] for a in aboneler]
            if None not in v:
                seri[f"{yil}-{ay + 1:02d}"] = float(sum(v))
    return seri


def tam_yillar(seri):
    """12 ayı da olan ve tüketimi sıfırdan büyük yıllar."""
    yillar = sorted({k[:4] for k in seri})
    return [int(y) for y in yillar
            if sum(k[:4] == y for k in seri) == 12 and sum(v for k, v in seri.items() if k[:4] == y) > 0]


def elektrik_yillik(t):
    """(kWh, kaynak metni) ya da (None, None). Listede yazan değer etütten önce gelir."""
    e = t.get("elektrik") or {}
    if e.get("yillik_kwh"):
        return float(e["yillik_kwh"]), e.get("kaynak") or "tesis listesine yazılan değer"
    if e.get("etut"):
        b = next(x for x in veri("etut.json")["binalar"] if x["id"] == e["etut"])
        yil = max(b["yillar"], key=int)
        return float(b["yillar"][yil]["elek_kwh"]), f"enerji etüdü raporu, {yil}"
    return None, None


def ges_ozgul():
    """Son iki tam yılda 12 ayı da üretimli santral-yılların kWh/kWp ortancası (arıza ve duruş dahil, gerçekleşen)."""
    p = veri("performans.json")
    son = p["son_donem"]
    son_yil = son["yil"] if son["ay"] == 12 else son["yil"] - 1
    d = []
    for s in p["santraller"]:
        for y in (son_yil - 1, son_yil):
            a = (s.get("aylik") or {}).get(str(y)) or []
            if s.get("kw") and len(a) == 12 and all(a):
                d.append(sum(a) / s["kw"])
    if not d:
        raise ValueError("tam yılı olan santral yok")
    return {"kwh_kwp": round(median(d)), "santral_yil": len(d), "yillar": [son_yil - 1, son_yil]}


def mevcut():
    """Açık veri dosyaları: [(ad, boyut KB, tazelik metni)]."""
    satir = []
    for ad in sorted(os.listdir(KOK)):
        if not ad.endswith((".json", ".geojson")):
            continue
        yol = os.path.join(KOK, ad)
        sifreli = ".enc." in ad
        tarih = ""
        if not sifreli:
            try:
                with open(yol, encoding="utf-8") as f:
                    d = json.load(f)
                for k in ("guncelleme", "olusturma", "uretim", "son_donem"):
                    if isinstance(d, dict) and d.get(k):
                        tarih = f"{k}: {d[k]}"
                        break
            except Exception as e:  # bozuk dosya da görünsün
                tarih = f"OKUNAMADI ({type(e).__name__})"
        satir.append((ad, round(os.path.getsize(yol) / 1024), "şifreli, laboratuvar okumaz" if sifreli else tarih))
    return satir


if __name__ == "__main__":
    for ad, kb, t in mevcut():
        print(f"{ad:34s} {kb:6d} KB  {t}")
    print("\nTesis listesi (data/lab_tesisler.json):")
    for t in tesisler():
        gs, (kwh, kay) = gaz_serisi(t), elektrik_yillik(t)
        ty = tam_yillar(gs)
        gaz = f"{sum(v for k, v in gs.items() if k[:4] == str(ty[-1])):,.0f} m³ ({ty[-1]})" if ty else "gaz yok"
        print(f"  {t['id']:16s} {gaz:24s} {f'{kwh:,.0f} kWh ({kay})' if kwh else 'elektrik yok':48s} {t['konum']}")
    print("  GES gerçekleşen:", ges_ozgul())
