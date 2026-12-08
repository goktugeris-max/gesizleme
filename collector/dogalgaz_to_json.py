#!/usr/bin/env python3
"""Kurumun doğalgaz tüketim çizelgesinden (İklim Değişikliği ve Sıfır Atık Dairesi Başkanlığı) ŞİFRELİ data/dogalgaz.enc.json üretir.

Kullanım:
  ELEKTRIK_PAROLA="..." python3 collector/dogalgaz_to_json.py "<Dogalgaz_Tuketim_Cizelgesi.xlsx>"   (parola Elektrik/ISO ile aynı, ≥12 karakter)
  python3 collector/dogalgaz_to_json.py "<xlsx>" --acik               (ŞİFRESİZ data/dogalgaz.json; HERKESE AÇIK depoda herkes görür)
  python3 collector/dogalgaz_to_json.py "<xlsx>" --kontrol            (şifrelemeden yalnızca okur, özet yazar; dosya üretmez)
  ... --abone-bilgi "<Abone_Bilgileri.xlsx>"                            (gaz dağıtım şirketinin abone listesi: bina adı + sözleşme durumu eklenir)
  python3 collector/dogalgaz_to_json.py "<xlsx>" --duz <yol.json>     (TEST: düz metin JSON; depo DIŞINA yazın)

Excel düzeni: her yıl bir sayfa ("2022".."2026"); 5. satır başlık, 6. satırdan itibaren abone satırları;
sütunlar: No, Bina Adı, Hesap no, İlçe, Mahalle, Sokak, Dış kapı, İç kapı, sonra 12 ay × (m3, TL).
Yalnızca m3 alınır. Herkese açık depoya GİRMEZ (şifreli): hesap no, mahalle, sokak, kapı no ve TL tutarları YAZILMAZ.
Abone kimliği = hesap numarasının SHA-256 özetinin ilk 8 hanesi (yıllar arası eşleştirme için).
"""
import base64
import getpass
import hashlib
import json
import os
import re
import sys
from datetime import datetime

import openpyxl

OUT_PATH = os.path.join(os.path.dirname(__file__), "..", "data", "dogalgaz.enc.json")
PBKDF2_TUR = 600000
HASSAS = re.compile(r"sığınma|siginma|konukevi|kadın konuk|sığınak", re.I)   # hassas tesis adları herkese açık dosyada gizlenir
GENEL_AD = re.compile(r"^(T\.?C\.?\s*)?İZMİR\s*(B\.|BÜYÜK\s*)?\s*ŞEHİR\s*BEL(EDİYE(Sİ)?|\.)?(\s*BAŞKANLIĞI)?\.?$", re.I)


def sayi(x):
    if isinstance(x, (int, float)) and not isinstance(x, bool):
        return float(x)
    return None  # '-', boş, metin: veri yok


def temiz(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def sifrele(veri, parola):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

    salt, iv = os.urandom(16), os.urandom(12)
    anahtar = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=PBKDF2_TUR).derive(parola.encode("utf-8"))
    sifreli = AESGCM(anahtar).encrypt(iv, json.dumps(veri, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), None)
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return {"v": 1, "iter": PBKDF2_TUR, "salt": b64(salt), "iv": b64(iv), "data": b64(sifreli)}


def turkce_baslik(ad):
    ad = re.sub(r"\s+", " ", ad).strip()
    if not ad.isupper():
        return ad
    def kelime(w):
        w = w.replace("İ", "i").replace("I", "ı").lower()
        return {"i": "İ", "ı": "I"}.get(w[:1], w[:1].upper()) + w[1:]
    return " ".join("-".join(kelime(x) for x in w.split("-")) for w in ad.split(" "))


def abone_bilgisi(yol):
    """Abone_Bilgileri.xlsx -> {kimlik: {bina, durum, bitis, sektor}}. Eşleşme: 'Hesap No' (hesap no SHA-256 kimliği).
    Aynı hesapta birden çok sözleşme satırı olabilir (eski kapatılmış + yeni etkin): etkin olan, yoksa en geç tarihli seçilir.
    ALINMAZ: TCKN/VKN, telefon, adres (mahalle/cadde/kapı), sayaç/tesisat/abone numaraları, abone unvanı.
    Yalnız bina adı ('Site Apartman'), sözleşme durumu, kapanış ayı ve sektör alt tipi."""
    ws = openpyxl.load_workbook(yol, data_only=True).active
    satirlar = list(ws.iter_rows(values_only=True))
    bas = [str(c or "").strip() for c in satirlar[0]]
    ix = {a: i for i, a in enumerate(bas)}
    hesap_i, bina_i, durum_i, bit_i, basl_i, sek_i = ix["Hesap No"], ix["Site Apartman"], ix["Hizmet Anlaşması Durum"], ix["Hizmet Anlaşması Bitis Tarihi"], ix["Hizmet Anlaşması Baslangic Tarihi"], ix["Sektör Alt Tipi"]
    DURUM = {"etkin": "etkin", "kapatıldı": "kapali", "iptal edildi": "iptal"}
    secim = {}
    for r in satirlar[1:]:
        if r[hesap_i] in (None, ""):
            continue
        kimlik = hashlib.sha256(("izbb-dg1|" + str(r[hesap_i]).strip()).encode()).hexdigest()[:8]
        durum = DURUM.get(str(r[durum_i] or "").strip().lower().replace("İ", "i"), "diger")
        sira = (durum == "etkin", str(r[basl_i] or ""))
        if kimlik not in secim or sira > secim[kimlik][0]:
            secim[kimlik] = (sira, r)
    out = {}
    for kimlik, (_, r) in secim.items():
        parcalar = [p.strip() for p in str(r[bina_i] or "").split(",") if p.strip() and not p.strip().isdigit() and p.strip() != "---"]
        bina = turkce_baslik(" ".join(parcalar))
        if HASSAS.search(bina):
            bina = "Gizli tesis"
        durum = DURUM.get(str(r[durum_i] or "").strip().lower().replace("İ", "i"), "diger")
        bit = r[bit_i]
        out[kimlik] = {"bina": bina, "durum": durum, "bitis": bit.strftime("%Y-%m") if hasattr(bit, "strftime") and durum != "etkin" else "", "sektor": str(r[sek_i] or "").strip()}
    return out


def zenginlestir(c, bilgi):
    n = 0
    for a in c["aboneler"]:
        b = bilgi.get(a["id"])
        if not b:
            continue
        n += 1
        a["durum"], a["bitis"], a["sektor"] = b["durum"], b["bitis"], b["sektor"]
        if b["bina"]:
            a["bina"] = b["bina"]
    print(f"abone bilgisi: {n}/{len(c['aboneler'])} abone eşleşti; durum dağılımı:", {d: sum(1 for a in c['aboneler'] if a.get('durum') == d) for d in ("etkin", "kapali", "iptal")})


def mevcuttan_koru(c):
    """--abone-bilgi verilmediyse mevcut data/dogalgaz.json'daki durum/bitis/sektor/bina alanlarını kimliğe göre taşır
    (yeni çizelge geldiğinde abone bilgi listesi yeniden istenmesin)."""
    yol = os.path.join(os.path.dirname(OUT_PATH), "dogalgaz.json")
    try:
        with open(yol, encoding="utf-8") as f:
            eski = {a["id"]: a for a in json.load(f).get("aboneler", [])}
    except (OSError, ValueError):
        return
    n = 0
    for a in c["aboneler"]:
        e = eski.get(a["id"])
        if not e or "durum" not in e:
            continue
        n += 1
        for k in ("durum", "bitis", "sektor"):
            if k in e:
                a[k] = e[k]
        if e.get("bina"):
            a["bina"] = e["bina"]
    print(f"abone bilgisi mevcut dosyadan korundu: {n}/{len(c['aboneler'])} abone")


def oku(yol):
    wb = openpyxl.load_workbook(yol, data_only=True)
    aboneler, m3, notlar = {}, {}, []
    for ws in wb.worksheets:
        if not ws.title.strip().isdigit():
            continue
        yil = ws.title.strip()
        m3[yil] = {}
        for r in ws.iter_rows(min_row=6, values_only=True):
            if not r or r[2] in (None, ""):
                continue
            hesap = str(r[2]).strip()
            kimlik = hashlib.sha256(("izbb-dg1|" + hesap).encode()).hexdigest()[:8]
            ad, ilce, ic = temiz(r[1]), temiz(r[3]), temiz(r[7])
            if HASSAS.search(ad):
                ad, ic = "Gizli tesis", ""
            ilce = ilce.replace("I", "ı").replace("İ", "i").lower().replace("i̇", "i").title() if ilce else ""
            aboneler[kimlik] = {"id": kimlik, "no": r[0], "ad": ad, "ilce": ilce, "ic": "" if ic == "-" else ic, "genel": bool(GENEL_AD.match(ad))}
            aylar = [sayi(r[8 + 2 * i]) if len(r) > 8 + 2 * i else None for i in range(12)]
            if kimlik in m3[yil]:
                notlar.append(f"{yil}: aynı hesap iki satırda (No {r[0]}); değerler toplandı")
                eski = m3[yil][kimlik]
                aylar = [None if a is None and b is None else (a or 0) + (b or 0) for a, b in zip(eski, aylar)]
            for i, v in enumerate(aylar):
                if v is not None and v < 0:
                    notlar.append(f"{yil}-{i + 1:02d}: negatif m3 ({v}) abone {kimlik} → 0 alındı")
                    aylar[i] = 0.0
            m3[yil][kimlik] = aylar
    yillar = sorted(m3)
    son_yil = yillar[-1]
    aktif = [k for k, v in m3[son_yil].items() if any(x for x in v if x)]
    son_ay = 0
    for i in range(12):
        dolu = sum(1 for k in aktif if m3[son_yil][k][i] is not None)
        if aktif and dolu >= 0.5 * len(aktif):
            son_ay = i + 1
    return {
        "olusturma": datetime.now().strftime("%Y-%m-%d"),
        "son_donem": {"yil": int(son_yil), "ay": son_ay},
        "yillar": [int(y) for y in yillar],
        "aboneler": sorted(aboneler.values(), key=lambda a: (a["no"] is None, a["no"])),
        "m3": m3,
        "veri_notlari": notlar,
    }


def ozet(c):
    print(f"{len(c['aboneler'])} abone, yıllar {c['yillar']}, son dönem {c['son_donem']['yil']}-{c['son_donem']['ay']:02d}, {sum(1 for a in c['aboneler'] if a['genel'])} abone genel (isimsiz) adlı")
    for y in c["yillar"]:
        d = c["m3"][str(y)]
        yt = sum(sum(v for v in s if v) for s in d.values())
        h1 = sum(sum(v for v in s[:6] if v) for s in d.values())
        print(f"  {y}: yıllık {yt:,.0f} m3 • ilk 6 ay {h1:,.0f} m3 • satır {len(d)}")
    for n in c["veri_notlari"][:20]:
        print("  NOT:", n)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 1
    c = oku(args[0])
    if "--abone-bilgi" in sys.argv:
        zenginlestir(c, abone_bilgisi(sys.argv[sys.argv.index("--abone-bilgi") + 1]))
    else:
        mevcuttan_koru(c)
    ozet(c)
    if "--kontrol" in sys.argv:
        return 0
    if "--acik" in sys.argv:
        yol = os.path.join(os.path.dirname(OUT_PATH), "dogalgaz.json")
        with open(yol, "w", encoding="utf-8") as f:
            json.dump(c, f, ensure_ascii=False, separators=(",", ":"))
        print("ŞİFRESİZ yazıldı (herkese açık):", os.path.abspath(yol))
        return 0
    if "--duz" in sys.argv:
        yol = sys.argv[sys.argv.index("--duz") + 1]
        with open(yol, "w", encoding="utf-8") as f:
            json.dump(c, f, ensure_ascii=False, separators=(",", ":"))
        print("DÜZ METİN yazıldı (depoya EKLEMEYİN):", yol)
        return 0
    parola = os.environ.get("ELEKTRIK_PAROLA") or getpass.getpass("Doğalgaz verisi için parola (Elektrik/ISO ile aynı): ")
    if len(parola) < 12:
        print("Parola en az 12 karakter olmalı.")
        return 1
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(sifrele(c, parola), f, separators=(",", ":"))
    print("->", os.path.abspath(OUT_PATH))
    return 0


if __name__ == "__main__":
    sys.exit(main())
