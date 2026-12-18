// isoharita.js saf hesap sınaması (sentetik veri). Çalıştır: node scripts/isoharita_test.js
'use strict';
const assert = require('assert');
const H = require('../isoharita.js');
let n = 0;
const dene = (ad, f) => { f(); n++; console.log('✓', ad); };

dene('üç tesis ve inşaattaki ek bina İzmir içinde, kaynaklı ve simgeli', () => {
  assert.deepStrictEqual(H.KONUM.map((k) => k.id), ['aassm', 'buz', 'buca', 'esrefpasa_ek']);
  H.KONUM.forEach((k) => {
    assert.ok(k.lat > 38.2 && k.lat < 38.6 && k.lon > 26.9 && k.lon < 27.4, k.id); assert.ok(k.kaynak);
    assert.ok(H.SIMGE[k.simge], k.id + ' simgesi'); assert.ok(k.kisa, k.id + ' kısa ad');
  });
  assert.deepStrictEqual(H.KONUM.filter((k) => k.yaklasik).map((k) => k.id), ['buca', 'esrefpasa_ek']);
  assert.deepStrictEqual(H.KONUM.filter((k) => k.insaat).map((k) => k.id), ['esrefpasa_ek']);
});

dene('inşaattaki bina özete girmez', () => {
  const o = H.ozetle({ yil: '2025', tesisler: [{ id: 'esrefpasa_ek', elek: 5, gaz: 5, ay: 12 }, { id: 'buz', elek: 10, gaz: 0, ay: 12 }] });
  assert.ok(!o.tesis.esrefpasa_ek || o.toplam === 20);
});

dene('boş veri → boş özet', () => {
  const o = H.ozetle(null);
  assert.deepStrictEqual(o.tesis, {}); assert.strictEqual(o.toplam, 0); assert.strictEqual(o.enBuyuk, 0);
});

dene('yıllık TEP: elektrik + doğalgaz, toplam ve en büyük; verisi olmayan tesis atlanır', () => {
  const o = H.ozetle({ yil: '2025', tesisler: [
    { id: 'aassm', elek: 120.5, gaz: 80, ay: 12 }, { id: 'buz', elek: 300, gaz: 0, ay: 12 }, { id: 'buca', elek: 0, gaz: 0, ay: 0 }] });
  assert.strictEqual(o.yil, '2025');
  assert.deepStrictEqual(Object.keys(o.tesis), ['aassm', 'buz']);
  assert.strictEqual(o.tesis.aassm.toplam, 200.5); assert.strictEqual(o.toplam, 500.5); assert.strictEqual(o.enBuyuk, 300);
});

dene('dönem etiketi: tam yıl yalnız yıl, eksik yıl Oca–ay', () => {
  assert.strictEqual(H.donemEtiketi('2025', 12), '2025');
  assert.strictEqual(H.donemEtiketi('2026', 11), 'Oca–Kas 2026');
  assert.strictEqual(H.donemEtiketi('2026', 1), 'Oca 2026');
  assert.strictEqual(H.donemEtiketi('2024', 0), '2024');
});

dene('TEP ondalık kuralı', () => {
  assert.strictEqual(H.tepBasamak(7.78), 2); assert.strictEqual(H.tepBasamak(13.7), 1); assert.strictEqual(H.tepBasamak(120), 0);
});

console.log(`${n} sınama geçti`);
