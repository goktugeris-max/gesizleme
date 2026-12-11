// osos-oku.js sınaması (sentetik veri; ARİL ekranındaki ve gerçek "Tüketim Raporu (Portal)" dosyasındaki biçimle kuruldu, gerçek numara yok). Çalıştır: node scripts/osos_oku_test.js
'use strict';
const assert = require('assert');
const O = require('../osos-oku.js');
let n = 0;
const dene = (ad, f) => { f(); n++; console.log('✓', ad); };
const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const trSayi = (x, n = 3) => x.toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
const trTarih = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${AY[d.getUTCMonth()]}/${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;

dene('sayı ve ondalık tahmini', () => {
  assert.strictEqual(O.sayi('4.821,208', 'virgul'), 4821.208);
  assert.strictEqual(O.sayi('0,06', 'virgul'), 0.06);
  assert.strictEqual(O.sayi('4821.208', 'nokta'), 4821.208);
  assert.strictEqual(O.sayi('—', 'virgul'), null);
  assert.strictEqual(O.ondalikTahmin(['4.821,208', '0,06']), 'virgul');
  assert.strictEqual(O.ondalikTahmin(['12.5', '3.25']), 'nokta');
  assert.strictEqual(O.ondalikTahmin(['1.234', '5.678']), 'belirsiz');
});

dene('tarih biçimleri', () => {
  const a = O.zaman('10/Aralık/2026 00:15'), b = O.zaman('10.12.2026 00:15'), c = O.zaman('2026-12-10T00:15:00');
  assert.ok(a && a.saatVar); assert.strictEqual(a.dk, b.dk); assert.strictEqual(a.dk, c.dk);
  const ex = O.zaman(46366 + 0.25);   // Excel seri günü + 06:00
  assert.ok(ex.saatVar);
  assert.strictEqual(O.zaman('10/Ara/2026').saatVar, false);
  assert.strictEqual(O.zaman('31/Şubat/2026'), null);
  assert.strictEqual(O.zaman('10.12.2026 24:00').dk, O.zaman('11.12.2026').dk);
});

// ARİL "Yük Profili Değerleri" benzeri: üstte başlık satırı, 15 dk, T Toplam Çekiş/Veriş ENDEKS, çarpansız (sekonder)
function yukProfili(no, carpan, gun, adimKwh) {
  const M = [['Yük Profili Değerleri'], [], ['Abone', 'Ünvan', 'Profil Tarihi', 'T Toplam Çekiş', 'T Toplam Veriş', 'RI Çekiş', 'RC Çekiş', 'Akım 1', 'Gerilim 1', 'Cosf 1']];
  let e = 4821.208, v = 0.06;
  const bas = Date.UTC(2026, 11, 10);
  for (let i = 0; i <= gun * 96; i++) {
    const d = new Date(bas + i * 15 * 60000);
    M.push([no, 'İZMİR BÜYÜKŞEHİR BELEDİYESİ', trTarih(d), trSayi(e), trSayi(v), '185,066', '13,718', '0,5', '59', '0,99']);
    e += adimKwh / carpan; v += (d.getUTCHours() >= 10 && d.getUTCHours() < 14 ? 0.004 : 0);
  }
  return M;
}

dene('yük profili: başlık, endeks, çarpan, 15 dk → saatlik', () => {
  const M = yukProfili('90000001', 3150, 2, 72.45);
  const c = O.cozumle(M);
  assert.strictEqual(c.baslikSatiri, 2);
  assert.strictEqual(c.basliklar[c.sutun.tesisat], 'Abone');
  assert.strictEqual(c.basliklar[c.sutun.tarih], 'Profil Tarihi');
  assert.strictEqual(c.basliklar[c.sutun.deger], 'T Toplam Çekiş');
  assert.strictEqual(c.basliklar[c.sutun.veris], 'T Toplam Veriş');
  assert.strictEqual(c.tur, 'endeks'); assert.strictEqual(c.ondalik, 'virgul');
  const P = O.oku(M, Object.assign({}, c, { carpan: 3150 }));
  const T = P.tesisatlar['90000001'];
  assert.strictEqual(T.adim, 15);
  // endeks 3 ondalıkla yuvarlandığı için çeyrek başına ±0,0005×3150 ≈ ±1,6 kWh oynar; saatlik ≈ 289,8 kWh
  for (const x of T.saat['2026-12-10']) assert.ok(Math.abs(x - 289.8) < 7, x);
  assert.ok(Math.abs(T.gun['2026-12-10'] - 289.8 * 24) < 10, T.gun['2026-12-10']);
  assert.ok(T.gunV['2026-12-10'] > 0 && T.saatV['2026-12-10'][3] === 0 && T.saatV['2026-12-10'][11] > 0);
  assert.strictEqual(P.sayac.sifirlama, 0);
});

dene('tüketim ekranı (saatlik, abone bazlı, doğrudan kWh)', () => {
  const M = [['Tesisat', 'Ünvan', 'Tarih', 'Aktif Çekiş', 'Reaktif İndüktif Çekiş', 'Aktif Veriş', 'Veri Oranı']];
  for (let h = 0; h < 48; h++) M.push(['90000002', 'İZMİR BÜYÜKŞEHİR BELEDİYESİ', trTarih(new Date(Date.UTC(2026, 11, 9) + h * 3600000)), trSayi(10 + (h % 24), 2), '1,00', '0,00', '%100']);
  M.push(['Toplam', null, null, '999,00']);
  const c = O.cozumle(M);
  assert.strictEqual(c.tur, 'tuketim');
  assert.strictEqual(c.basliklar[c.sutun.deger], 'Aktif Çekiş');
  const P = O.oku(M, c), T = P.tesisatlar['90000002'];
  assert.strictEqual(T.saat['2026-12-09'][5], 15);
  assert.strictEqual(T.gun['2026-12-09'], 24 * 10 + 276);
  assert.ok(!P.tesisatlar.Toplam);
});

dene('günlük tüketim ve sabit tesisat (tesisat sütunu yok)', () => {
  const M = [['Tarih', 'Aktif Çekiş']];
  for (let g = 1; g <= 5; g++) M.push([`0${g}/Aralık/2026`, '1.200,50']);
  const c = O.cozumle(M);
  const P = O.oku(M, Object.assign({}, c, { sabitTesisat: '90000004' }));
  assert.strictEqual(P.tesisatlar['90000004'].gun['2026-12-03'], 1200.5);
  assert.deepStrictEqual(P.tesisatlar['90000004'].saat, {});
});

dene('geniş biçim (gün satırı × 24 saat, 1..24 etiketli)', () => {
  const M = [['Tesisat No', 'Tarih', ...Array.from({ length: 24 }, (_, i) => String(i + 1))]];
  M.push(['90000003', '10.12.2026', ...Array.from({ length: 24 }, (_, i) => i + 1)]);
  const c = O.cozumle(M);
  assert.ok(c.genis); assert.strictEqual(c.damga, 'son');
  const P = O.oku(M, c), T = P.tesisatlar['90000003'];
  assert.strictEqual(T.saat['2026-12-10'][0], 1); assert.strictEqual(T.saat['2026-12-10'][23], 24);
  assert.strictEqual(T.gun['2026-12-10'], 300);
});

dene('endeks sıfırlanması atlanır', () => {
  const M = [['Abone', 'Profil Tarihi', 'T Toplam Çekiş'], ['1', '10/Aralık/2026 00:00', '100,000'], ['1', '10/Aralık/2026 01:00', '101,000'], ['1', '10/Aralık/2026 02:00', '0,500'], ['1', '10/Aralık/2026 03:00', '1,500']];
  const P = O.oku(M, Object.assign(O.cozumle(M), { carpan: 1 }));
  assert.strictEqual(P.sayac.sifirlama, 1);
  assert.deepStrictEqual(P.tesisatlar['1'].saat['2026-12-10'].slice(0, 3), [1, null, 1]);
});

dene('birleştirme: üzerine yazma, eksik saat, saatlik pencere, abone listesi', () => {
  const M1 = yukProfili('90000001', 3150, 2, 72.45), c = O.cozumle(M1);
  const V1 = O.birlestir(null, O.oku(M1, Object.assign({}, c, { carpan: 3150 })), { simdi: '2026-12-11T20:00:00Z' });
  assert.strictEqual(V1.son_gun, '2026-12-11');   // 12.12 00:00 okuması yalnız aralığı kapatır
  assert.ok(V1.tesisatlar['90000001'].saatlik['2026-12-10'].every((x) => x != null));
  // 40 gün sonrası için tek günlük veri: eski saatlik günler pencereden düşer, günlükler kalır
  const M2 = [['Abone', 'Profil Tarihi', 'T Toplam Çekiş'], ['90000001', '20/Ocak/2027 00:00', '10,000'], ['90000001', '20/Ocak/2027 01:00', '10,100']];
  const V2 = O.birlestir(V1, O.oku(M2, Object.assign(O.cozumle(M2), { carpan: 3150 })), { simdi: '2027-01-21T08:00:00Z' });
  const T = V2.tesisatlar['90000001'];
  assert.ok(!T.saatlik['2026-12-10']); assert.ok(T.gunluk['2026-12-10'] > 6000);
  assert.strictEqual(T.saatlik['2027-01-20'][0], 315); assert.strictEqual(T.eksik['2027-01-20'], 23);
  assert.strictEqual(V2.yuklemeler.length, 2);
  const L = O.aboneListesi([['Tesisat', 'Sayaç Markası', 'Ünvan', 'Adres', 'Grup', 'Çarpan', 'Sözleşme', 'Kurulu Gücü'], ['90000001', 'LUN', 'İZMİR BÜYÜKŞEHİR BELEDİYESİ', 'ÖRNEK OG SANAL BİNA Y001/BORNOVA/İZMİR', 'ges', '3150', '100', '100']]);
  assert.deepStrictEqual(L['90000001'], { ad: 'İZMİR BÜYÜKŞEHİR BELEDİYESİ', grup: 'ges', carpan: 3150, sozlesme_kw: 100, kurulu_kw: 100, ilce: 'BORNOVA' });
  const V3 = O.birlestir(V2, [], { meta: L });
  assert.strictEqual(V3.tesisatlar['90000001'].meta.ilce, 'BORNOVA');
  assert.ok(!JSON.stringify(V3).includes('ÖRNEK OG'));   // açık adres saklanmaz
  const oz = O.ozet(V3); assert.strictEqual(oz[0].no, '90000001');
});

dene('CSV: noktalı virgül, tırnak, Windows-1254', () => {
  const metin = 'Abone;Ünvan;Profil Tarihi;T Toplam Çekiş\r\n90000001;"İZMİR; BB";10/Aralık/2026 00:00;"4.821,208"\r\n';
  const M = O.csvMatris(metin);
  assert.deepStrictEqual(M[1], ['90000001', 'İZMİR; BB', '10/Aralık/2026 00:00', '4.821,208']);
  const tampon = Buffer.from([0x53, 0xfd, 0x6b]);   // "Sık" Windows-1254
  assert.strictEqual(O.metinCoz(tampon), 'Sık');
});

dene('ARİL "Tüketim Raporu (Portal)": abone bazlı saatlik, tesisat rapor bilgisinden', () => {
  const bas = ['Profil Tarihi', 'Tüketim (Çekiş)', 'Reak. Ind. Çekiş', 'Reak. Kap. Çekiş', 'Üretim (Veriş)', 'Reak. Ind. Veriş', 'Reak. Kap. Veriş', 'Çarpan', 'Tüketim Ek', 'Üretim Ek', 'Durum', 'Çekiş R.Ind./Tüketim Oran', 'Çekiş R.Kap./Tüketim Oran', 'Veriş R.Ind./Üretim Oran', 'Veriş R.Kap./Üretim Oran'];
  const M = [[], bas];
  for (let g = 1; g <= 3; g++) for (let h = 0; h < 24; h++) {
    const t = `${String(g).padStart(2, '0')}/11/2026 ${String(h).padStart(2, '0')}:00:00`;
    M.push([t, 5.4, 0.12, 0.24, h === 12 ? 1.2 : 0, 0, 0, 120, 0, 0, g === 2 && h === 5 ? '2-Tahmini' : '4-Başarılı', 2.22, 4.44]);
  }
  const bilgi = [['Rapor Adı', '90000005 Tüketim Raporu (Portal)'], ['Rapor Oluşturan Kullanıcı', 'ornek@ornek.gov.tr'], ['Raport Kriteri', '90000005 (Abone)']];
  const c = O.cozumle(M);
  assert.strictEqual(c.baslikSatiri, 1);
  assert.strictEqual(c.sutun.tesisat, -1);
  assert.strictEqual(c.sutun.deger, 1);   // reaktif sütunlar değil, Tüketim (Çekiş)
  assert.strictEqual(c.sutun.veris, 4);
  assert.strictEqual(c.tur, 'tuketim');
  const rb = O.raporBilgisi([M, bilgi], '90000005_tuketim_raporu_portal.xlsx');
  assert.deepStrictEqual(rb, { tesisat: '90000005', kaynak: 'rapor' });
  assert.strictEqual(O.raporBilgisi([], '90000006_tuketim.xlsx').tesisat, '90000006');
  assert.strictEqual(O.raporBilgisi([[['Rapor Kriteri', 'Kümülatif']]], 'x.xlsx').kaynak, 'toplu');
  const P = O.oku(M, Object.assign({}, c, { sabitTesisat: rb.tesisat, ondalik: 'nokta' }));
  const T = P.tesisatlar['90000005'];
  assert.deepStrictEqual(Object.keys(T.gun).sort(), ['2026-11-01', '2026-11-02', '2026-11-03']);
  assert.strictEqual(T.gun['2026-11-01'], 129.6);   // 24 × 5,4; değerler zaten çarpanlı
  assert.strictEqual(T.saat['2026-11-01'][0], 5.4);
  assert.strictEqual(T.gunV['2026-11-02'], 1.2);
  assert.strictEqual(P.sayac.supheli, 1);
  assert.ok(P.uyarilar.some((u) => /Başarılı/.test(u)));
  assert.ok(!JSON.stringify(O.birlestir(null, [P])).includes('ornek@'));   // rapor bilgisindeki kullanıcı saklanmaz
});

dene('uzun saatlik: işaretli tesisat 400 gün tutulur, işaret kalıcı, kaldırınca kısa pencere', () => {
  // 90000001 işaretli, 90000002 işaretsiz; 1 Temmuz – 30 Kasım her gün 24 saat (gerçek dosyadaki 5 aylık dönem gibi)
  const parca = (nolar, bas, gunSay) => {
    const P = { tesisatlar: {} };
    for (const no of nolar) {
      const t = { ad: 'Örnek', saat: {}, gun: {}, saatV: {}, gunV: {} };
      for (let i = 0; i < gunSay; i++) t.saat[new Date(bas + i * 86400000).toISOString().slice(0, 10)] = Array.from({ length: 24 }, (_, h) => 100 + h);
      P.tesisatlar[no] = t;
    }
    return P;
  };
  const P = parca(['90000001', '90000002'], Date.UTC(2026, 6, 1), 153);
  const V1 = O.birlestir(null, [P], { simdi: '2026-12-11T20:00:00Z', uzun: { 90000001: true } });
  assert.strictEqual(V1.son_gun, '2026-11-30');
  assert.strictEqual(Object.keys(V1.tesisatlar['90000001'].saatlik).length, 153);
  assert.strictEqual(Object.keys(V1.tesisatlar['90000002'].saatlik).length, O.SAATLIK_GUN);
  assert.strictEqual(Object.keys(V1.tesisatlar['90000002'].gunluk).length, 153);   // günlük toplamlar kalıcı
  assert.ok(V1.tesisatlar['90000001'].saatlik_uzun && !V1.tesisatlar['90000002'].saatlik_uzun);
  assert.strictEqual(V1.saatlik_uzun_gun, O.UZUN_GUN);
  const oz = O.ozet(V1).find((x) => x.no === '90000001'); assert.ok(oz.saatlikUzun); assert.strictEqual(oz.saatlikGun, 153);
  // sonraki yükleme işaret vermeden: işaret yayındaki dosyadan gelir, eski saatler kalır
  const V2 = O.birlestir(V1, [parca(['90000001'], Date.UTC(2026, 11, 1), 10)], { simdi: '2026-12-12T08:00:00Z' });
  assert.ok(V2.tesisatlar['90000001'].saatlik_uzun);
  assert.ok(V2.tesisatlar['90000001'].saatlik['2026-07-01']);
  // 400 günü aşınca en eski gün düşer
  const V3 = O.birlestir(V2, [parca(['90000001'], Date.UTC(2027, 7, 5), 1)], { simdi: '2027-08-06T08:00:00Z' });
  assert.ok(!V3.tesisatlar['90000001'].saatlik['2026-07-01']); assert.ok(V3.tesisatlar['90000001'].saatlik['2026-08-01']);
  // işaret kaldırılınca kısa pencere uygulanır
  const V4 = O.birlestir(V2, [], { uzun: { 90000001: false } });
  assert.ok(!V4.tesisatlar['90000001'].saatlik_uzun);
  assert.strictEqual(Object.keys(V4.tesisatlar['90000001'].saatlik).length, O.SAATLIK_GUN);
  assert.strictEqual(Object.keys(V4.tesisatlar['90000001'].gunluk).length, 163);
  // boy: 11 tesisat × 400 gün saatlik, sıkıştırma öncesi 3 MB sınırının epey altında
  const P11 = parca(Array.from({ length: 11 }, (_, i) => String(90000100 + i)), Date.UTC(2026, 0, 1), 400);
  const V5 = O.birlestir(null, [P11], { uzun: Object.fromEntries(Object.keys(P11.tesisatlar).map((k) => [k, true])) });
  assert.ok(JSON.stringify(V5).length < 2.5e6, JSON.stringify(V5).length);
});

dene('panel etiketi ve ISO tesisi', () => {
  const L = O.etiketListesi('# açıklama\n90000001;Kültür merkezi;aassm\n90000002\tBuz salonu\tasikveysel\n90000003,Buca idari,buca\n90000004;Yalnız ad\n123;kısa numara;buca\n90000005;Bilinmeyen tesis;xyz');
  assert.deepStrictEqual(L['90000001'], { ad: 'Kültür merkezi', tesis: 'aassm' });
  assert.deepStrictEqual(L['90000002'], { ad: 'Buz salonu', tesis: 'buz' });
  assert.deepStrictEqual(L['90000003'], { ad: 'Buca idari', tesis: 'buca' });
  assert.deepStrictEqual(L['90000004'], { ad: 'Yalnız ad' });   // tesis sütunu yok → tesis değişmez
  assert.ok(!L['123']);
  assert.strictEqual(L['90000005'].tesis, undefined);
  const P = { tesisatlar: {} };
  for (const no of ['90000001', '90000004']) P.tesisatlar[no] = { ad: 'Örnek', saat: { '2026-07-01': new Array(24).fill(10), '2026-07-02': new Array(24).fill(12) }, gun: {}, saatV: {}, gunV: {} };
  const V = O.birlestir(null, [P], { etiket: { 90000001: { ad: '  Kültür   merkezi ', tesis: 'aassm' }, 90000004: { ad: 'Yalnız ad' }, 99999999: { ad: 'yok' } } });
  assert.strictEqual(V.tesisatlar['90000001'].etiket, 'Kültür merkezi'); assert.strictEqual(V.tesisatlar['90000001'].iso_tesis, 'aassm');
  assert.ok(!V.tesisatlar['90000004'].iso_tesis); assert.ok(!V.tesisatlar['99999999']);
  // dosyasız yeniden yayın: etiket değişir, veri aynı kalır; boş ad etiketi siler, geçersiz tesis kaldırır
  const V2 = O.birlestir(V, [], { etiket: { 90000001: { ad: '', tesis: 'xyz' }, 90000004: { tesis: 'buca' } } });
  assert.ok(!V2.tesisatlar['90000001'].etiket); assert.ok(!V2.tesisatlar['90000001'].iso_tesis);
  assert.strictEqual(V2.tesisatlar['90000004'].iso_tesis, 'buca'); assert.strictEqual(V2.tesisatlar['90000004'].etiket, 'Yalnız ad');
  assert.deepStrictEqual(V2.tesisatlar['90000001'].gunluk, V.tesisatlar['90000001'].gunluk);
  const oz = O.ozet(V2).find ? O.ozet(V2).find((x) => x.no === '90000004') : null;
  if (oz) assert.strictEqual(oz.isoTesis, 'buca');
});

console.log(`\n${n} sınama geçti.`);
