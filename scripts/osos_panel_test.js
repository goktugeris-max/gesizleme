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

console.log(`\n${n} sınama geçti.`);
