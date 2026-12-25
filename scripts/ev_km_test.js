// Elektrikli araçlar alt sekmesinin saf hesapları: node scripts/ev_km_test.js
// Sentetik veriyle (gerçek plaka/birim verisi depoda yok, şifreli dosyadadır).
'use strict';
const assert = require('assert');
const m = require('../ev.js');

// sayı okuma: Excel kayan nokta artığı, Türkçe biçim
assert.strictEqual(m.sayi(653.60000000000014), 653.60000000000014);
assert.strictEqual(m.sayi('1383.7000000000003'), 1383.7000000000003);
assert.strictEqual(m.sayi('1.234,5'), 1234.5);
assert.strictEqual(m.sayi('12,5'), 12.5);
assert.ok(Number.isNaN(m.sayi('abc')));

// dönem
const d = m.donemBul([['ELEKTRİKLİ TAŞITLAR 01.11.2026 - 30.11.2026 KM RAPORU']]);
assert.deepStrictEqual(d, { bas: '2026-11-01', bit: '2026-11-30', anahtar: '2026-11', tamAy: true });
assert.strictEqual(m.donemBul([['x']], 'Km_01.02.2027-28.02.2027.xlsx').anahtar, '2027-02');
assert.strictEqual(m.donemBul([['01.11.2026 - 15.11.2026']]).tamAy, false);
assert.strictEqual(m.donemBul([['x']], 'rapor.xlsx'), null);

const basliklar = ['Sıra No', 'Daire Başkanlığı', 'Müdürlük', 'Plaka', 'Marka', 'Model', 'Cins', 'Model Yılı', 'Toplam Km'];
const satirlar = (ay) => [
  ['DAİRE'], ['ŞUBE'], [`ELEKTRİKLİ TAŞITLAR 01.${ay}.2026 - 30.${ay}.2026 KM RAPORU`], basliklar, [],
  [1, 'A Dairesi Başkanlığı', 'A1 Şube', '35 AAA 001', 'Renault', 'Zoe', 'Elektrikli Taşıt', 2022, 1000.0000000001],
  [2, 'A Dairesi Başkanlığı', 'A2 Şube', '35AAA002', 'Renault', 'Zoe', 'Elektrikli Taşıt', '2020', '300,04'],
  [3, 'B Dairesi Başkanlığı', 'B1 Şube', '35BBB003', 'Renault', 'Zoe', 'Elektrikli Taşıt', 2022, 2000],
  ['', '', '', '', '', '', '', 'Toplam', 3300],
];
const ay = m.aydanOku(satirlar('11'), 'x.xlsx');
assert.deepStrictEqual(ay.hatalar, []);
assert.strictEqual(ay.anahtar, '2026-11');
assert.strictEqual(ay.araclar.length, 3, 'toplam satırı (plakasız) atlanır');
assert.strictEqual(ay.araclar[0].plaka, '35AAA001', 'plakadaki boşluk silinir');
assert.strictEqual(ay.araclar[0].km, 1000);
assert.strictEqual(ay.araclar[1].km, 300);
assert.strictEqual(ay.araclar[1].yil, 2020);

// hatalar
const yinelenen = satirlar('11'); yinelenen[7][3] = '35AAA001';
assert.ok(m.aydanOku(yinelenen).hatalar.some((h) => h.includes('iki kez')));
assert.ok(m.aydanOku([['başlık yok']]).hatalar.length);
const kmBozuk = satirlar('11'); kmBozuk[5][8] = 'yok';
assert.ok(m.aydanOku(kmBozuk).hatalar.some((h) => h.includes('km')));

// birleştirme: ay anahtarlı, aynı ay üzerine yazılır, girdi değişmez
let D = m.birlestir(null, ay);
assert.deepStrictEqual(m.dogrula(D), []);
const ekim = m.aydanOku(satirlar('10').map((r) => r.slice()));
const D2 = m.birlestir(D, ekim);
assert.deepStrictEqual(m.aylar(D2), ['2026-10', '2026-11']);
assert.deepStrictEqual(m.aylar(D), ['2026-11'], 'girdi değişmedi');
const kasimYeni = JSON.parse(JSON.stringify(ay)); kasimYeni.araclar = kasimYeni.araclar.slice(0, 1);
assert.strictEqual(m.birlestir(D2, kasimYeni).aylar['2026-11'].araclar.length, 1);
assert.ok(m.dogrula({ tur: 'baska' }).length);
assert.ok(m.dogrula({ tur: 'ev_km', aylar: {} }).length);

// özet ve tahmin
const O = m.ayOzet(D.aylar['2026-11']);
assert.strictEqual(O.km, 3300);
assert.strictEqual(O.arac, 3);
assert.strictEqual(O.medyan, 1000);
assert.strictEqual(O.enCok[0].plaka, '35BBB003');
assert.strictEqual(O.enAz[0].plaka, '35AAA002');
assert.deepStrictEqual(O.dusuk.map((x) => x.plaka), ['35AAA002'], '500 km altı');
assert.strictEqual(O.daire[0].ad, 'B Dairesi Başkanlığı');
assert.strictEqual(O.daire[1].arac, 2);
const V = m.VARSAYILAN;
assert.ok(Math.abs(O.tahmin.co2Kg - (3300 * V.motorin_l100 / 100 * V.motorin_kg_l - 3300 * V.kwh_km * V.sebeke_kg_kwh)) < 1e-9);
assert.strictEqual(O.tahmin.maliyet, null, 'fiyat yoksa maliyet yok');
const O2 = m.ayOzet(D.aylar['2026-11'], { motorin_tl_l: 50, elektrik_tl_kwh: 5 });
assert.ok(Math.abs(O2.tahmin.maliyet.farkTl - (3300 * 0.06 * 50 - 3300 * 0.19 * 5)) < 1e-6);
assert.strictEqual(m.egilim(D2).length, 2);
assert.strictEqual(m.ayEtiket('2026-11'), 'Kasım 2026');

console.log('ev_km_test: tamam');
