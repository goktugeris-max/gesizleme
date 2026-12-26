// GECICI deneme: portal giris sayfalarini tarayiciyla acar, hicbir alan doldurmaz.
// Hangi adreslere istek gittigini ve hangilerinin basarisiz oldugunu yazar (yalniz alan adlari).
import { chromium } from 'playwright';

const SAYFALAR = [
  'https://www.semsportal.com/',
  'https://intl.fusionsolar.huawei.com/',
  'https://eu5.fusionsolar.huawei.com/',
];

const browser = await chromium.launch();
for (const url of SAYFALAR) {
  const ctx = await browser.newContext({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const page = await ctx.newPage();
  const hostlar = new Map();
  page.on('request', (r) => { try { const h = new URL(r.url()).host; hostlar.set(h, hostlar.get(h) || 'istek'); } catch {} });
  page.on('requestfailed', (r) => { try { hostlar.set(new URL(r.url()).host, 'BASARISIZ: ' + (r.failure()?.errorText || '?')); } catch {} });
  page.on('response', (r) => { try { const h = new URL(r.url()).host; if (hostlar.get(h) === 'istek') hostlar.set(h, 'yanit ' + r.status()); } catch {} });
  const t0 = Date.now();
  let sonuc;
  try {
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(8000);
    const giris = await page.locator('input[type=password]').count();
    sonuc = `HTTP ${resp?.status()} | baslik: ${(await page.title()).slice(0, 60)} | parola kutusu: ${giris}`;
  } catch (e) {
    sonuc = 'ACILAMADI: ' + String(e.message).split('\n')[0].slice(0, 160);
  }
  console.log(`\n== ${url}  (${Date.now() - t0} ms)\n${sonuc}`);
  for (const [h, d] of hostlar) console.log(`   ${h}: ${d}`);
  await ctx.close();
}
await browser.close();
