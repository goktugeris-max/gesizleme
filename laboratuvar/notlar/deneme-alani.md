# Laboratuvar deneme alanı (2.1.2027, kullanıcı isteği)

Amaç: panelin gerçek (açık) verisiyle yeni araç denemek; yayındaki siteye ve `data/lab/` sonuçlarına dokunmadan.

1. **Hangi veri var?** `python3 collector/lab_ortak.py` açık veri dosyalarını, boyutunu ve tazeliğini listeler. Şifreli (`*.enc.json`) dosyalar listelenir ama okunmaz.
2. **Yeni araç iskeleti:** `python3 scripts/lab_yeni_arac.py <kimlik> "<Ad>" "<kısa açıklama>"` hesap betiği, sayfa, sayfa testi, not ve iş akışını kurar (örnek olarak PTF son 30 gün ile çalışır; kendi hesabınızla değiştirin). `laboratuvar.js` `ARACLAR` listesine eklenecek satırı ekrana yazar, o dosyaya kendisi dokunmaz.
3. **Deneme:** `python3 scripts/lab_dene.py <kimlik>` hesabı geçici klasöre yazar (depoya yazmaz), sayfa testini çalıştırır ve `laboratuvar/*.js` sözdizimini denetler. `--hepsi` kurulu tüm araçları dener (eski araçlarda mevcut `data/lab/*.json` ile yalnız sayfa denenir).
4. **Yayın:** ayrı dal, PR, birleştirme; sonuç dosyasını Actions üretir (elle commit edilmez). Kütüphane sürümü iş akışında sabitlenir, lisansı nota yazılır.

Tesis listesi için `tesisler.md`. Kurallar: yalnız şifresiz veri; çıktıda kişi, abone, tesisat numarası yok; araç karar için değil fikir içindir.
