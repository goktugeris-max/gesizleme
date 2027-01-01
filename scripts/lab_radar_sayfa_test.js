// Laboratuvar açık kaynak radarı sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 collector/lab_radar.py --readme <liste README.md> --cevrimdisi --cikti /tmp/radar.json && node scripts/lab_radar_sayfa_test.js /tmp/radar.json
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', 'acik-kaynak-radari.js');
const hata = [];
const L = require(dosya);
if (L.once(0) !== 'bugün' || L.once(12) !== '12 gün önce' || L.once(90) !== '3 ay önce' || L.once(730) !== '2 yıl önce') hata.push('süre biçimi');
if (L.guvenliUrl('javascript:alert(1)') !== null || L.guvenliUrl('https://github.com/a/b') !== 'https://github.com/a/b') hata.push('güvenli adres');
const P = veri.projeler;
const s1 = L.suz(P, { kategori: 'Geothermal Energy', sira: 'yildiz' });
if (!s1.length || s1.some(p => p.kategori !== 'Geothermal Energy')) hata.push('kategori süzgeci');
for (let i = 1; i < s1.length; i++) if ((s1[i - 1].yildiz ?? -1) < (s1[i].yildiz ?? -1)) { hata.push('yıldız sırası'); break; }
if (L.suz(P, { ara: 'pvlib', sira: 'yildiz' }).every(p => !/pvlib/i.test(p.ad + p.aciklama))) hata.push('arama');
if (L.suz(P, { durgunGizle: true }).some(p => p.durgun)) hata.push('durgun süzgeci');
const kutular = {};
global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: id => (kutular[id] = kutular[id] || { innerHTML: '', addEventListener() {} }) };
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '' };
global.LabAraclari.radar.ciz(el).then(() => {
  const h = el.innerHTML + kutular.radTablo.innerHTML;
  for (const b of ['Açık kaynak radarı', 'open-sustainable-technology', 'CC BY 4.0', 'Taranan proje', 'Kullandıklarımız', 'Tüm projeler', 'radKat', 'rel="noopener noreferrer"'])
    if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
