# GDZ ARİL OSOS verisi → gesizleme

Durum: 11.12.2026. Birinci adım (ARİL Excel'ini yükleme aracı) hazır; otomatik çekme (ikinci adım) tasarım aşamasında, kurulmadı.

## ARİL portalında ne var (11.12.2026'da kullanıcının açtığı oturumda yalnız okunarak görüldü)

- Adres: `arilportal.gdzelektrik.com.tr` (tek sayfalık uygulama). Menü: Anasayfa, Gruplama, Endeks, Tüketim, Yük Profili Değerleri, Dilek/Şikayet/Öneri, Profil. **API ya da web servis menüsü yok.**
- Hesapta kurumun OSOS'lu tesisatları listelenir. Abone listesi sütunları: tesisat, sayaç markası/seri, ünvan, adres, grup (ör. `ges`), çarpan, tarife, sözleşme gücü, kurulu güç, erişim sonlanma tarihi. Listenin indirme düğmesi var.
- **Yük Profili Değerleri:** 15 dakikalık. Sütunlar: Abone, Ünvan, Profil Tarihi (`10/Aralık/2026 00:15`), T Toplam Çekiş / T Toplam Veriş (**endeks**, kümülatif, `4.821,208`), RI/RC çekiş-veriş, akım, gerilim, cos φ. "Çarpanlı?" işaretlenmezse değerler sayaç sekonderidir. Ekran 1000 kayıtla sınırlı; "tüm sonuçlar için excel raporu alınız" → indirme düğmesi.
- **Tüketim:** Rapor tipi Abone Bazlı / Kümülatif, periyot Saat / Gün / Ay / Yıl; sütunlar Aktif Çekiş, Reaktif İndüktif/Kapasitif Çekiş, Aktif Veriş, Reaktif Veriş, Tanım Sayısı, Veri Oranı. Rapor Excel olarak indirilebiliyor (11.12.2026'da gerçek dosyayla doğrulandı): "Tüketim Raporu (Portal)", iki sayfa. "Rapor Sonuçları - 1": 2. satır başlık; Profil Tarihi (`01/11/2026 00:00:00`, saat başı), Tüketim (Çekiş), Reak. Ind./Kap. Çekiş, Üretim (Veriş), Reak. Ind./Kap. Veriş, Çarpan, Tüketim Ek, Üretim Ek, Durum (`4-Başarılı`), oranlar. Değerler **kWh ve zaten çarpanlı** (Çarpan sütunu bilgi amaçlı). Tesisat sütunu YOK: numara "Rapor Bilgileri" sayfasındaki "Raport Kriteri: <no> (Abone)" satırında ve dosya adının başında. Bu sayfada raporu oluşturan kullanıcının e-postası da yazar; araç onu okumaz.
- Tüm veri tek uç noktadan gelir: `POST /aril-portalserver/api/customer-esb` (gövde AES ile şifreli, önünde F5 WAF; bkz. CLAUDE.md "Sıradaki işler"). Bu istek yapısı **tersine çözülmedi** ve çözülmemeli (aşağıda).
- Sayfa notu: değerler bilgi amaçlıdır, tahakkuka esas değildir.

## Birinci adım: elle indirme + yükleme aracı (hazır)

1. Tek tesisat için en kolayı: ARİL → Tüketim → Rapor Tipi **Abone Bazlı**, Periyot **Saat** → rapor Excel'i. Tesisat numarası rapordan otomatik okunur. Kümülatif rapor reddedilir (tek tesisata yazılamaz).
   Çok tesisat için: ARİL → Yük Profili Değerleri → tesisatları seç, tarih aralığı, **Çarpanlı? işaretli** → Arama → indirme (Excel).
2. İsteğe bağlı: Abone Seçimi listesinin Excel'i (ad, grup, çarpan, güç; açık adres alınmaz, yalnız ilçe).
3. `araclar/osos-yukle.html`: dosyaları seç, sütun tahminini gözden geçir, panelin Elektrik parolasını yaz (yayındaki `elektrik.enc.json` ile sınanır), **Yayına al** (Supabase `sifreli_veri`, `ad = 'osos'`, tablo değişikliği gerekmez) ya da **Dosyayı indir** (`data/osos.enc.json`).

Veri biçimi (`osos-oku.js` → `birlestir`), şifrelemeden önce gzip ile sıkıştırılır (zarfta `z: "gzip"`, `sifreli-veri.js` çözer):

```
{ v, tur: "osos", kaynak, olusturma, son_gun, saatlik_gun: 35, saatlik_uzun_gun: 400,
  tesisatlar: { "<tesisat>": { ad, adim_dk, saatlik_uzun: true|yok, etiket: "panel adı"|yok, iso_tesis: "aassm"|"buz"|"buca"|yok, meta: {grup, carpan, sozlesme_kw, kurulu_kw, ilce},
    gunluk: {"2026-12-10": kWh}, saatlik: {"2026-12-10": [24 × kWh|null]}, gunluk_v, saatlik_v, eksik: {"gün": boş saat} } },
  yuklemeler: [son 30 yükleme özeti] }
```

Endeks dosyasında tüketim = ardışık okumaların farkı × çarpan; geriye giden endeks (sayaç değişimi) atlanır ve uyarılır. Saatlik dizi son 35 gün tutulur, günlükler kalıcıdır. Önizlemede **Uzun saatlik** işaretlenen tesisatlarda (ISO 50001 tesisatları; EnPG regresyonu ve baz yük için) saatlik dizi 400 gün tutulur; işaret tesisat kaydında saklanır, sonraki yüklemelerde korunur, kaldırılırsa 35 günden eskiler silinir. Abone listesinde grubu "iso" içeren yeni tesisat işaretli gelir. 11 tesisat × 400 gün saatlik veri şifreli dosyaya yaklaşık 0,4 MB ekler. Tesisat numaraları depoya yazılmaz; seçim araçta yapılır. ~190 tesisat, 2 yıllık günlük + 35 günlük saatlik veri sıkıştırılıp şifrelenince yaklaşık 2 MB (Supabase sınırı 3 MB; araç aşarsa yayını durdurur).

Panelde gösterim henüz YOK (sonraki adım: Elektrik ya da ISO → Ölçüm altında tesisat bazlı günlük/saatlik grafik, GES tesisatlarında veriş).

## Panelde gösterim: ISO 50001 → tesis → "Saatlik tüketim" (`osos-panel.js`)

Hangi tesisatın hangi ISO tesisine ait olduğu ve paneldeki adı **şifreli dosyadaki etiketten** gelir; depoda tesisat numarası yoktur. Etiketler yükleme aracında verilir: önizleme tablosunda her satıra "Panel adı" ve "ISO tesisi" girilir ya da "Panel etiketleri" kutusuna `tesisat;ad;tesis` satırları yapıştırılır (tesis: aassm, buz, buca; ayraç `;`, sekme ya da virgül). Dosya seçmeden parolayla açıp yalnız etiket değiştirmek de olur: araç yayındaki veriyi aynen alıp etiketle yeniden şifreler.

Sayfa, seçili ISO tesisinin etiketli tesisatlarını (ve birden çoksa tesis toplamını) gösterir: dönem tüketimi, ortalama güç, gece tabanı (01–05), en yüksek saat ve yük faktörü, hafta sonu/iş günü oranı; günlük tüketim grafiği ve EnPG ön modeli; iş günü ve hafta sonu ortalama yük eğrisi; 7 günlük saatlik çizgi; aylık tablo. Hava: Open-Meteo arşivi (İzmir, günlük ortalama sıcaklık, CC BY 4.0) tarayıcıda alınır. EnPG ön modeli günlük kWh üzerinedir: adaylar CDD (18 °C), HDD (15 °C) ve iş günü; tüm t > 2 ve derece-gün katsayısı pozitif modeller içinde ayarlı R² en yüksek olan; belirgin rejim değişiminde (buz sezonu) sezonlu model ayarlı R²'yi en az 0,15 artırırsa seçilir. Model aynı dönemin verisiyle kurulur: resmî EnRÇ değildir. Dini bayramlar `osos-panel.js` içinde yıl yıl listelenir; yeni yıl eklenmelidir. Sınama: `node scripts/osos_panel_test.js`.

### Aylık geçmiş ve 2025 referansı (`osos-gecmis.js`)

Yükleme aracının 3. adımında isteğe bağlı iki dosya seçilir: **FRM.06.03 Enerji Görünümü** formu (her yıl sayfasında ELEKTRİK ve DOĞALGAZ tabloları, aylık kWh ve sm³) ve **EnRÇ 2025 elektrik** dosyası (`Veri_YYYY` sayfalarında "Tesisat no →" satırıyla 2023–2025 aylık kWh ve CDD, `Takip_YYYY` CDD'si, `Model` sayfasında b0, b1, R² ve referans türü, `Oku` sayfasında en büyük sapma oranı). Okuma tarayıcıda yapılır; sonuç şifreli OSOS dosyasında `aylik_gecmis` alanına yazılır (`seriler`, `cdd`, `gaz`, `esik`, `ref_yil`). Formdaki 3 haneli kısa kodlar yayındaki tesisat numaralarının sonuyla, kodsuz AASSM ve Buz satırları ISO tesisi seçimiyle eşlenir; bu yüzden tesisatlar ve ISO tesisleri önce yayında olmalı. Elektrikte bir yıl EnRÇ dosyasında varsa o kullanılır (ISO EnRÇ 2026 dosyalarıyla uzlaştırılmış), yoksa formdaki değer (ör. 2022). İki kaynak ortak yıllarda %5'ten çok ayrışıyorsa önizleme uyarır. Doğalgaz yalnız formdan gelir; kodsuz satırlar tesisin ana sayacı, "Havuz" ayrı sayaç sayılır.

Saatlik tüketim görünümünde: yıllara göre aylık elektrik (çizgi) ile tam ARİL aylarının gerçekleşeni (sütun) ve referansı (kesikli); aylık sapma tablosu (referans, gerçekleşen, sapma, oran, durum, referans türü); tesisin bütün serilerinin yıllık tablosu (ARİL'de olmayan Eşrefpaşa gibi seriler dahil); tesis doğalgazı (yıllara göre aylık sm³ ve sayaç bazında yıllık toplam). Referans EnRÇ dosyasının A yöntemidir: tür "Regresyon" ve ayın CDD'si varsa b0 + b1·CDD, değilse 2025'in aynı ayı; |oran| eşiği aşarsa "Gerekçe gerekli". Toplam görünümünde referansı olmayan tesisat (ör. 2025 değeri ayrı olmayan 1E) karşılaştırmaya girmez ve altta adıyla yazılır. Yarım kalan ARİL ayları karşılaştırılmaz. Sınama: `node scripts/osos_gecmis_test.js` (sentetik veri).

## İkinci adım: otomatik çekme (kurulmadı; önce kullanıcı kararı gerekir)

Neden GitHub Actions'tan değil:
- ARİL önünde F5 WAF ve şifreli istekler var; Huawei FusionSolar'da olduğu gibi GitHub sunucularından erişim engellenebilir ya da yurt dışı IP'si şüpheli görülebilir.
- Başarısız girişler kişisel hesabı kilitleyebilir.
- Depo herkese açık; Actions günlükleri de açık.

Olası kurulum (Huawei için yazılan modelle aynı):
- Türkiye'den çıkan, sürekli açık bir kurum bilgisayarında **self-hosted runner** ya da zamanlanmış görev.
- Playwright ile normal tarayıcı akışı: giriş → Yük Profili → tarih aralığı → Çarpanlı → Excel indir. Şifreli ESB isteklerini taklit etmek yerine kullanıcının yaptığı adımlar izlenir (portalın şifrelemesini çözmek, bir güvenlik önlemini aşmak sayılır; yapılmaz).
- Kimlik: `ARIL_USER` / `ARIL_PASS` yalnız GitHub Secrets'ta ya da o makinenin işletim sistemi kasasında; koda, günlüğe, `data/` altına yazılmaz. İndirilen Excel `osos-oku.js` ile işlenir, yalnız şifreli `osos.enc.json` (`ELEKTRIK_PAROLA` secret'ı) yayına gider; ham Excel diske kalıcı yazılmaz.
- Devre kesici: art arda 2 başarısız girişten sonra durur; captcha ya da ek doğrulama çıkarsa aşılmaz, hata yazılır. Günde bir kez, gece (portal yükü düşükken) bir önceki günün verisi.
- Yazılması için gereken: ARİL'in giriş ve Excel indirme adımlarının sayfa öğeleri (kullanıcı oturumunda, şifre görülmeden incelenebilir) ve runner'ın kurulacağı makine.

## Kullanım şartları

Gediz'in OSOS erişim formu şifrenin üçüncü kişilerle paylaşılmamasını ve verinin bilgi amaçlı olduğunu (tahakkuka esas olmadığını) şart koşar. Birinci adımda şifre hiçbir yere girmez. İkinci adım (şifrenin bir makinede ya da Secrets'ta tutulması, otomatik giriş) kullanıcı kararı olmadan kurulmaz. Panelde OSOS verisi "bilgi amaçlı" notuyla gösterilmelidir.
