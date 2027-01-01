# Açık kaynak radarı — 1.1.2027, kullanıcı isteği (araştırma thread'inde "evet"), taslak

- Tarama: `collector/lab_radar.py`, iş akışı `lab-radar.yml` ("Laboratuvar: Açık Kaynak Radarı"; elle, her ayın 5'i, betik main'de değişince; PR'da sınama çalıştırması, sonucu kaydetmez), çıktı `data/lab/radar.json` (bot), sayfa `laboratuvar/acik-kaynak-radari.js` (kimlik `radar`).
- Liste: protontypes/open-sustainable-technology README'si (CC BY 4.0 — sayfada kaynak ve lisans yazılı kalmalı). Seçili 11 alt kategori betikteki `KATEGORILER`de (~460 proje). Satır biçimi `- [ad](adres) - açıklama`; okunan proje 50'nin altına düşerse iş akışı durur (README biçimi değişmiş demektir).
- Meta veri GitHub REST API'den (iş akışının kendi jetonu, ~430 istek). ecosyste.ms OST API'si (`ost.ecosyste.ms/api/v1/projects?reviewed=true&per_page=…`) de aynı veriyi veriyor ama her projeyle README metni de geliyor (ağır); doğrudan GitHub daha az bağımlılık.
- Karşılaştırma: önceki `radar.json` ile (kategori + depo anahtarı) → `yeni`, `yildiz_artis`, `ilk_gorulme`. İlk taramada "yeni" yok. Hareketli = son 30 günde pushed_at, durgun = arşivlenmiş ya da 2 yıldan eski.
- "Kullanıyoruz" işareti betikteki `KULLANIYORUZ` sözlüğünde (yeni araç eklenince buraya da satır).
- Sınama (ağsız, sahte meta veri): `git clone --depth 1 https://github.com/protontypes/open-sustainable-technology /tmp/ost && python3 collector/lab_radar.py --readme /tmp/ost/README.md --cevrimdisi --cikti /tmp/radar.json && node scripts/lab_radar_sayfa_test.js /tmp/radar.json`.
- `laboratuvar.js` ARACLAR listesine bu PR'da hem `radar` hem sıradaki `tahmin` (statsforecast) satırı eklendi; iki PR aynı satırda çakışmasın diye.
