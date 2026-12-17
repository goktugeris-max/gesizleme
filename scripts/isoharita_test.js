// isoharita.js saf hesap sınaması (sentetik veri, gerçek tesisat yok). Çalıştır: node scripts/isoharita_test.js
'use strict';
const assert = require('assert');
const H = require('../isoharita.js');
let n = 0;
const dene = (ad, f) => { f(); n++; console.log('✓', ad); };
const gun = (i) => new Date(Date.UTC(2026, 9, 1) + i * 86400000).toISOString().slice(0, 10);   // 1 Ekim 2026'dan başlar
const seri = (bas, adet, f) => Object.fromEntries(Array.from({ length: adet }, (_, i) => [gun(bas + i), f(i)]));

dene('üç tesisin konumu İzmir içinde', () => {
  assert.deepStrictEqual(H.KONUM.map((k) => k.id), ['aassm', 'buz', 'buca']);
  H.KONUM.forEach((k) => { assert.ok(k.lat > 38.2 && k.lat < 38.6 && k.lon > 26.9 && k.lon < 27.4, k.id); assert.ok(k.kaynak); });
});

dene('boş liste ya da veri yok → null', () => {
  assert.strictEqual(H.donemOzet([], 30), null);
  assert.strictEqual(H.donemOzet([{ ad: 'A', T: { gunluk: {} } }], 30), null);
});

dene('son 30 gün toplamı, ortalama ve önceki dönem', () => {
  const T = { gunluk: seri(0, 75, (i) => (i < 45 ? 100 : 200)) };   // son 30 gün 200, önceki 30 gün 100
  const o = H.donemOzet([{ ad: 'Ana sayaç', T }], 30);
  assert.strictEqual(o.son, gun(74)); assert.strictEqual(o.bas, gun(45)); assert.strictEqual(o.gun, 30);
  assert.strictEqual(o.toplam, 6000); assert.strictEqual(o.ortalama, 200); assert.strictEqual(o.onceki, 3000);
});

dene('birden çok tesisat: yalnız hepsinin verisi olan günler; tesisat kırılımı aynı günlerden', () => {
  const A = { gunluk: seri(0, 40, () => 10) }, B = { gunluk: seri(0, 38, () => 5) };   // B'nin son 2 günü eksik
  const o = H.donemOzet([{ ad: 'A', T: A }, { ad: 'B', T: B }], 30);
  assert.strictEqual(o.son, gun(37)); assert.strictEqual(o.gun, 30); assert.strictEqual(o.toplam, 450);
  assert.deepStrictEqual(o.tesisat, [{ ad: 'A', kwh: 300 }, { ad: 'B', kwh: 150 }]);
  assert.strictEqual(o.onceki, null);   // önceki 30 günün tamamı yok
});

dene('veri 30 günden kısaysa eldeki günler sayılır', () => {
  const o = H.donemOzet([{ ad: 'A', T: { gunluk: seri(0, 12, () => 50) } }], 30);
  assert.strictEqual(o.gun, 12); assert.strictEqual(o.toplam, 600); assert.strictEqual(o.bas, gun(0)); assert.strictEqual(o.onceki, null);
});

dene('TEP katsayısı ve ondalık: 1 kWh = 0,000086 TEP (baz.js ile aynı)', () => {
  assert.strictEqual(H.TEP_KWH, 0.000086);
  assert.ok(Math.abs(90500 * H.TEP_KWH - 7.783) < 1e-9);
  assert.strictEqual(H.tepBasamak(7.78), 2); assert.strictEqual(H.tepBasamak(13.7), 1); assert.strictEqual(H.tepBasamak(120), 0);
});

console.log(`${n} sınama geçti`);
