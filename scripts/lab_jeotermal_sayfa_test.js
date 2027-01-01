// Laboratuvar jeotermal ön fizibilite sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 collector/lab_jeotermal.py && node scripts/lab_jeotermal_sayfa_test.js data/lab/jeotermal.json
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', 'jeotermal.js');
const hata = [];
const L = require(dosya);
if (L.dgr({ birim: '' }, 0.4) !== '%40' || L.dgr({ birim: '°C' }, 125) !== '125 °C' || L.milyon(7327077) !== '7,3') hata.push('biçim');
const t = veri.temel;
if (!(t.lcoh_usd_mwh > 0 && t.isi_ort_mw > 0 && t.profil.length === veri.varsayim.omur_yil)) hata.push('temel sonuç eksik');
for (const d of veri.duyarlilik) {
  const l = d.satirlar.map(s => s.lcoh_usd_mwh);
  if (d.anahtar !== 'x' && !(l[0] > l[2])) hata.push(`${d.anahtar}: değer arttıkça LCOH düşmeli`);
}
global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '', querySelectorAll: () => [] };
global.LabAraclari.geophires.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const b of ['Jeotermal ön fizibilite', 'Seviyelendirilmiş ısı maliyeti', 'Doğalgaz eşdeğeri', 'labJeo', 'Maliyet neye duyarlı'])
    if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
