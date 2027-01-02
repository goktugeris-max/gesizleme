# Tesisler ve veriler (ortak tesis listesi) — 2.1.2027, kullanıcı isteği

- Liste: `data/lab_tesisler.json` (herkese açık, elle/formla; bot yazmaz). Okuyan ve denetleyen: `collector/lab_ortak.py` `tesisler()`; hatalı kayıt hesabı durdurur, eski sonuç yayında kalır.
- Alanlar: `id, ad, kisa, ilce`; isteğe bağlı `konum` (yoksa ilçe sınırının ortalaması), `gaz[{abone, ad, kullanim}]` (isitma / sicak_su / karma / mutfak; mutfak ısı hesaplarına girmez), `elektrik{etut | yillik_kwh, profil[[DOE türü ya da "Duz", pay]]}`, `ges{kwp, batarya_kwh, batarya_kw}`.
- Sayfa `laboratuvar/tesisler.js`: hangi tesiste ne bağlı, "Tesis ekle" formu. Form dosyanın yeni halini indirtir; kullanıcı GitHub'da `data/` klasörüne yükler. Sayfa veri göndermez.
- Liste `main`'e girince: referans, iklim, jeotermal ve GES/batarya iş akışları başlar; kuyu boyutlandırma referans çizgisi bitince çalışır (tepe yük oradan).
- Hangi araç neyi kullanır: referans, kuyu, iklim etkisi ve jeotermal kıyası = doğalgaz; GES ve batarya = enerji etüdündeki yıllık elektrik + planlanan GES + santrallerin gerçekleşen kWh/kWp ortancası; tahmin = belediye gazı, suyu, GES üretimi, PTF, İzmir ili elektriği.
- Hâlâ varsayım: saatlik tüketim şekli ve fiyatlar (GES/batarya), jeotermal saha değerleri (İzmir Jeotermal A.Ş./MTA gerekir), zemin iletkenliği (TRT gerekir). Gerçek saatlik OSOS verisi şifreli; kullanılacaksa sonuç da şifreli yazılmalı.
- Dalda elle çalıştırılan iş akışı yalnız sınamadır, sonuç kaydetmez. Sınama: `node scripts/lab_tesisler_sayfa_test.js data/lab_tesisler.json`, `python3 scripts/lab_dene.py --hepsi`.
