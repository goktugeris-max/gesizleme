"""Laboratuvar deneme alanı: araçların ortak yardımcıları (2.1.2027).

Yeni bir `collector/lab_*.py` bu dosyayı kullanırsa veri okuma/yazma kuralları tek yerde kalır:
  veri("ptf.json")              panelin ŞİFRESİZ veri dosyasını okur; `.enc.json` (şifreli) dosyayı REDDEDER
  yaz("ornek.json", sozluk)     sonucu data/lab/ altına (ya da LAB_CIKTI_DIZIN ile başka yere) yazar, `guncelleme` damgası ekler
  mevcut()                      hangi açık veri dosyalarının olduğunu ve tazeliğini listeler

Deneme sırasında çıktıyı depoya yazmamak için: LAB_CIKTI_DIZIN=/tmp/lab python3 collector/lab_<arac>.py
(`python3 scripts/lab_dene.py <kimlik>` bunu kendiliğinden yapar.)
Komut satırı: `python3 collector/lab_ortak.py` → kullanılabilir açık veriler tablosu.
"""
import json
import os
from datetime import datetime, timezone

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
