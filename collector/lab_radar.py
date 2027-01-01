"""Laboratuvar: Açık kaynak radarı → data/lab/radar.json.

Ne yapar:
  protontypes/open-sustainable-technology (CC BY 4.0) listesinin README'sinden seçili alt kategorilerdeki projeleri okur
  (ad, adres, kısa açıklama) ve GitHub'daki her proje için yıldız, son güncelleme (pushed_at), lisans ve arşiv durumunu
  GitHub REST API'den alır. Bir önceki çalıştırmanın dosyasıyla karşılaştırıp yeni eklenen projeleri ve yıldız artışını
  işaretler. Laboratuvar'da kullandığımız projeler "kullanıyoruz" olarak işaretlenir.

Kaynak listenin lisansı CC BY 4.0: sayfa kaynağı ve lisansı belirtir. Açıklamalar listeden olduğu gibi (İngilizce) alınır.
Kişisel veri yok; GitHub anahtarı Actions'ın kendi jetonudur (GITHUB_TOKEN), günlüğe yazılmaz.
Kullanım:
  GH_TOKEN=... python3 collector/lab_radar.py
  python3 collector/lab_radar.py --readme README.md --cevrimdisi     (ağsız sınama: meta veri uydurulur)
"""
import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
OUT = os.path.join(KOK, "lab", "radar.json")
LISTE_URL = "https://raw.githubusercontent.com/protontypes/open-sustainable-technology/main/README.md"
LISTE_SAYFA = "https://github.com/protontypes/open-sustainable-technology"
API = "https://api.github.com/repos/"

# Alt kategori (README başlığı) → sayfada görünen ad. Sıra sayfadaki sıradır.
KATEGORILER = [
    ("Building Energy Monitoring", "Bina enerji izleme"),
    ("Photovoltaics and Solar Energy", "Fotovoltaik ve güneş"),
    ("Battery", "Batarya"),
    ("Grid Management and Microgrid", "Şebeke yönetimi ve mikro şebeke"),
    ("Load and Demand Forecasting", "Yük ve talep tahmini"),
    ("Energy Markets", "Enerji piyasaları"),
    ("Energy Data Accessibility and Integration", "Enerji verisine erişim"),
    ("Buildings and Heating", "Binalar ve ısıtma"),
    ("Geothermal Energy", "Jeotermal"),
    ("Mobility and Transportation", "Ulaşım ve elektrikli araç"),
    ("Carbon Intensity and Accounting", "Karbon yoğunluğu ve muhasebesi"),
]
# Laboratuvar'da ya da panelde kullandığımız projeler (GitHub sahip/depo, küçük harf)
KULLANIYORUZ = {
    "pvlib/pvlib-python": "Panel: GES beklenen üretim",
    "opendsm/opendsm": "Laboratuvar: referans çizgisi",
    "wouterpeere/ghetool": "Laboratuvar: kuyu boyutlandırma",
    "natlabrockies/geophires-x": "Laboratuvar: jeotermal",
    "natlabrockies/reopt.jl": "Laboratuvar: GES ve batarya",
    "ouranosinc/xclim": "Laboratuvar: iklim göstergeleri",
}
HAREKET_GUN = 30          # son güncellemesi bu kadar gün içinde olan proje "hareketli"
ESKI_GUN = 730            # 2 yıldır güncellenmeyen proje "durgun"

SATIR = re.compile(r"^- \[(?P<ad>[^\]]+)\]\((?P<url>[^)\s]+)\)(?P<ek>[^-]*?)\s+-\s+(?P<acik>.+)$")
GH = re.compile(r"^https?://github\.com/([^/\s]+)/([^/\s#?]+)", re.I)


def liste_oku(metin):
    """README → [{kategori, ad, url, aciklama, depo}] yalnız seçili alt kategoriler."""
    secili = {k for k, _ in KATEGORILER}
    alt, out, gorulen = None, [], set()
    for ham in metin.splitlines():
        s = ham.rstrip()
        if s.startswith("## "):
            alt = None
        elif s.startswith("### "):
            alt = s[4:].strip()
        elif alt in secili and s.startswith("- ["):
            m = SATIR.match(s)
            if not m:
                continue
            url = m["url"].rstrip("/")
            g = GH.match(url)
            depo = f"{g[1]}/{g[2]}".removesuffix(".git").lower() if g else None
            anahtar = (alt, depo or url.lower())
            if anahtar in gorulen:
                continue
            gorulen.add(anahtar)
            acik = re.sub(r"\s+", " ", m["acik"]).strip()
            out.append({"kategori": alt, "ad": m["ad"].strip(), "url": url, "aciklama": acik[:240], "depo": depo})
    return out


def gh_meta(depo, oturum, jeton):
    basl = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "gesizleme-lab-radar"}
    if jeton:
        basl["Authorization"] = f"Bearer {jeton}"
    for deneme in range(3):
        r = oturum.get(API + depo, headers=basl, timeout=30)
        if r.status_code == 200:
            j = r.json()
            lis = (j.get("license") or {}).get("spdx_id")
            return {"yildiz": j.get("stargazers_count"), "guncelleme": j.get("pushed_at"),
                    "lisans": None if lis in (None, "NOASSERTION") else lis, "arsiv": bool(j.get("archived")),
                    "dil": j.get("language"), "tam_ad": (j.get("full_name") or depo).lower()}
        if r.status_code == 404:
            return {"bulunamadi": True}
        if r.status_code in (403, 429):
            kalan = r.headers.get("x-ratelimit-remaining")
            bekle = int(r.headers.get("retry-after") or 0) or (60 if kalan == "0" else 10)
            print(f"  GitHub sınırı ({r.status_code}); {bekle} sn bekleniyor", flush=True)
            time.sleep(min(bekle, 120))
            continue
        time.sleep(3)
    return {"hata": True}


def sahte_meta(depo):
    """Ağsız sınama için kararlı sahte değerler."""
    h = sum(map(ord, depo))
    return {"yildiz": h % 5000, "guncelleme": (datetime(2026, 12, 31, tzinfo=timezone.utc) - timedelta(days=h % 900)).isoformat(),
            "lisans": ["MIT", "BSD-3-Clause", "Apache-2.0", None][h % 4], "arsiv": h % 17 == 0, "dil": "Python", "tam_ad": depo}


def zenginlestir(projeler, cevrimdisi=False):
    jeton = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    oturum = None
    if not cevrimdisi:
        import requests
        oturum = requests.Session()
    onbellek = {}
    for i, p in enumerate(projeler):
        if not p["depo"]:
            continue
        if p["depo"] not in onbellek:
            onbellek[p["depo"]] = sahte_meta(p["depo"]) if cevrimdisi else gh_meta(p["depo"], oturum, jeton)
        p.update(onbellek[p["depo"]])
        if (i + 1) % 100 == 0:
            print(f"  {i + 1}/{len(projeler)}", flush=True)
    return projeler


def karsilastir(projeler, onceki, simdi):
    eski = {(o["kategori"], o.get("depo") or o["url"].lower()): o for o in (onceki or {}).get("projeler", [])}
    ilk = onceki is None
    for p in projeler:
        o = eski.get((p["kategori"], p.get("depo") or p["url"].lower()))
        p["yeni"] = (not ilk) and o is None
        p["ilk_gorulme"] = (o or {}).get("ilk_gorulme") or simdi[:10]
        p["yildiz_artis"] = (p["yildiz"] - o["yildiz"]) if o and p.get("yildiz") is not None and o.get("yildiz") is not None else None
        g = p.get("guncelleme")
        gun = (datetime.fromisoformat(simdi.replace("Z", "+00:00")) - datetime.fromisoformat(g.replace("Z", "+00:00"))).days if g else None
        p["gun_once"] = gun
        p["hareketli"] = gun is not None and gun <= HAREKET_GUN and not p.get("arsiv")
        p["durgun"] = bool(p.get("arsiv")) or (gun is not None and gun > ESKI_GUN)
        k = KULLANIYORUZ.get((p.get("tam_ad") or p.get("depo") or ""), KULLANIYORUZ.get(p.get("depo") or ""))
        if k:
            p["kullaniyoruz"] = k
    return projeler


def main(argv=None):
    a = argparse.ArgumentParser()
    a.add_argument("--readme", help="liste dosyası (verilmezse GitHub'dan çekilir)")
    a.add_argument("--cevrimdisi", action="store_true")
    a.add_argument("--cikti", default=OUT)
    a = a.parse_args(argv)
    if a.readme:
        metin = open(a.readme, encoding="utf-8").read()
    else:
        import requests
        r = requests.get(LISTE_URL, timeout=60)
        r.raise_for_status()
        metin = r.text
    projeler = liste_oku(metin)
    if len(projeler) < 50:
        raise SystemExit(f"Listeden yalnız {len(projeler)} proje okundu; README biçimi değişmiş olabilir")
    print(f"Listeden {len(projeler)} proje ({sum(1 for p in projeler if p['depo'])} GitHub'da)", flush=True)
    zenginlestir(projeler, a.cevrimdisi)
    onceki = None
    if os.path.exists(a.cikti):
        try:
            onceki = json.load(open(a.cikti, encoding="utf-8"))
        except ValueError:
            onceki = None
    simdi = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    karsilastir(projeler, onceki, simdi)
    ad = dict(KATEGORILER)
    cikti = {
        "guncelleme": simdi,
        "onceki_guncelleme": (onceki or {}).get("guncelleme"),
        "kaynak": {"ad": "protontypes/open-sustainable-technology", "adres": LISTE_SAYFA, "lisans": "CC BY 4.0",
                   "meta": "GitHub REST API"},
        "esik": {"hareket_gun": HAREKET_GUN, "eski_gun": ESKI_GUN},
        "kategoriler": [{"anahtar": k, "ad": ad[k], "sayi": sum(1 for p in projeler if p["kategori"] == k)} for k, _ in KATEGORILER],
        "projeler": [{k: p.get(k) for k in ("kategori", "ad", "url", "aciklama", "depo", "yildiz", "guncelleme", "lisans", "arsiv",
                                            "dil", "yeni", "ilk_gorulme", "yildiz_artis", "gun_once", "hareketli", "durgun",
                                            "kullaniyoruz", "bulunamadi") if p.get(k) is not None} for p in projeler],
    }
    os.makedirs(os.path.dirname(a.cikti), exist_ok=True)
    with open(a.cikti, "w", encoding="utf-8") as f:
        json.dump(cikti, f, ensure_ascii=False, indent=0)
    y = sum(1 for p in projeler if p.get("yeni"))
    h = sum(1 for p in projeler if p.get("hareketli"))
    e = sum(1 for p in projeler if p.get("hata") or p.get("bulunamadi"))
    print(f"Yazıldı: {len(projeler)} proje, {h} hareketli, {y} yeni, {e} okunamadı", flush=True)


if __name__ == "__main__":
    main()
