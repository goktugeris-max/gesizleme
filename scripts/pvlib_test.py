"""collector/pvlib_beklenen.py sınaması: python3 scripts/pvlib_test.py  (pvlib ve pandas kurulu olmalı)

Ağa çıkmaz: Open-Meteo yanıtı yerine pvlib açık gökyüzü (Ineichen) ışınımından üretilen SENTETİK veri kullanılır.
Gerçek santral üretimi ya da gerçek hava verisi içermez.
"""
import os
import sys
import tempfile
from datetime import date

import pandas as pd
import pvlib

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "collector"))
import pvlib_beklenen as pb  # noqa: E402

LAT, LON = 38.60, 27.00   # Menemen civarı (yaklaşık), yalnız sınama için


def sentetik(lat, lon, bas, son, bulut=1.0):
    """Open-Meteo biçiminde saatlik yanıt: zaman = saat başı (yerel), değer = o saatin ortalaması."""
    saat = pd.date_range(f"{bas} 00:00", f"{son} 23:00", freq="h", tz=pb.TZ)
    orta = saat + pd.Timedelta(minutes=30)
    k = pvlib.location.Location(lat, lon, tz=pb.TZ, altitude=20)
    cs = k.get_clearsky(orta, model="ineichen")
    return {
        "elevation": 20.0,
        "hourly": {
            "time": [t.strftime("%Y-%m-%dT%H:%M") for t in saat],
            "shortwave_radiation": list(cs["ghi"].values * bulut),
            "direct_normal_irradiance": list(cs["dni"].values * bulut),
            "diffuse_radiation": list(cs["dhi"].values * bulut),
            "temperature_2m": [15.0] * len(saat),
            "wind_speed_10m": [2.0] * len(saat),
        },
    }


def model(bas, son, egim=30, yon=0, kwp=100.0, bulut=1.0, kwac=None):
    js = sentetik(LAT, LON, bas, son, bulut)
    return pb.model_saatlik(pb.json_to_df(js), LAT, LON, js["elevation"], egim, yon, kwp, kwac)


# 1) Ad eşleme (index.html norm ile aynı kurallar)
assert pb.tr_norm("Bornova havuz Ges") == pb.tr_norm("bornova havuz ges") == "bornovahavuz"
assert pb.tr_norm("BERGAMA İTFAİYE") == pb.tr_norm("Bergama İtfaiye") == "bergamaitfaiye"
assert pb.tr_norm("ÇAYBAŞI") == "çaybaşı"
assert pb.tr_norm("ibbseyrekges") == "ibbseyrekges"          # bitişik 'ges' sözcük sayılmaz (JS \bges\b ile aynı)

# 2) Yıllık açık gökyüzü özgül üretimi makul aralıkta (gerçek iklimde bulut nedeniyle daha düşük olur)
yil = model("2025-01-01", "2025-12-31")
ozgul = yil["e"].sum() / 100
assert 1700 < ozgul < 2500, ozgul
aylar = pb.aylara_topla(yil)
assert sorted(aylar) == [(2025, a) for a in range(1, 13)], sorted(aylar)
assert abs(sum(v[0] for v in aylar.values()) - yil["e"].sum()) < 1
assert aylar[(2025, 7)][0] > aylar[(2025, 12)][0] * 1.5        # yaz > kış
for a in (1, 7):
    pr = aylar[(2025, a)][0] / (100 * aylar[(2025, a)][1])
    assert 0.70 < pr < 0.92, (a, pr)                             # klasik PR olağan aralıkta

# 3) Yön, kurulu güç ve bulut etkisi
dogu = model("2025-06-01", "2025-06-30", yon=-90)["e"].sum()
guney = model("2025-06-01", "2025-06-30")["e"].sum()
assert dogu < guney
iki_kat = model("2025-06-01", "2025-06-30", kwp=200)["e"].sum()
assert abs(iki_kat / guney - 2) < 0.02                           # invertör kırpması yok denecek kadar az
bulutlu = model("2025-06-01", "2025-06-30", bulut=0.5)["e"].sum()
assert 0.4 < bulutlu / guney < 0.6

# 4) Gün içi kısmi beklenen
gun = model("2025-06-20", "2025-06-21")
tum = pb.gun_kadar(gun, pd.Timestamp("2025-06-20 23:59", tz=pb.TZ))
ogle = pb.gun_kadar(gun, pd.Timestamp("2025-06-20 13:00", tz=pb.TZ))
aksam = pb.gun_kadar(gun, pd.Timestamp("2025-06-20 20:07", tz=pb.TZ))
assert 0.35 < ogle / tum < 0.65, ogle / tum
assert 0.97 < aksam / tum <= 1.0, aksam / tum
ara = pb.gun_kadar(gun, pd.Timestamp("2025-06-20 12:30", tz=pb.TZ))
assert pb.gun_kadar(gun, pd.Timestamp("2025-06-20 12:00", tz=pb.TZ)) < ara < ogle

# 5) Aylık güncelleme: artımlı, parametre değişince yeniden hesap
cagri = []


def sahte_arsiv(lat, lon, bas, son):
    cagri.append((bas, son))
    return sentetik(lat, lon, bas.isoformat(), son.isoformat(), bulut=0.8)


perf = {"santraller": [
    {"id": "a", "kw": 50, "aktivasyon": "2025-03-10", "aylik": {}, "canli": {"portal": "SMA", "ad": "Santral A Ges"}},
    {"id": "gizli", "kw": 20, "aktivasyon": "2025-01-01", "aylik": {}},
    {"id": "konumsuz", "kw": 10, "aktivasyon": "2025-01-01", "aylik": {}},
]}
konum = {"a": {"lat": LAT, "lon": LON}, "gizli": {"ilce": "Çiğli", "gizli": True}}
liste = pb.santraller(perf, konum)
assert [s["id"] for s in liste] == ["a", "gizli"]
assert liste[0]["yil0"] == max(2025, pb.ILK_YIL)
veri = {}
n, durdu = pb.aylik_guncelle(veri, liste, date(2026, 2, 10), cek=sahte_arsiv, bekle=False)
assert not durdu and n == 2 * 13, n                             # Oca 2025–Oca 2026, iki santral
assert veri["aylik"]["a"]["2026"]["e"][0] is not None and veri["aylik"]["a"]["2026"]["e"][1] is None
ilk = len(cagri)
n, _ = pb.aylik_guncelle(veri, liste, date(2026, 2, 10), cek=sahte_arsiv, bekle=False)
assert n == 0 and len(cagri) == ilk                              # yeni ay yok → istek yok
n, _ = pb.aylik_guncelle(veri, liste, date(2026, 3, 10), cek=sahte_arsiv, bekle=False)
assert n == 2 and len(cagri) == ilk + 2                          # Şubat eklendi
konum["a"]["egim"] = 15
liste = pb.santraller(perf, konum)
n, _ = pb.aylik_guncelle(veri, liste, date(2026, 3, 10), cek=sahte_arsiv, bekle=False)
assert n == 14 and veri["parametre"]["a"]["egim"] == 15          # eğim değişti: A'nın tüm ayları yeniden

# 5b) AC gücü (kwac): çıkış AC sınırında kırpılır, girilmezse eski davranış, girilince santral yeniden hesaplanır
m_ac = model("2026-04-10", "2026-04-12", kwp=130.0, kwac=100.0)
assert m_ac["e"].max() <= 100.0 + 1e-6, m_ac["e"].max()                  # saatlik AC en çok 100 kWh
assert m_ac["e"].sum() > 0
assert pb.invertor_pdc0(130.0) == 130.0 * 1000 / pb.DC_AC                 # kwac yok: eski davranış
assert abs(pb.invertor_pdc0(130.0, 100.0) - 100.0 * 1000 / pb.ETA_INV) < 1e-9
assert "kwac" not in veri["parametre"]["a"]                               # girilmeyen santralde anahtar yok
konum["a"]["kwac"] = 40
liste = pb.santraller(perf, konum)
assert liste[0]["kwac"] == 40.0 and liste[1]["kwac"] is None
n, _ = pb.aylik_guncelle(veri, liste, date(2026, 3, 10), cek=sahte_arsiv, bekle=False)
assert n == 14 and veri["parametre"]["a"]["kwac"] == 40.0                # AC eklendi: A yeniden, diğeri değil
del konum["a"]["kwac"]
liste = pb.santraller(perf, konum)

# 6) Günlük güncelleme: canlı okumaya kadar beklenen
def sahte_tahmin(lat, lon):
    return sentetik(lat, lon, "2026-06-19", "2026-06-21", bulut=0.9)


durum = {"kaynaklar": {"SMA": {"ok": True}}, "santraller": [
    {"kaynak": "SMA", "ad": "santral a", "bugun_kwh": 180.0, "zaman": "2026-06-20T17:07:00+00:00"}]}
pb.gunluk_guncelle(veri, liste, durum, cek=sahte_tahmin, bugun=date(2026, 6, 20))
k = veri["gunluk"]["a"]
assert len(k) == 1 and k[0]["t"] == "2026-06-20" and k[0]["saat"] == "20:07" and k[0]["g"] == 180.0
assert 150 < k[0]["b"] < 400, k[0]                             # 50 kWp, haziran, hafif bulut
durum["santraller"][0]["bugun_kwh"] = 190.0
pb.gunluk_guncelle(veri, liste, durum, cek=sahte_tahmin, bugun=date(2026, 6, 20))
assert len(veri["gunluk"]["a"]) == 1 and veri["gunluk"]["a"][0]["g"] == 190.0   # aynı gün üzerine yazılır
durum["santraller"][0]["zaman"] = "2026-06-20T08:00:00+00:00"                 # 11:00: gün yarım
assert pb.gunluk_guncelle(veri, liste, durum, cek=sahte_tahmin, bugun=date(2026, 6, 20)) == 0
durum["santraller"][0]["zaman"] = "2026-06-20T17:07:00+00:00"
durum["kaynaklar"]["SMA"]["ok"] = False                                        # portal hatası: kayıt yok
assert pb.gunluk_guncelle(veri, liste, durum, cek=sahte_tahmin, bugun=date(2026, 6, 20)) == 0
durum["kaynaklar"]["SMA"]["ok"] = True
assert pb.gunluk_guncelle(veri, liste, durum, cek=sahte_tahmin, bugun=date(2026, 6, 25)) == 0   # eski okuma

# 7) Kayıt biçimi
with tempfile.TemporaryDirectory() as d:
    yol = os.path.join(d, "pvlib.json")
    pb.kaydet(veri, yol)
    import json
    j = json.load(open(yol, encoding="utf-8"))
    assert j["esik_varsayilan"] == 0.70 and j["model"]["surum"] == pb.MODEL_SURUM
    assert set(j) >= {"aylik", "gunluk", "parametre", "model", "kaynak", "guncelleme"}

print(f"pvlib_beklenen: tüm sınamalar geçti (açık gökyüzü özgül üretim {ozgul:.0f} kWh/kWp, sistem kaybı %{pb.KAYIP_YUZDE})")
