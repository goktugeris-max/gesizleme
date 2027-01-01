# PTF ve tüketim tahmini (statsforecast) — 1.1.2027, kullanıcı isteği (araştırma thread'inde "evet"), taslak

- Hesap: `collector/lab_tahmin.py` (Nixtla statsforecast 2.1.1, Apache-2.0), iş akışı `lab-tahmin.yml` ("Laboratuvar: PTF ve Tüketim Tahmini (statsforecast)"; elle, her gün 21:20 TSİ, betik main'de değişince; PR'da sınama, sonucu kaydetmez), çıktı `data/lab/tahmin.json` (bot, her gün), sayfa `laboratuvar/tahmin.js` (kimlik `tahmin`). Çalışma ~2,5 dk.
- Seriler (yalnız ŞİFRESİZ veri): saatlik PTF → 48 saat (sezon 24, `ptf.json` yalnız son ~15 günü tutar), günlük ortalama PTF → 14 gün (son 2 yıl, sezon 7), belediyenin aylık toplam doğalgazı → 12 ay (sezon 12). Elektrik tüketimi şifreli olduğu için eklenmedi; eklenirse sonuç da şifreli yazılmalı.
- Yöntemler: AutoETS, AutoARIMA, AutoTheta, SeasonalNaive (+ veri ≥ 3 sezonsa MSTL). Kayan pencere geri testi (`cross_validation`, pencere × ufuk), seçim ortalama mutlak hataya (MAE) göre. MAPE KULLANILMAZ: PTF'de 0 TL saatler var (gündüz güneş, bayram), yüzde hata patlıyor. Göreli sapma = MAE ÷ gerçekleşen ortalaması.
- Tahmin ve %80 aralık 0'a, PTF'de ayrıca geçmiş en yüksek değere (tavan) kırpılır; kırpma olmadan saatlik modeller negatif fiyat veriyordu.
- İlk yerel hesap (1.1.2027, yılbaşı tatili verinin sonunda): saatlik PTF MSTL sapma ~%40; günlük PTF ETS ~%13; doğalgaz ETS ~%15. Tatil, hava, kur bilinmiyor; tatil sonrası günlük tahmin düşük kalabilir.
- Sınama: `python3 collector/lab_tahmin.py && node scripts/lab_tahmin_sayfa_test.js data/lab/tahmin.json` (çıktıyı commit etmeyin).
- `laboratuvar.js` ARACLAR satırı ve `lab.css` rozet/süzgeç stilleri radar PR'ındakiyle AYNI (iki PR hangi sırayla birleşirse birleşsin çakışmasın diye).
