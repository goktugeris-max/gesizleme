// Sınama: node scripts/sems_tarayici_test.mjs  (ağ ve tarayıcı gerekmez; sentetik SEMS+ yanıtıyla)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sems-'));
process.env.SEMS_DURUM = path.join(tmp, 'durum.json');
fs.writeFileSync(process.env.SEMS_DURUM, JSON.stringify({
  guncelleme: '2026-12-26T16:15:30+00:00',
  kaynaklar: { GoodWe: { ok: false, hata: 'Read timed out', zaman: '2026-11-15T17:39:40+00:00' }, SMA: { ok: true, adet: 2 } },
  santraller: [
    { kaynak: 'GoodWe', kaynakId: 'eski-uuid-1', ad: 'Bornova havuz Ges', durum: 'Beklemede' },
    { kaynak: 'SMA', kaynakId: '125931', ad: 'ibbseyrekges', durum: 'Çalışıyor' },
  ],
}));
const { adayDizileri, santrallereCevir, uygula } = await import('./sems_tarayici.mjs');

const yanit = { code: 0, data: { total: 2, records: [
  { powerStationId: 'yeni-1', stationName: 'Bornova Havuz GES', capacity: 100, pac: 41250, eday: 120.5, status: 1 },
  { powerStationId: 'yeni-2', stationName: 'Seyrek İtfaiye', capacity: 25, pac: 3.2, eday: 18, status: 'Offline' },
] }, menu: [{ name: 'Ana sayfa', path: '/' }] };
const aday = adayDizileri(yanit);
assert.equal(aday.length, 1, 'yalnız santral dizisi aday olmalı');
const { santraller, kullanilan } = santrallereCevir(aday[0].dizi, '2026-12-26T12:30:00+00:00');
assert.equal(santraller.length, 2);
assert.equal(santraller[0].anlik_kw, 41.25, 'W cinsinden pac kW olmalı');
assert.equal(santraller[1].anlik_kw, 3.2);
assert.equal(santraller[0].durum, 'Çalışıyor');
assert.equal(santraller[1].durum, 'Haberleşme Yok');
assert.equal(kullanilan.gun, 'eday');

// SEMS+ portal/stations/page biçimi (alan adları 26.12.2026 gerçek oturumda görüldü; değerler sentetik)
const plus = { code: '00000', data: { total: 1, current: 1, size: 15, dataList: [
  { id: 'eski-uuid-1', name: 'Bornova havuz Ges', status: 1, installedPower: 120, pvInstallP: 121.73, productionToday: 93.4, specificYield: 0.77 },
] } };
const a2 = adayDizileri(plus);
assert.equal(a2.length, 1);
const p2 = santrallereCevir(a2[0].dizi, 'z').santraller[0];
assert.equal(p2.kaynakId, 'eski-uuid-1');
assert.equal(p2.kapasite_kwp, 121.73);
assert.equal(p2.bugun_kwh, 93.4);
assert.equal(p2.anlik_kw, null);

uygula({ zaman: '2026-12-26T12:30:00+00:00', santraller });
const d = JSON.parse(fs.readFileSync(process.env.SEMS_DURUM, 'utf8'));
const gw = d.santraller.filter((s) => s.kaynak === 'GoodWe');
assert.equal(gw.length, 2);
assert.equal(gw[0].kaynakId, 'eski-uuid-1', 'ada göre eski kimlik korunmalı');
assert.equal(gw[1].kaynakId, 'yeni-2');
assert.equal(d.santraller.filter((s) => s.kaynak === 'SMA').length, 1, 'öbür portallara dokunulmamalı');
assert.deepEqual({ ok: d.kaynaklar.GoodWe.ok, yol: d.kaynaklar.GoodWe.yol, adet: d.kaynaklar.GoodWe.adet }, { ok: true, yol: 'tarayici', adet: 2 });
assert.equal(d.kaynaklar.GoodWe.api_hata, 'Read timed out');
console.log('sems_tarayici_test: tamam');
