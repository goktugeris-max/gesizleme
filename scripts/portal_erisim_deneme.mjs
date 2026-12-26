// GECICI deneme: SEMS+ giris sayfasinin yapisini yazar (alan doldurmaz, giris yapmaz).
import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Istanbul' });
const page = await ctx.newPage();
const xhr = new Set();
page.on('request', (r) => { if (['xhr', 'fetch'].includes(r.resourceType())) { const u = new URL(r.url()); xhr.add(u.host + u.pathname); } });
await page.goto('https://www.semsportal.com/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(10000);
console.log('URL:', page.url().split('?')[0], '| baslik:', await page.title());
const yapi = await page.evaluate(() => {
  const a = (el) => ({ tag: el.tagName.toLowerCase(), type: el.type || '', name: el.name || '', id: el.id || '', ph: el.placeholder || '', cls: String(el.className || '').slice(0, 80), gorunur: !!(el.offsetWidth || el.offsetHeight) });
  return {
    inputlar: [...document.querySelectorAll('input')].map(a),
    dugmeler: [...document.querySelectorAll('button, [role=button], input[type=submit]')].map((el) => ({ ...a(el), metin: (el.innerText || el.value || '').trim().slice(0, 40) })),
    iframeler: [...document.querySelectorAll('iframe')].map((f) => (f.src || '').split('?')[0]),
    onay_kutulari: [...document.querySelectorAll('input[type=checkbox]')].map((el) => (el.closest('label')?.innerText || el.parentElement?.innerText || '').trim().slice(0, 80)),
    captcha_izi: !!document.querySelector('[id*=captcha i],[class*=captcha i],[id*=nc_ i],[class*=slider i],[id*=aliyun i]'),
  };
});
console.log(JSON.stringify(yapi, null, 1));
console.log('XHR:', [...xhr].join('\n  '));
await browser.close();
