#!/usr/bin/env python3
"""Laboratuvar aracını depoya HİÇBİR ŞEY yazmadan dener: hesap → geçici klasör → sayfa duman testi.

Kullanım: python3 scripts/lab_dene.py <kimlik>        (ör. referans, tahmin, radar ya da yeni kurduğunuz araç)
          python3 scripts/lab_dene.py --hepsi          (kurulu tüm araçları sırayla dener)
Adımlar: (1) collector/lab_<kimlik>.py LAB_CIKTI_DIZIN=<geçici> ile çalışır, (2) üretilen JSON'u
scripts/lab_<kimlik>_sayfa_test.js okur, (3) node --check ile laboratuvar/*.js sözdizimi denetlenir.
Not: eski araçların betikleri çıktıyı kendi yoluna yazar; onlarda sonuç data/lab/ altında değişirse
`git checkout data/lab` ile geri alın (betik uyarır). Hesap kütüphaneleri (statsforecast, opendsm…) yerelde kurulu olmalıdır;
yoksa adım "atlandı" diye bildirilir, sayfa testi mevcut data/lab/<dosya>.json ile yine çalışır.
"""
import glob
import os
import subprocess
import sys
import tempfile

KOK = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
# Eski araçlarda sonuç dosyası adı kimlikten farklı
DOSYA = {"referans": "referans_cizgisi", "tahmin": "tahmin", "radar": "radar", "iklim": "iklim_gostergeleri",
         "ghetool": "kuyu_boyutlandirma", "geophires": "jeotermal", "reopt": "mikro_sebeke"}
BETIK = {"iklim": "iklim", "ghetool": "kuyu", "referans": "referans_cizgisi", "geophires": "jeotermal"}   # betik adı kimlikten farklı
ACTIONS = {"reopt"}                 # hesabı yalnız Actions'ta çalışır (Julia)
SAYFA_TEST = {"referans": "lab_sayfa_test.js", "ghetool": "lab_kuyu_sayfa_test.js", "geophires": "lab_jeotermal_sayfa_test.js",
              "reopt": "lab_mikro_sebeke_sayfa_test.js"}


def calistir(komut, **kw):
    return subprocess.run(komut, cwd=KOK, capture_output=True, text=True, **kw)


def dene(kimlik):
    print(f"== {kimlik}")
    ad = DOSYA.get(kimlik, kimlik)
    py = os.path.join(KOK, "collector", f"lab_{BETIK.get(kimlik, kimlik)}.py")
    test = os.path.join(KOK, "scripts", SAYFA_TEST.get(kimlik, f"lab_{kimlik}_sayfa_test.js"))
    if not os.path.exists(test):
        print(f"   sayfa testi yok: {os.path.relpath(test, KOK)}")
        return False
    with tempfile.TemporaryDirectory() as gecici:
        sonuc = os.path.join(gecici, f"{ad}.json")
        if kimlik == "tesisler":     # hesabı yok: listeyi denetle, sayfayı listeyle dene
            r = calistir([sys.executable, os.path.join(KOK, "collector", "lab_ortak.py")])
            print("   liste:", "tamam" if r.returncode == 0 else r.stderr.strip().splitlines()[-1])
            s = calistir(["node", test, os.path.join(KOK, "data", "lab_tesisler.json")])
            print("   sayfa:", (s.stdout.strip() or s.stderr.strip()).splitlines()[-1])
            return r.returncode == 0 and s.returncode == 0
        yeni = kimlik not in ACTIONS and os.path.exists(os.path.join(KOK, "collector", "lab_ortak.py")) and "lab_ortak" in open(py, encoding="utf-8").read() if os.path.exists(py) else False
        if yeni:
            print("   hesaplanıyor…", flush=True)
            r = calistir([sys.executable, py], env={**os.environ, "LAB_CIKTI_DIZIN": gecici})
            eksik = "ModuleNotFoundError" in r.stderr
        if yeni and eksik:
            print("   kütüphane kurulu değil:", r.stderr.strip().splitlines()[-1])
            yeni = False
        if yeni:
            print("   hesap:", "tamam" if r.returncode == 0 else "BAŞARISIZ")
            if r.returncode:
                print(r.stdout[-600:] + r.stderr[-900:])
                return False
            print("  ", (r.stdout.strip().splitlines() or [""])[-1])
        else:
            mevcut = os.path.join(KOK, "data", "lab", f"{ad}.json")
            if not os.path.exists(mevcut):
                print(f"   sonuç dosyası yok: data/lab/{ad}.json (önce Actions ya da betik çalışmalı)")
                return False
            sonuc = mevcut
            print(f"   hesap ATLANDI (mevcut data/lab/{ad}.json ile sayfa denenir). Yeniden hesap için {os.path.relpath(py, KOK)} elle çalıştırılır.")
        r = calistir(["node", test, sonuc])
        print("   sayfa:", (r.stdout.strip() or r.stderr.strip()).splitlines()[-1])
        return r.returncode == 0


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sozdizimi = 0
    for f in sorted(glob.glob(os.path.join(KOK, "laboratuvar", "*.js"))):
        if calistir(["node", "--check", f]).returncode:
            print("SÖZDİZİMİ HATASI:", os.path.relpath(f, KOK))
            sozdizimi += 1
    print("sözdizimi:", "tamam" if not sozdizimi else f"{sozdizimi} dosyada hata")
    if sys.argv[1] == "--hepsi":   # laboratuvar.js ARACLAR listesindeki kimlikler
        import re
        hedefler = re.findall(r"\{ id: '([a-z0-9_]+)'", open(os.path.join(KOK, "laboratuvar", "laboratuvar.js"), encoding="utf-8").read())
    else:
        hedefler = [sys.argv[1]]
    sonuc = [dene(k) for k in hedefler]   # hepsi çalışsın, ilk hatada durmasın
    tamam = all(sonuc) and not sozdizimi
    sys.exit(0 if tamam else 1)


if __name__ == "__main__":
    main()
