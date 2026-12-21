#!/usr/bin/env python3
"""EPİAŞ Şeffaflık Platformu'ndan İzmir'in aylık "Yüzdesel Tüketim Bilgileri"ni çeker → data/izmir_epias.json.

Ana sayfadaki "İzmir kent elektrik görünümü"nün verisi (abone grubu bazında MWh). Elle yol: collector/epias_to_json.py.
Kimlik bilgileri YALNIZ ortam değişkenlerinden (GitHub Secrets: EPIAS_USER, EPIAS_PASS); PTF ile aynı hesap.
Artımlıdır: dosyadaki son dönemin bir öncesinden (EPİAŞ son ayı düzeltebilir) geçen aya kadar her ayı ister;
yayımlanmamış ay boş döner ve orada durulur. EPİAŞ "oran %" sütunu aylar arası karşılaştırılamadığı için ALINMAZ.
Yanıtın alan adları beklenenle eşleşmezse HİÇBİR ŞEY YAZMADAN hata verir ve gelen alan adlarını günlüğe yazar
(yalnız alan adları; değer ve kimlik bilgisi yazılmaz).
"""
import json, os, sys, time, unicodedata, datetime as dt
import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ptf_cek import bilet  # noqa: E402  (aynı CAS girişi)

KOK = "https://seffaflik.epias.com.tr/electricity-service/v1"
IL_LISTE = KOK + "/main/province-list"
VERI = KOK + "/consumption/data/percentage-consumption-info"
CIKTI = "data/izmir_epias.json"
IL = "izmir"
GRUP = ["aydinlatma", "mesken", "sanayi", "tarim", "ticaret", "diger"]
# yanıttaki alan adı (küçük harf, aksansız) bu parçalardan birini içeriyorsa o gruba aittir
ANAHTAR = {
    "aydinlatma": ("lighting", "lightning", "aydinlatma", "illumination"),  # EPİAŞ alanı "lightning" yazıyor
    "mesken": ("residen", "mesken", "household"),
    "sanayi": ("industr", "sanayi"),
    "tarim": ("agricultur", "irrigation", "tarim"),
    "ticaret": ("commerc", "ticari", "ticarethane"),
    "diger": ("other", "diger"),
    "toplam": ("total", "toplam"),
}
HARIC = ("percent", "rate", "ratio", "oran", "yuzde", "share")


def sade(s):
    s = unicodedata.normalize("NFKD", str(s).replace("ı", "i").replace("İ", "i")).encode("ascii", "ignore").decode()
    return s.lower()


def istek(yontem, url, tgt, govde=None):
    durum = "-"
    for deneme in range(4):
        try:
            r = requests.request(yontem, url, json=govde, timeout=90,
                                 headers={"TGT": tgt, "Content-Type": "application/json", "Accept": "application/json"})
        except requests.RequestException as e:
            durum = type(e).__name__
            time.sleep(10 * (deneme + 1))
            continue
        if r.status_code == 200:
            return r.json()
        durum = f"HTTP {r.status_code}"
        if r.status_code in (401, 403):
            sys.exit(f"EPİAŞ API yetki hatası ({durum}); hesapta Şeffaflık API erişimi açık mı?")
        if r.status_code == 400:
            raise RuntimeError(f"EPİAŞ API isteği reddetti ({durum}): {url.rsplit('/', 1)[-1]}")
        time.sleep((20 if r.status_code == 429 else 3) * (deneme + 1))
    raise RuntimeError(f"EPİAŞ API yanıt vermedi ({durum})")


def il_kimligi(tgt):
    j = istek("GET", IL_LISTE, tgt)
    ogeler = j.get("items", j) if isinstance(j, dict) else j
    for it in ogeler or []:
        ad = next((v for k, v in it.items() if "name" in k.lower() or k.lower() in ("ad", "il")), None)
        kimlik = next((v for k, v in it.items() if k.lower() in ("id", "provinceid", "cityid")), None)
        if ad is not None and kimlik is not None and sade(ad).strip() == IL:
            return kimlik
    alanlar = sorted({k for it in (ogeler or [])[:3] for k in it})
    sys.exit(f"İl listesinde İzmir bulunamadı. Gelen alanlar: {alanlar}")


def eslestir(oge):
    """Yanıt öğesinden {grup: MWh}; eşleşmeyen grup varsa None."""
    sonuc = {}
    for k, v in oge.items():
        ks = sade(k)
        if any(h in ks for h in HARIC) or not isinstance(v, (int, float)):
            continue
        for g, parcalar in ANAHTAR.items():
            if g not in sonuc and any(p in ks for p in parcalar):
                sonuc[g] = round(float(v), 2)
                break
    return sonuc if all(g in sonuc for g in GRUP) else None


def ay_verisi(tgt, il_id, yil, ay):
    j = istek("POST", VERI, tgt, {"period": f"{yil:04d}-{ay:02d}-01T00:00:00+03:00", "provinceId": il_id})
    ogeler = (j.get("items") if isinstance(j, dict) else j) or []
    if not ogeler:
        return None                                   # henüz yayımlanmamış
    if len(ogeler) > 1:                               # il süzgeci tutmadıysa İzmir satırını seç
        ogeler = [o for o in ogeler if any(sade(v).strip() == IL for v in o.values() if isinstance(v, str))] or ogeler[:1]
    d = eslestir(ogeler[0])
    if d is None:
        sys.exit(f"{yil}-{ay:02d}: yanıt alanları beklenenle eşleşmedi, dosya değiştirilmedi. Gelen alanlar: {sorted(ogeler[0])}")
    toplam = round(sum(d[g] for g in GRUP), 2)
    if "toplam" in d and abs(d["toplam"] - toplam) > max(1.0, toplam * 0.001):
        sys.exit(f"{yil}-{ay:02d}: grup toplamı ({toplam}) EPİAŞ genel toplamıyla ({d['toplam']}) tutmuyor, dosya değiştirilmedi.")
    d["toplam"] = d.get("toplam", toplam)
    return d


def sonraki(yil, ay):
    return (yil + 1, 1) if ay == 12 else (yil, ay + 1)


def main():
    veri = json.load(open(CIKTI, encoding="utf-8"))
    son = veri["son_donem"]
    yil, ay = (son["yil"], son["ay"] - 1) if son["ay"] > 1 else (son["yil"] - 1, 12)   # son ayı yeniden iste
    bugun = dt.date.today()
    bitis = (bugun.year, bugun.month - 1) if bugun.month > 1 else (bugun.year - 1, 12)    # en çok geçen ay
    tgt = bilet()
    il_id = il_kimligi(tgt)
    yeni, degisen = (son["yil"], son["ay"]), []
    while (yil, ay) <= bitis:
        d = ay_verisi(tgt, il_id, yil, ay)
        if d is None:
            print(f"{yil}-{ay:02d}: EPİAŞ'ta henüz yok")
            break
        for g in GRUP + ["toplam"]:
            dizi = veri["mwh"].setdefault(str(yil), {}).setdefault(g, [None] * 12)
            if dizi[ay - 1] != d[g]:
                dizi[ay - 1] = d[g]
                if f"{yil}-{ay:02d}" not in degisen:
                    degisen.append(f"{yil}-{ay:02d}")
        yeni = max(yeni, (yil, ay))
        yil, ay = sonraki(yil, ay)
        time.sleep(1)
    if not degisen:
        print("Yeni ya da değişen ay yok.")
        return
    veri["son_donem"] = {"yil": yeni[0], "ay": yeni[1]}
    veri["olusturma"] = bugun.isoformat()
    with open(CIKTI, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, separators=(",", ":"))
    print("Güncellendi:", ", ".join(degisen), "| son dönem", f"{yeni[0]}-{yeni[1]:02d}")


if __name__ == "__main__":
    main()
