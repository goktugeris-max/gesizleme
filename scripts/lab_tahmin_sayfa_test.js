// Laboratuvar PTF ve tüketim tahmini sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 collector/lab_tahmin.py && node scripts/lab_tahmin_sayfa_test.js data/lab/tahmin.json   (çıktıyı commit etmeyin)
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', 'tahmin.js');
const hata = [];
const L = require(dosya);
if (L.etiket('2027-01-03', 'D') !== '3 Oca Paz' || L.etiket('2027-02-01', 'MS') !== 'Şub 2027' || L.etiket('2027-01-03T14:00', 'h') !== '3 Oca 14:00') hata.push('etiket');
for (const s of veri.seriler) {
  if (s.tahmin.length !== s.ufuk) hata.push(`${s.id}: ufuk`);
  if (s.tahmin.some(t => t.v < 0 || t.alt > t.v || t.ust < t.v)) hata.push(`${s.id}: aralık tutarsız`);
  if (s.hata[0].model !== s.en_iyi) hata.push(`${s.id}: en iyi yöntem`);
  if (L.ozet(s).some(k => /undefined|NaN/.test(k.join(' ')))) hata.push(`${s.id}: özet`);
}
global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '', querySelectorAll: () => [] };
global.LabAraclari.tahmin.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const b of ['PTF ve tüketim tahmini', 'Seçilen yöntem', 'labTah', 'Yöntemler ne kadar tuttu', 'data-seri="dogalgaz"', 'En ucuz saat'])
    if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
