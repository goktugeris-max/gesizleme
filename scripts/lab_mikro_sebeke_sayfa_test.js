// Laboratuvar GES + batarya boyutlandırma sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 scripts/lab_mikro_sebeke_test.py <REopt.jl>/data && node scripts/lab_mikro_sebeke_sayfa_test.js data/lab/mikro_sebeke.json
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', 'mikro-sebeke.js');
const hata = [];
const L = require(dosya);
if (L.yuzde(0.834) !== '%83' || L.bin(719047) !== '719 bin' || L.geri(null) !== 'geri dönmüyor' || L.sayi(-0.2) !== '0') hata.push('biçim');
if (Math.abs(L.alimAzalis({ sebekeden_mwh: 750, sebekeden_bau_mwh: 1500 }) - 0.5) > 1e-9) hata.push('alım azalışı');
global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '', querySelectorAll: () => [] };
global.LabAraclari.reopt.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const b of ['GES ve batarya boyutlandırma', 'Buca Sosyal Yaşam Kampüsü', 'Saatlik tüketim herkese açık veride olmadığı', 'Üç senaryo',
    'labMsTem', 'labMsOca', '8 saat kesintiye dayanıklı', 'Varsayımlar ve sınırlar'])
    if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
