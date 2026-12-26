// GECICI deneme: giris sayfalarinin yapisini yazar (alan doldurmaz, giris yapmaz).
import { chromium } from 'playwright';
const browser = await chromium.launch();
for (const url of ['https://sg5.fusionsolar.huawei.com/', 'https://hk-semsplus.goodwe.com/#/login']) {
  const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Istanbul' });
  const page = await ctx.newPage();
  const xhr = new Set();
  page.on('request', (r) => { if (['xhr', 'fetch'].includes(r.resourceType())) { try { const u = new URL(r.url()); xhr.add(u.host + u.pathname); } catch {} } });
  const t0 = Date.now();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(10000);
    console.log(`\n== ${url} (${Date.now() - t0} ms) -> ${page.url().split('?')[0]} | baslik: ${await page.title()}`);
    const yapi = await page.evaluate(() => {
      const a = (el) => [el.tagName.toLowerCase(), el.type || '', 'id=' + (el.id || ''), 'ph=' + (el.placeholder || ''), String(el.className || '').slice(0, 60), (el.offsetWidth || el.offsetHeight) ? 'gorunur' : 'gizli'].join(' | ');
      return {
        inputlar: [...document.querySelectorAll('input')].map(a),
        dugmeler: [...document.querySelectorAll('button, [role=button], input[type=submit], #login-button, #btn_outerverify')].map((el) => a(el) + ' | ' + (el.innerText || el.value || '').trim().slice(0, 30)),
        onay: [...document.querySelectorAll('input[type=checkbox]')].map((el) => (el.closest('label')?.innerText || el.parentElement?.innerText || '').trim().slice(0, 80)),
        captcha_izi: !!document.querySelector('[id*=captcha i],[class*=captcha i],[id*=verif i],[class*=slider i]'),
      };
    });
    console.log(JSON.stringify(yapi, null, 1));
  } catch (e) { console.log(`\n== ${url} ACILAMADI: ${String(e.message).split('\n')[0].slice(0, 160)}`); }
  console.log('XHR:\n  ' + [...xhr].join('\n  '));
  await ctx.close();
}
await browser.close();
