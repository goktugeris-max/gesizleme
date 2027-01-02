// Laboratuvar iklim göstergeleri sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 scripts/lab_iklim_test.py --sakla /tmp/iklim.json && node scripts/lab_iklim_sayfa_test.js /tmp/iklim.json
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', 'iklim-gostergeleri.js');
const hata = [];

const L = require(dosya);
if (L.isaretli(-1.24, 1) !== '−1,2' || L.isaretli(3, 0) !== '+3' || L.isaretli(0.01, 1) !== '0,0') hata.push('isaretli');
const e = L.egilimCizgisi([{ yil: 2000, deger: 1 }, { yil: 2001, deger: 2 }, { yil: 2002, deger: 3 }]);
if (Math.abs(e[2] - 3) > 1e-9) hata.push('egilimCizgisi');
if (!/az/.test(L.degisim({ fark: -50, fark_yuzde: -10, birim: '°C·gün' }))) hata.push('degisim');

global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '', querySelectorAll: () => [] };
global.LabAraclari.iklim.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const b of ['İzmir iklim göstergeleri', 'Isıtma derece-günü', 'Soğutma derece-günü', 'Tropik gece', 'Tüm göstergeler', 'labIklim'])
    if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if ((h.match(/<tr><td>/g) || []).length !== veri.gostergeler.length + (veri.tesisler || []).length) hata.push('tablo satır sayısı');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
