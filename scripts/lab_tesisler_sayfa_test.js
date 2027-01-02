// Laboratuvar tesis listesi sayfası: form mantığı, bağlantı durumu ve sahte DOM'da çizim.
// Kullanım: node scripts/lab_tesisler_sayfa_test.js data/lab_tesisler.json
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const kok = path.join(__dirname, '..');
const json = y => JSON.parse(fs.readFileSync(y, 'utf8'));
const L = json(process.argv[2] || path.join(kok, 'data', 'lab_tesisler.json'));
const G = json(path.join(kok, 'data', 'dogalgaz.json')), E = json(path.join(kok, 'data', 'etut.json'));
const dosya = path.join(kok, 'laboratuvar', 'tesisler.js');
const T = require(dosya);
assert.equal(T.kimlik('İtfaiye Çiğli 2. Şube'), 'itfaiye-cigli-2-sube');
assert.equal(T.oku('1.250.000'), 1250000); assert.equal(T.oku('1250,5'), 1250.5); assert.equal(T.oku('835'), 835); assert.equal(T.oku(''), null);
assert.ok(Number.isNaN(T.oku('abc')));
const buca = T.baglanti(L.tesisler.find(t => t.id === 'buca'), G, E);
assert.ok(buca.isi && buca.mikro && !buca.eksik.length);
const bos = { ad: '', kisa: '', ilce: '', gaz: [], kwh: null, kwp: null, batarya: null };
assert.ok(T.ekle(L, bos).hata.length >= 3);
const gaz = [{ abone: 'x', ad: 'x', kullanim: 'karma' }];
assert.ok(T.ekle(L, { ...bos, ad: 'Buca', ilce: 'Buca', gaz }).hata.length);                       // aynı kimlik
assert.ok(T.ekle(L, { ...bos, ad: 'Yeni', ilce: 'Buca', gaz, kwp: 100 }).hata.length);              // elektrik yok
assert.ok(T.ekle(L, { ...bos, ad: 'Yeni', ilce: 'Buca', gaz, kwh: NaN }).hata.length);
const r = T.ekle(L, { ...bos, ad: 'Yeni Tesis', ilce: 'Buca', gaz, kwh: 5e5, kwp: 100, batarya: 50 });
assert.deepEqual(r.hata, []); assert.equal(r.yeni.tesisler.length, L.tesisler.length + 1); assert.equal(r.tesis.ges.batarya_kw, 25);

global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.fetch = async u => ({ ok: true, json: async () => (u.includes('dogalgaz') ? G : u.includes('etut') ? E : L) });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '' };
global.LabAraclari.tesisler.ciz(el).then(() => {
  for (const b of ['Hangi tesiste ne bağlı?', 'Tesis ekle', 'AASSM', 'Buca SYK', 'ltForm']) assert.ok(el.innerHTML.includes(b), b);
  assert.ok(!/undefined|NaN|Gizli/.test(el.innerHTML), 'undefined/NaN/gizli tesis');
  console.log('TAMAM (sayfa ' + el.innerHTML.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e.message); process.exit(1); });
