// Laboratuvar referans çizgisi sayfası için duman testi (tarayıcısız): sahte DOM ile sayfayı çizer, metinleri denetler.
// Kullanım: python3 scripts/lab_referans_test.py --sakla /tmp/lab.json && node scripts/lab_sayfa_test.js /tmp/lab.json
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const hata = [];

// 1) Saf işlevler (module.exports)
const L = require(path.join(__dirname, '..', 'laboratuvar', 'referans-cizgisi.js'));
const S0 = veri.analizler[0].sonuclar[0];
const o = L.ozet(S0);
if (!o.toplam || o.toplam.tasarruf !== S0.yillar.reduce((t, y) => t + y.tasarruf, 0)) hata.push('ozet toplamı tutmuyor');
if (L.ayAdi('2026-11') !== 'Kas 2026') hata.push('ayAdi');
if (L.sayi(-0.04, 1) !== '0,0' || L.yuzde(-1.24) !== '−%1,2' || L.yuzde(0.01) !== '%0,0') hata.push('sayi/yuzde biçimi');
if (L.tarih('2026-12-01') !== '1 Ara 2026') hata.push('tarih');
if (L.uyumMetni({ uygun: true, cvrmse: 9, nmbe: 1 }, { cvrmse: 15, nmbe: 5 }).sinif !== 'ok') hata.push('uyumMetni ok');
if (L.uyumMetni({ uygun: false, cvrmse: 60, nmbe: 0 }, { cvrmse: 15, nmbe: 5 }).sinif !== 'hata') hata.push('uyumMetni hata');

// 2) Sahte DOM ile çizim
const el = { innerHTML: '', querySelectorAll: () => [] };
global.self = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
global.window = global;
delete require.cache[require.resolve(path.join(__dirname, '..', 'laboratuvar', 'referans-cizgisi.js'))];
// tarayıcı dalında module yoksa self.LabAraclari'na yazılır
const kod = fs.readFileSync(path.join(__dirname, '..', 'laboratuvar', 'referans-cizgisi.js'), 'utf8');
new Function('self', 'module', kod)(global, undefined);
global.LabAraclari.referans.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const beklenen of ['Enerji referans çizgisi', 'Baz yılı uyumu', 'Isıtma denge sıcaklığı', 'Yıllara göre', 'uyumu en iyi', 'labAylik', 'labTepki']) {
    if (!h.includes(beklenen)) hata.push(`sayfada yok: ${beklenen}`);
  }
  if (/undefined|NaN|%-/.test(h)) hata.push('sayfada undefined/NaN var');
  const satir = (h.match(/<tr><td>20\d\d/g) || []).length;
  if (satir !== veri.analizler[0].sonuclar.find(s => s.baz.bas.startsWith(veri.analizler[0].onerilen_baz)).yillar.length) hata.push('yıl tablosu satır sayısı');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  if (process.env.GOSTER) console.log(h);
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
