// Laboratuvar kuyu boyutlandırma sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 collector/lab_kuyu.py && node scripts/lab_kuyu_sayfa_test.js data/lab/kuyu_boyutlandirma.json
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', 'kuyu-boyutlandirma.js');
const hata = [];
const L = require(dosya);
if (L.sayi(-0.004, 0) !== '0' || L.mwh(395024) !== '395') hata.push('biçim');
const a = veri.analizler[0];
for (const s of a.senaryolar) {
  if (s.hata) continue;
  if (s.toplam_sondaj_m !== Math.round(s.kuyu_sayisi * s.kuyu_boyu_m) && Math.abs(s.toplam_sondaj_m - s.kuyu_sayisi * s.kuyu_boyu_m) > s.kuyu_sayisi) hata.push('toplam sondaj tutmuyor');
  if (s.kuyu_boyu_m > veri.varsayim.hedef_kuyu_boyu_m + 0.5) hata.push('kuyu boyu hedefi aşıyor');
  if (s.akiskan_min_yillik.length !== veri.varsayim.sure_yil) hata.push('yıllık akışkan dizisi boyu');
}
const [T, H] = a.senaryolar;
if (!(H.toplam_sondaj_m < T.toplam_sondaj_m)) hata.push('hibrit daha az sondaj gerektirmeli');
global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '', querySelectorAll: () => [] };
global.LabAraclari.ghetool.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const b of ['Isı pompası kuyu boyutlandırma', 'Hibrit', 'labKuyuT', 'labKuyuY', 'Zemin ısıl iletkenliğine göre'])
    if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
