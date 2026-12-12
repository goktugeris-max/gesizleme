// osos-panel.js saf hesap sınaması (sentetik veri, gerçek tesisat yok). Çalıştır: node scripts/osos_panel_test.js
'use strict';
const assert = require('assert');
const P = require('../osos-panel.js');
let n = 0;
const dene = (ad, f) => { f(); n++; console.log('✓', ad); };
const gun = (i) => new Date(Date.UTC(2026, 6, 1) + i * 86400000).toISOString().slice(0, 10);
// 1 Temmuz – 30 Kasım: sıcaklık 30 °C'den 10 °C'ye iner; sabit tohumlu gürültü
let tohum = 7; const rast = () => ((tohum = (tohum * 16807) % 2147483647) / 2147483647 - 0.5);
const G = Array.from({ length: 153 }, (_, i) => gun(i));
const S = Object.fromEntries(G.map((g, i) => [g, 30 - 20 * i / 152 + 2 * rast()]));
const ort24 = (a) => a.reduce((t, x) => t + x, 0) / a.length;
const cdd = (g) => Math.max(S[g] - 18, 0), hdd = (g) => Math.max(15 - S[g], 0);

dene('tatil ve iş günü', () => {
  assert.ok(P.tatilMi('2026-10-29')); assert.ok(P.tatilMi('2026-05-28')); assert.ok(!P.tatilMi('2026-10-28'));
  assert.ok(P.isGunu('2026-12-11')); assert.ok(!P.isGunu('2026-12-12')); assert.ok(!P.isGunu('2026-07-15'));
});

dene('en küçük kareler katsayıları bulur', () => {
  const X = G.map((g) => [1, cdd(g), P.isGunu(g) ? 1 : 0]), y = X.map((r) => 500 + 80 * r[1] + 300 * r[2]);
  const m = P.ols(X, y);
  assert.ok(Math.abs(m.b[0] - 500) < 1e-6 && Math.abs(m.b[1] - 80) < 1e-6 && Math.abs(m.b[2] - 300) < 1e-6);
  assert.ok(m.r2 > 0.999999);
  assert.strictEqual(P.ols([[1, 1], [1, 1], [1, 1], [1, 1]], [1, 2, 3, 4]), null);   // tekil matris
});

dene('model seçimi: soğutma ve iş günü', () => {
  const Y = Object.fromEntries(G.map((g) => [g, 800 + 120 * cdd(g) + 400 * (P.isGunu(g) ? 1 : 0) + 60 * rast()]));
  const m = P.modelSec(Y, S);
  assert.deepStrictEqual(m.degisken, ['CDD', 'İş']); assert.strictEqual(m.model, 'regresyon');
  assert.ok(Math.abs(m.b[1] - 120) < 15 && Math.abs(m.b[2] - 400) < 40, m.b.join());
  assert.strictEqual(m.guven, 'iyi');
});

dene('model seçimi: ısıtma da anlamlıysa üç değişken', () => {
  const Y = Object.fromEntries(G.map((g) => [g, 800 + 120 * cdd(g) + 90 * hdd(g) + 400 * (P.isGunu(g) ? 1 : 0) + 40 * rast()]));
  assert.deepStrictEqual(P.modelSec(Y, S).degisken, ['CDD', 'HDD', 'İş']);
});

dene('model seçimi: etkisiz tüketimde ortalama', () => {
  const Y = Object.fromEntries(G.map((g) => [g, 200 + 30 * rast()]));
  const m = P.modelSec(Y, S);
  assert.strictEqual(m.model, 'ortalama'); assert.ok(Math.abs(m.b[0] - 200) < 5); assert.strictEqual(m.guven, 'ortalama yeterli');
});

dene('model seçimi: sezon kırılması (buz pisti gibi)', () => {
  const bas = G.indexOf('2026-09-14');
  const Y = Object.fromEntries(G.map((g, i) => { const s = i >= bas ? 1 : 0; return [g, 1200 + 6000 * s + (s ? 340 : 180) * cdd(g) + 1000 * (P.isGunu(g) ? 1 : 0) + 300 * rast()]; }));
  const m = P.modelSec(Y, S);
  assert.strictEqual(m.model, 'sezon'); assert.strictEqual(m.sezonBas, '2026-09-14');
  assert.ok(m.r2Ayarli > 0.9);
});

dene('az veride model kurulmaz', () => {
  const Y = Object.fromEntries(G.slice(0, 10).map((g) => [g, 100]));
  assert.strictEqual(P.modelSec(Y, S).model, 'yetersiz');
});

dene('yük göstergeleri ve tesis toplamı', () => {
  const profil = (g) => Array.from({ length: 24 }, (_, h) => (P.isGunu(g) ? (h >= 8 && h < 18 ? 100 : 20) : 20));
  const A = { gunluk: {}, saatlik: {} }, B = { gunluk: {}, saatlik: {} };
  for (const g of G.slice(0, 28)) { A.saatlik[g] = profil(g); A.gunluk[g] = A.saatlik[g].reduce((t, x) => t + x, 0); B.saatlik[g] = new Array(24).fill(5); B.gunluk[g] = 120; }
  delete B.saatlik[G[27]]; delete B.gunluk[G[27]];
  const y = P.yukGostergesi(A);
  assert.strictEqual(y.geceKw, 20); assert.strictEqual(y.enYuksekKw, 100); assert.ok(y.tepeSaat >= 8 && y.tepeSaat < 18);
  assert.strictEqual(y.isGunuKwh, 1280); assert.strictEqual(y.tatilKwh, 480); assert.ok(Math.abs(y.tatilOrani - 480 / 1280) < 1e-9);
  const T = P.toplamTesisat([A, B]);
  assert.strictEqual(Object.keys(T.saatlik).length, 27); assert.ok(!T.gunluk[G[27]]);   // eksik tesisatlı gün toplama girmez
  assert.strictEqual(T.gunluk[G[0]], A.gunluk[G[0]] + 120); assert.strictEqual(T.saatlik[G[0]][3], 25);
  assert.deepStrictEqual(P.aylik({ '2026-07-31': 1, '2026-08-01': 2, '2026-08-02': 3 }), { '2026-07': 1, '2026-08': 5 });
});

dene('Excel tabloları: model özeti, günlük ve saatlik veri, sezon değişkenleri', () => {
  const Y = Object.fromEntries(G.map((g) => [g, 800 + 120 * cdd(g) + 400 * (P.isGunu(g) ? 1 : 0) + 60 * rast()]));
  const sat = Object.fromEntries(G.slice(0, 10).map((g) => [g, Array.from({ length: 24 }, (_, h) => (h >= 8 && h < 18 ? 50 : 10))]));
  const A = { gunluk: Y, saatlik: sat }, B = { gunluk: Object.fromEntries(G.slice(0, 15).map((g) => [g, 100])), saatlik: {} };
  const mA = P.modelSec(A.gunluk, S);
  const sayfa = P.excelTablolari({ tesis: 'AASSM', secim: 'Ana sayaç', olusturma: '2026-12-12', hava: S,
    secenekler: [{ ad: 'Ana sayaç', T: A, m: mA }, { ad: 'Otopark', T: B, m: P.modelSec(B.gunluk, S) }] });
  const ad = sayfa.map((x) => x.ad);
  assert.deepStrictEqual(ad, ['Açıklama', 'Model özeti', 'Günlük veri', 'Yük göstergeleri', 'Saatlik veri']);
  assert.ok(ad.every((x) => x.length <= 31));
  const oz = sayfa[1].satirlar, bas = oz[0];
  assert.strictEqual(oz.length, 3); assert.strictEqual(oz[1][4], 'regresyon'); assert.strictEqual(oz[2][4], 'kurulmadı (veri az)');
  assert.ok(Math.abs(oz[1][bas.indexOf('CDD')] - mA.b[1]) < 1e-3); assert.ok(Math.abs(oz[1][bas.indexOf('İş günü')] - mA.b[2]) < 1e-3);
  assert.strictEqual(oz[1][bas.indexOf('HDD')], null);
  const gun = sayfa[2].satirlar, gb = gun[0];
  assert.strictEqual(gun.length, G.length + 1);
  const i = gb.indexOf('Model kWh'), j = gb.indexOf('Gerçekleşen kWh'), k = gb.indexOf('Fark kWh (gerçek − model)');
  assert.ok(Math.abs(gun[1][i] - mA.tahmin[0]) < 0.06); assert.ok(Math.abs(gun[1][j] - gun[1][i] - gun[1][k]) < 0.2);
  assert.strictEqual(sayfa[4].satirlar.length, 10 * 24 + 1);
  const sezon = { ...mA, model: 'sezon', degisken: ['Sezon', 'CDD × sezon', 'CDD × sezon dışı', 'İş'], sezonBas: '2026-09-14' };
  const g2 = P.excelTablolari({ tesis: 'Buz', secim: 'x', hava: S, secenekler: [{ ad: 'x', T: A, m: sezon }] })[2].satirlar;
  const ci = g2[0].indexOf('CDD × sezon'), r = g2.find((x) => x[0] === '2026-07-01');
  assert.ok(g2[0].includes('Sezon') && r[ci] === 0 && g2.find((x) => x[0] === '2026-09-14')[g2[0].indexOf('Sezon')] === 1);
});

dene('mesai ayrımlı model: saatlik sıcaklık ve mesai yükü', () => {
  // gün içi sıcaklık salınımı: öğleden sonra en sıcak; mesai yükü yalnız iş günü 08–18, soğutma mesaide saatlik sıcaklığa bağlı
  const sicS = {}, sat = {}, gunlukY = {}, gunlukT = {};
  G.forEach((g, i) => {
    const ortT = S[g], gen = 6 + 4 * Math.abs(rast());
    sicS[g] = Array.from({ length: 24 }, (_, h) => ortT + gen * Math.sin((h - 9) / 24 * 2 * Math.PI));
    sat[g] = sicS[g].map((T, h) => { const m = h >= 8 && h < 18 && P.isGunu(g); return 20 + (m ? 60 + 9 * Math.max(T - 18, 0) : 1.5 * Math.max(T - 18, 0)) + 3 * rast(); });
    gunlukY[g] = sat[g].reduce((t, x) => t + x, 0); gunlukT[g] = ort24(sicS[g]);
  });
  const ms = P.mesaiModeli(sat, sicS);
  assert.strictEqual(ms.model, 'mesai'); assert.strictEqual(ms.n, G.length);
  assert.ok(ms.mesai.degisken.includes('İş') && ms.mesai.degisken.includes('CDH'), ms.mesai.degisken.join());
  assert.ok(ms.disi.degisken.includes('CDH'), ms.disi.degisken.join());
  ms.gunler.forEach((g, i) => assert.ok(Math.abs(ms.mesai.tahmin[i] + ms.disi.tahmin[i] - ms.tahmin[i]) < 1e-9));
  const gunluk = P.modelSec(gunlukY, gunlukT);
  assert.ok(ms.r2Ayarli > gunluk.r2Ayarli, `${ms.r2Ayarli} > ${gunluk.r2Ayarli}`);
  assert.ok(ms.cv < gunluk.cv);
  assert.strictEqual(P.mesaiModeli(Object.fromEntries(G.slice(0, 10).map((g) => [g, sat[g]])), sicS).model, 'yetersiz');
  const eksik = { ...sat, [G[0]]: sat[G[0]].map((x, h) => (h === 3 ? null : x)) };
  assert.strictEqual(P.mesaiModeli(eksik, sicS).n, G.length - 1);   // eksik saatli gün modele girmez
  const x = P.excelTablolari({ tesis: 'AASSM', secim: 'Ana', hava: gunlukT, secenekler: [{ ad: 'Ana', T: { gunluk: gunlukY, saatlik: sat }, m: gunluk, ms }] });
  const oz = x[1].satirlar; assert.strictEqual(oz.length, 5); assert.strictEqual(oz[2][4], 'mesai ayrımlı (iki parça toplamı)');
  assert.ok(Math.abs(oz[3][oz[0].indexOf('CDH')] - ms.mesai.b[1 + ms.mesai.degisken.indexOf('CDH')]) < 1e-3);
  const gs = x[2].satirlar, k = gs[0].indexOf('Mesai ayrımlı model kWh');
  assert.ok(k > 0 && Math.abs(gs[1][k] - ms.tahmin[0]) < 0.06);
  assert.ok(Math.abs(gs[1][gs[0].indexOf('Mesai kWh')] + gs[1][gs[0].indexOf('Mesai dışı kWh')] - gs[1][gs[0].indexOf('Gerçekleşen kWh')]) < 0.2);
});

console.log(`\n${n} sınama geçti.`);
