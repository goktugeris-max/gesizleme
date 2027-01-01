// Verim Analizi pvlib modu ve günlük uyarı: node scripts/analiz_pvlib_test.js
// pvlib.json yerine SENTETİK bir örnek kullanılır (model = gerçek üretim × sabit), ağa çıkmaz.
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const kok = path.join(__dirname, '..');
const PERF = JSON.parse(fs.readFileSync(path.join(kok, 'data/performans.json'), 'utf8'));
const yerelGun = (f) => { const d = new Date(); d.setDate(d.getDate() - f); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Örnek: her santralde model = gerçek / 0,9 (endeks yaşlanma kaybıyla %90 civarı), POA = model / (kWp × 0,8)
const PV = { aylik: {}, parametre: {}, gunluk: {}, esik_varsayilan: 0.7, model: { kutuphane: 'pvlib 0.16.2', kayip_yuzde: 11.42, invertor_verim: 0.96, varsayilan_egim: 30, varsayilan_yon: 'güney (0)' }, kaynak: 'örnek', guncelleme: '2027-01-01' };
PERF.santraller.forEach((s) => {
  PV.parametre[s.id] = { kwp: s.kw };
  PV.aylik[s.id] = {};
  Object.keys(s.aylik).forEach((y) => {
    const e = s.aylik[y].map((u) => (u ? u / 0.9 : null));
    PV.aylik[s.id][y] = { e, poa: e.map((x) => (x ? x / (s.kw * 0.8) : null)) };
  });
});
const sy = PERF.santraller.find((s) => s.id === 'seyrek-hayvan-hastanesi'), kw = sy.kw;
PV.gunluk[sy.id] = [5, 4, 3, 2, 1, 0].map((f) => ({ t: yerelGun(f), saat: '20:07', b: 4 * kw, g: f ? 3.8 * kw : 1.5 * kw }));
PV.gunluk['yesilyurt-kultur-merkezi'] = [{ t: yerelGun(1), saat: '20:07', b: 0.5 * 75, g: 0.1 * 75 }];   // çok kapalı gün
PV.gunluk['bornova-havuz'] = [{ t: yerelGun(6), saat: '20:07', b: 400, g: 100 }];                        // eski gün

const el = { innerHTML: '' }, store = {};
let yenile = 0;
const ctx = {
  console, Math, Date, JSON, Number, String, Object, Array, isNaN, parseFloat, Promise,
  localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } },
  document: { getElementById: (id) => (id === 'analizIcerik' ? el : { textContent: '' }) },
  location: { hash: '' },
  fetch: async (u) => (u.startsWith('data/pvlib.json') ? { ok: true, json: async () => PV } : { ok: false }),
  esc: (s) => String(s ?? ''), TV: () => '#000',
};
ctx.window = ctx;
ctx.Dash = { veri: () => ({ PERF }), canliGuncelle: () => { yenile++; } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(kok, 'analiz.js'), 'utf8'), ctx);

(async () => {
  await ctx.Analiz.ac();
  let h = el.innerHTML;
  assert.ok(/<option value="pvlib" selected/.test(h), 'pvlib verisi varken varsayılan mod pvlib');
  assert.ok(h.includes('PR (son 3 ay)') && h.includes('Günlük kontrol (pvlib)'));
  assert.ok(!/undefined|NaN/.test(h), 'çıktıda undefined/NaN yok');
  assert.ok(yenile >= 1, 'pvlib yüklenince Genel Bakış yeniden çizilir');
  // Endeks: model = gerçek/0,9 ve yaş kaybı %0,5/yıl → %90'ın biraz üstü; PR = 0,8 × endeks civarı
  const endeks = [...h.split('Günlük kontrol (pvlib)')[0].matchAll(/font-semibold text-(?:emerald|amber|red)-\d+">%(\d+)</g)].map((m) => +m[1]);
  assert.ok(endeks.length >= 15 && endeks.every((e) => e >= 90 && e <= 96), endeks.join(' '));

  const u = ctx.Analiz.gunlukUyari(sy.id);
  assert.ok(u && u.dusuk && u.gunMetin === 'Bugün' && u.oran < 0.45, JSON.stringify(u));
  assert.strictEqual(ctx.Analiz.gunlukUyari('yesilyurt-kultur-merkezi'), null, 'kapalı gün uyarı değil');
  assert.strictEqual(ctx.Analiz.gunlukUyari('bornova-havuz'), null, '3 günden eski kayıt uyarı değil');
  assert.strictEqual(ctx.Analiz.gunlukUyari('ekrem-akurgal'), null, 'günlük veri yok');
  ctx.Analiz.ayar('esik', '30');
  assert.strictEqual(ctx.Analiz.gunlukUyari(sy.id), null, 'eşik %30: uyarı yok');
  assert.ok(el.innerHTML.includes('value="30"'));
  ctx.Analiz.ayar('esik', '-5');                      // geçersiz değer kaydedilmez
  assert.strictEqual(JSON.parse(store.analiz_v1).esik, 30);

  ctx.Analiz.ayar('mod', 'kendi');
  assert.ok(el.innerHTML.includes('Hava verisi henüz yok'), 'eski yöntem hava.json ister');
  ctx.Analiz.ayar('mod', 'pvlib');
  assert.ok(el.innerHTML.includes('Fiziksel model'));
  console.log('analiz pvlib: tüm sınamalar geçti');
})().catch((e) => { console.error(e); process.exit(1); });
