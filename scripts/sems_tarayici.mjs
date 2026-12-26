// GoodWe SEMS+ tarayıcı yedeği (günde bir kez; yalnız API çekimi çalışmıyorsa).
//
// Neden: collector/collect.py'deki eski SEMS API'si (hk.semsportal.com) 15.11.2026'dan beri giriş sonrası veri
// isteklerinde zaman aşımına düşüyor; hesap yeni SEMS+ portalında (hk-semsplus.goodwe.com). Bu betik Playwright
// ile SEMS+ web portalına GOODWE_USER / GOODWE_PASS (mevcut GitHub Secrets) ile girer, portalın kendi
// yüklediği santral listesini okur ve data/durum.json'daki GoodWe bölümünü günceller.
//
// Kurallar (kullanıcı kararı 26.12.2026: "günlük bir kontrol yeterli, çok zorlamadan"):
//  - Günde tek giriş, yeniden deneme döngüsü yok. Art arda 2 hatadan sonra zamanlanmış çalışma giriş denemez
//    (hesap kilitlenmesin); Actions'tan elle çalıştırınca yeniden dener.
//  - Doğrulama kodu, kaydırmalı/resimli doğrulama (captcha) ya da onay kutusu çıkarsa AŞILMAZ: hata yazılıp çıkılır.
//    "Hizmet sözleşmesi" kutusu otomatik İŞARETLENMEZ.
//  - Depo herkese açık: günlüğe yalnız sayılar, istek yolları ve alan ADLARI yazılır; değer, santral adı,
//    kullanıcı adı, token yazılmaz.
//
// Kullanım:
//   node scripts/sems_tarayici.mjs                 -> çek, sonucu /tmp/sems_sonuc.json'a ve data/'ya yaz
//   node scripts/sems_tarayici.mjs --uygula DOSYA  -> önceden çekilmiş sonucu güncel data/durum.json'a uygula
//                                                    (commit adımında main yeniden alındıktan sonra)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DURUM = process.env.SEMS_DURUM || path.join(ROOT, 'data', 'durum.json');
const DURUM_TARAYICI = process.env.SEMS_DURUM_TARAYICI || path.join(ROOT, 'data', 'sems_tarayici.json');
const SONUC_TMP = process.env.SEMS_SONUC || '/tmp/sems_sonuc.json';
const BASE = (process.env.SEMS_PLUS_URL || 'https://hk-semsplus.goodwe.com').replace(/\/+$/, '');
const ELLE = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
const ARDISIK_LIMIT = 2;

const okuJson = (p, yedek) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return yedek; } };
const yazJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); };
const norm = (s) => String(s || '').toLocaleLowerCase('tr-TR')
  .replace(/[çÇ]/g, 'c').replace(/[ğĞ]/g, 'g').replace(/[ıİ]/g, 'i').replace(/[öÖ]/g, 'o').replace(/[şŞ]/g, 's').replace(/[üÜ]/g, 'u')
  .replace(/\bges\b/g, '').replace(/[^a-z0-9]/g, '');

// ---------------------------------------------------------------- durum.json'a uygulama
export function uygula(sonuc) {
  const d = okuJson(DURUM, { guncelleme: null, kaynaklar: {}, santraller: [] });
  const eskiGw = (d.santraller || []).filter((s) => s.kaynak === 'GoodWe');
  // Panel santralleri kaynakId ile eşler: SEMS+ kimliği eski SEMS kimliğinden farklıysa, ada göre eskisini koru
  // (yoksa panelde aynı santral ikinci kez eklenir).
  const adaGore = new Map(eskiGw.map((s) => [norm(s.ad), s.kaynakId]));
  const yeniGw = sonuc.santraller.map((s) => ({ ...s, kaynakId: adaGore.get(norm(s.ad)) || s.kaynakId }));
  d.santraller = (d.santraller || []).filter((s) => s.kaynak !== 'GoodWe').concat(yeniGw);
  const onceki = (d.kaynaklar || {}).GoodWe || {};
  d.kaynaklar = d.kaynaklar || {};
  d.kaynaklar.GoodWe = {
    ok: true, yol: 'tarayici', zaman: sonuc.zaman, adet: yeniGw.length,
    ...(onceki.hata || onceki.api_hata ? { api_hata: onceki.api_hata || onceki.hata } : {}),
  };
  yazJson(DURUM, d);
  const eslesen = yeniGw.filter((s) => eskiGw.some((e) => e.kaynakId === s.kaynakId)).length;
  console.log(`durum.json güncellendi: GoodWe ${yeniGw.length} santral (${eslesen} tanesi eski kayıtla eşleşti).`);
}

// ---------------------------------------------------------------- santral listesini yanıtlardan bulma
const ANAHTAR = {
  id: ['powerStationId', 'powerstation_id', 'powerstationId', 'stationId', 'plantId', 'psId', 'id'],
  ad: ['stationName', 'stationname', 'powerStationName', 'powerstation_name', 'plantName', 'name'],
  kapasite: ['pvInstallP', 'capacity', 'installedPower', 'installedCapacity', 'capacityKw', 'capacity_kw', 'totalCapacity'],
  guc: ['pac', 'currentPower', 'realTimePower', 'outputPower', 'power_now', 'activePower'],
  gun: ['productionToday', 'eday', 'eDay', 'todayGeneration', 'todayEnergy', 'dayGeneration', 'todayPower', 'today_power', 'day_power', 'dailyGeneration'],
  durum: ['status', 'stationStatus', 'powerstation_status', 'runStatus', 'state'],
};
const ilk = (o, adlar) => { for (const k of adlar) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return [k, o[k]]; return [null, null]; };
const sayi = (v) => { const n = Number(String(v ?? '').replace(/[^\d.\-]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.round(n * 100) / 100 : null; };

export function adayDizileri(kok, yol = '$', cikti = []) {
  if (Array.isArray(kok)) {
    const nesneler = kok.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    if (nesneler.length) {
      const o = nesneler[0];
      const puan = (ilk(o, ANAHTAR.id)[0] ? 1 : 0) + (ilk(o, ANAHTAR.ad)[0] ? 1 : 0)
        + (ilk(o, ANAHTAR.guc)[0] ? 1 : 0) + (ilk(o, ANAHTAR.gun)[0] ? 1 : 0) + (ilk(o, ANAHTAR.durum)[0] ? 0.5 : 0);
      if (ilk(o, ANAHTAR.ad)[0] && puan >= 2.5) cikti.push({ yol, dizi: nesneler, puan });
    }
    kok.slice(0, 3).forEach((x, i) => adayDizileri(x, `${yol}[${i}]`, cikti));
  } else if (kok && typeof kok === 'object') {
    for (const [k, v] of Object.entries(kok)) adayDizileri(v, `${yol}.${k}`, cikti);
  }
  return cikti;
}

function durumCevir(v) {
  const n = Number(v);
  if (String(v).trim() !== '' && Number.isFinite(n)) return ({ 1: 'Çalışıyor', 0: 'Beklemede', '-1': 'Haberleşme Yok', 2: 'Arızalı' })[n] || 'Kontrol Edilmedi';
  const s = String(v || '').toLowerCase();
  if (/fault|error|alarm|abnormal/.test(s)) return 'Arızalı';
  if (/offline|disconnect|no.?comm/.test(s)) return 'Haberleşme Yok';
  if (/wait|standby|idle/.test(s)) return 'Beklemede';
  if (/normal|generat|running|online|work/.test(s)) return 'Çalışıyor';
  return 'Kontrol Edilmedi';
}

export function santrallereCevir(dizi, zaman) {
  const kullanilan = {};
  const not = (alan, k) => { if (k) kullanilan[alan] = k; };
  const sonuc = dizi.map((o) => {
    const [kId, id] = ilk(o, ANAHTAR.id); not('id', kId);
    const [kAd, ad] = ilk(o, ANAHTAR.ad); not('ad', kAd);
    const [kKap, kap] = ilk(o, ANAHTAR.kapasite); not('kapasite', kKap);
    const [kGuc, guc] = ilk(o, ANAHTAR.guc); not('guc', kGuc);
    const [kGun, gun] = ilk(o, ANAHTAR.gun); not('gun', kGun);
    const [kDur, dur] = ilk(o, ANAHTAR.durum); not('durum', kDur);
    const kapKw = sayi(kap);
    let gucKw = sayi(guc);
    // Eski SEMS'te pac W cinsindendi; kurulu gücün 2 katını aşan değer W kabul edilir (DOĞRULANMADI).
    if (gucKw != null && kapKw && gucKw > kapKw * 2) gucKw = Math.round(gucKw / 10) / 100;
    return {
      kaynak: 'GoodWe', kaynakId: String(id ?? ad), ad: String(ad ?? id),
      kapasite_kwp: kapKw, durum: dur == null ? 'Kontrol Edilmedi' : durumCevir(dur),
      anlik_kw: gucKw, bugun_kwh: sayi(gun), invertorler: [], zaman, yol: 'tarayici',
    };
  });
  return { santraller: sonuc, kullanilan };
}

// ---------------------------------------------------------------- tarayıcıyla giriş ve okuma
async function cek() {
  const USER = process.env.GOODWE_USER, PASS = process.env.GOODWE_PASS;
  if (!USER || !PASS) throw new Error('GOODWE_USER / GOODWE_PASS tanımlı değil (GitHub > Settings > Secrets and variables > Actions).');
  const { chromium } = await import('playwright');
  const kesif = { yanitlar: [] };
  const yanitlar = [];
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Istanbul' });
    const page = await ctx.newPage();
    const tabanHost = new URL(BASE).host;
    page.on('response', async (r) => {
      try {
        const u = new URL(r.url());
        if (!/goodwe\.com|semsportal\.com/.test(u.host)) return;
        if (!['xhr', 'fetch'].includes(r.request().resourceType())) return;
        if (!(r.headers()['content-type'] || '').includes('json')) return;
        const j = await r.json();
        yanitlar.push({ yol: u.host === tabanHost ? u.pathname : u.host + u.pathname, j });
      } catch {}
    });

    await page.goto(BASE + '/#/login', { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('#account', { timeout: 60000 });
    await page.fill('#account', USER);
    await page.fill('#pwd', PASS);

    // Hizmet sözleşmesi kutusu: durumu okunur, İŞARETLENMEZ.
    const sozlesme = await page.evaluate(() => {
      const kutu = [...document.querySelectorAll('input[type=checkbox]')]
        .find((el) => /agree|agreement|sözleşme|sozlesme/i.test(el.closest('label')?.innerText || el.parentElement?.innerText || ''));
      return kutu ? (kutu.checked ? 'isaretli' : 'isaretsiz') : 'yok';
    });
    console.log('Hizmet sözleşmesi kutusu:', sozlesme);

    await page.locator('button:has-text("Login"), button:has-text("Giriş"), button:has-text("Log in")').first().click();
    const sonucGiris = await Promise.race([
      page.waitForFunction(() => !/#\/login/.test(location.hash), null, { timeout: 45000 }).then(() => 'ok'),
      page.waitForSelector('[id*=captcha i]:visible, [class*=captcha i]:visible, [class*=slider i]:visible, [id*=nc_]:visible, [class*=verif i]:visible', { timeout: 45000 }).then(() => 'captcha'),
      page.waitForSelector('.ant-message-error, .ant-message-warning, .ant-form-item-explain-error, .ant-modal-confirm', { timeout: 45000 }).then(() => 'uyari'),
    ]).catch(() => 'zaman_asimi');

    if (sonucGiris !== 'ok') {
      // Sayfadaki uyarı metni yalnız anahtar kelime olarak sınıflanır (metin günlüğe yazılmaz).
      const metin = await page.evaluate(() => (document.querySelector('.ant-message, .ant-form-item-explain-error, .ant-modal-confirm')?.innerText || '')).catch(() => '');
      let neden = 'bilinmiyor';
      if (sonucGiris === 'captcha') neden = 'doğrulama (captcha / kaydırmalı doğrulama) istendi';
      else if (/agree|agreement|sözleşme|policy|terms/i.test(metin)) neden = 'hizmet sözleşmesi onayı istendi (otomatik onaylanmaz)';
      else if (/password|account|parola|şifre|incorrect|wrong|error/i.test(metin)) neden = 'kullanıcı adı ya da parola kabul edilmedi';
      else if (/verif|code|kod/i.test(metin)) neden = 'doğrulama kodu istendi';
      else if (sonucGiris === 'zaman_asimi') neden = 'giriş 45 sn içinde tamamlanmadı';
      throw new Error(`SEMS+ girişi tamamlanamadı: ${neden} (sözleşme kutusu: ${sozlesme}).`);
    }
    console.log('SEMS+ girişi tamam.');

    // SEMS+ santral listesi (26.12.2026 GME'nin oturumunda görüldü): hk-gateway.semsportal.com POST
    // /web/sems/sems-plant/api/portal/stations/page -> data.dataList[] {id (eski SEMS kimliğiyle aynı), name, status, pvInstallP (kWp),
    // productionToday (kWh)}; anlık güç alanı listede yok. İstekler X-Signature ile imzalı: doğrudan API yerine sayfanın kendi isteği okunur.
    // Açılış sayfası santral listesini kendisi yükler; birkaç saniye bekle. Bulunamazsa liste sayfasını dene.
    await page.waitForTimeout(15000);
    let aday = yanitlar.flatMap((y) => adayDizileri(y.j).map((a) => ({ ...a, kaynak: y.yol })));
    if (!aday.length) {
      for (const h of ['#/station_monitor', '#/plant/list', '#/home']) {
        await page.goto(BASE + '/' + h, { waitUntil: 'load', timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(8000);
        aday = yanitlar.flatMap((y) => adayDizileri(y.j).map((a) => ({ ...a, kaynak: y.yol })));
        if (aday.length) break;
      }
    }
    // Keşif bilgisi: yalnız istek yolları ve alan adları (değer yok)
    kesif.yanitlar = [...new Set(yanitlar.map((y) => y.yol))].slice(0, 40);
    kesif.adaylar = aday.slice(0, 5).map((a) => ({ kaynak: a.kaynak, yol: a.yol, adet: a.dizi.length, puan: a.puan, alanlar: Object.keys(a.dizi[0]).slice(0, 60) }));
    console.log('Görülen JSON yanıtları:\n  ' + kesif.yanitlar.join('\n  '));
    console.log('Santral listesi adayları:', JSON.stringify(kesif.adaylar, null, 1));
    if (!aday.length) throw new Error('Giriş yapıldı ama santral listesi yanıtlarda bulunamadı (keşif bilgisi data/sems_tarayici.json içinde).');

    aday.sort((a, b) => b.puan - a.puan || b.dizi.length - a.dizi.length);
    const zaman = new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
    const { santraller, kullanilan } = santrallereCevir(aday[0].dizi, zaman);
    kesif.secilen = { kaynak: aday[0].kaynak, yol: aday[0].yol, kullanilan_alanlar: kullanilan };
    console.log(`Seçilen liste: ${aday[0].kaynak} ${aday[0].yol}, ${santraller.length} santral; alanlar: ${JSON.stringify(kullanilan)}`);
    return { zaman, santraller, kesif };
  } catch (e) {
    e.kesif = kesif;
    throw e;
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- ana akış
async function main() {
  const i = process.argv.indexOf('--uygula');
  if (i > -1) {
    const dosya = process.argv[i + 1] || SONUC_TMP;
    if (!fs.existsSync(dosya)) { console.log('Uygulanacak sonuç yok.'); return; }
    uygula(okuJson(dosya));
    return;
  }

  const d = okuJson(DURUM, { kaynaklar: {} });
  const gw = (d.kaynaklar || {}).GoodWe;
  if (!ELLE && gw && gw.ok && gw.yol !== 'tarayici') {
    console.log('GoodWe API çekimi çalışıyor; tarayıcı yedeğine gerek yok.');
    return;
  }
  const durum = okuJson(DURUM_TARAYICI, {});
  if (!ELLE && (durum.ardisik_hata || 0) >= ARDISIK_LIMIT) {
    console.log(`Devre kesici: art arda ${durum.ardisik_hata} hata. Zamanlanmış deneme durdu; Actions'tan elle çalıştırınca yeniden denenir.`);
    return;
  }

  const simdi = new Date().toISOString();
  try {
    const sonuc = await cek();
    if (!sonuc.santraller.length) throw Object.assign(new Error('Santral listesi boş geldi.'), { kesif: sonuc.kesif });
    yazJson(SONUC_TMP, { zaman: sonuc.zaman, santraller: sonuc.santraller });
    uygula(sonuc);
    yazJson(DURUM_TARAYICI, { son_deneme: simdi, son_basari: simdi, ardisik_hata: 0, son_hata: null, adet: sonuc.santraller.length, kesif: sonuc.kesif });
    console.log(`OK: ${sonuc.santraller.length} santral.`);
  } catch (e) {
    console.error('HATA:', e.message);
    yazJson(DURUM_TARAYICI, { ...durum, son_deneme: simdi, ardisik_hata: (durum.ardisik_hata || 0) + 1, son_hata: e.message.slice(0, 200), ...(e.kesif ? { kesif: e.kesif } : {}) });
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
