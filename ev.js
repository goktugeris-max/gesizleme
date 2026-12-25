/* Elektrikli araçlar (Su & Akaryakıt → "Elektrikli araçlar" alt sekmesi; 25.12.2026, kullanıcı isteği):
 * Makine İkmal, Bakım ve Onarım Dairesi Başkanlığı'nın aylık "Elektrikli Taşıtlar … Km Raporu"ndaki araç bazlı km değerleri.
 * Gösterilenler: seçili ayın toplam km'si, araç sayısı, araç başı ortalama, düşük kullanılan araçlar, daire başkanlığı kırılımı,
 * en çok/en az kullanılan araçlar, araç tablosu (+ CSV), birden çok ay varsa aylık eğilim; motorinli muadile göre kaçınılan CO₂
 * (ve fiyat girilirse yakıt-elektrik maliyet farkı) VARSAYIMLA hesaplanır, varsayımlar sekmede değiştirilebilir (yalnız bu tarayıcı).
 *
 * Veri: data/ev_km.enc.json, ŞİFRELİ (Elektrik/ISO ile aynı parola, oturumda 'elp'), SifreliVeri ile (ad 'ev_km'). Plaka ve
 * müdürlük bazlı kullanım iç veri sayıldığı için depo herkese açık olduğundan düz konmaz. Dosya ay anahtarlıdır:
 *   { tur: 'ev_km', surum: 1, olusturma, aylar: { '2026-11': { donem: { bas, bit }, baslik, araclar: [{ plaka, daire, mudurluk, marka, model, cins, yil, km }] } } }
 * Yeni ay: araclar/ev-km-yukle.html aylık Excel'i okur, yayındaki dosyayı parolayla açar, ayı ekler (aynı ay varsa üzerine yazar), yeniden şifreler.
 * Yayında dosya yokken sekmedeki "Excel'den aç" Excel'i yalnız tarayıcıda gösterir (kaydedilmez).
 *
 * Saf hesap (sayi, donemBul, aydanOku, birlestir, dogrula, ayOzet) Node'da da çalışır: node scripts/ev_km_test.js
 */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.EvArac = m;
})(typeof self !== 'undefined' ? self : this, function () {
  const AY_AD = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const AY_KISA = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  // Varsayımlar (kaçınılan CO₂ ve maliyet tahmini için). Ölçülmüş değer DEĞİLDİR; sekmede değiştirilebilir.
  const VARSAYILAN = {
    kwh_km: 0.19,          // Renault Zoe: üretici değeri ~17 kWh/100 km, şarj kaybı (~%10) eklenmiş
    motorin_l100: 6.0,     // aynı görevdeki motorinli binek araç, şehir içi
    motorin_kg_l: 2.69,    // panelde kullanılan motorin faktörü (kurumsal emisyon raporundan geri hesap)
    sebeke_kg_kwh: 0.469,  // panelde kullanılan şebeke elektriği faktörü
    motorin_tl_l: null,    // fiyat girilmezse maliyet hesaplanmaz
    elektrik_tl_kwh: null,
    dusuk_km: 500,         // ayda bu km'nin altında kalan araç "düşük kullanım" sayılır
  };

  const norm = (s) => String(s == null ? '' : s).toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
  const yuvarla = (v, b) => { const k = Math.pow(10, b == null ? 1 : b); return Math.round(v * k) / k; };

  /** Sayı okur: 1234.5, "1.234,5", "1234,5", "653.60000000000014" (Excel kayan nokta artığı) → sayı; okunamazsa NaN. */
  function sayi(v) {
    if (typeof v === 'number') return v;
    let s = String(v == null ? '' : v).replace(/\s/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
    else if (s.includes(',')) s = s.replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  /** Rapor dönemini bulur ("01.11.2026 - 30.11.2026"); önce başlık satırları, yoksa dosya adı. */
  function donemBul(satirlar, dosyaAdi) {
    const re = /(\d{1,2})\.(\d{1,2})\.(\d{4})\s*[-–]\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/;
    const metinler = (satirlar || []).slice(0, 12).map((r) => (r || []).join(' ')).concat([String(dosyaAdi || '')]);
    for (const t of metinler) {
      const x = re.exec(t);
      if (!x) continue;
      const iki = (n) => String(n).padStart(2, '0');
      const bas = `${x[3]}-${iki(x[2])}-${iki(x[1])}`, bit = `${x[6]}-${iki(x[5])}-${iki(x[4])}`;
      const sonGun = new Date(Date.UTC(+x[6], +x[5], 0)).getUTCDate();   // bitiş ayının son günü
      const tamAy = +x[1] === 1 && x[2] === x[5] && x[3] === x[6] && +x[4] === sonGun;
      return { bas, bit, anahtar: bas.slice(0, 7), tamAy };
    }
    return null;
  }

  /** Aylık km raporu satırlarını (sayfa → satır dizisi; SheetJS sheet_to_json header:1) okur. */
  function aydanOku(satirlar, dosyaAdi) {
    const hatalar = [], uyarilar = [];
    const bi = (satirlar || []).findIndex((r) => (r || []).some((c) => norm(c) === 'plaka') && (r || []).some((c) => /\bkm\b/.test(norm(c))));
    if (bi < 0) return { hatalar: ['Başlık satırı bulunamadı ("Plaka" ve "Toplam Km" sütunları olmalı).'], uyarilar };
    const bas = satirlar[bi].map(norm);
    const sutun = (f) => bas.findIndex(f);
    const S = {
      daire: sutun((c) => c.startsWith('daire')), mudurluk: sutun((c) => c.startsWith('müdürlük') || c.startsWith('mudurluk')),
      plaka: sutun((c) => c === 'plaka'), marka: sutun((c) => c === 'marka'), model: sutun((c) => c === 'model'),
      cins: sutun((c) => c === 'cins'), yil: sutun((c) => c.includes('model yılı') || c.includes('model yili')),
      km: sutun((c) => /\bkm\b/.test(c)),
    };
    const donem = donemBul(satirlar.slice(0, bi + 1), dosyaAdi);
    if (!donem) hatalar.push('Rapor dönemi bulunamadı (başlıkta "01.11.2026 - 30.11.2026" gibi bir tarih aralığı ya da dosya adında tarih olmalı).');
    else if (!donem.tamAy) uyarilar.push(`Dönem tam bir takvim ayı değil (${donem.bas} – ${donem.bit}); ay anahtarı ${donem.anahtar} olarak alındı.`);
    const al = (r, k) => (S[k] >= 0 ? String(r[S[k]] == null ? '' : r[S[k]]).replace(/\s+/g, ' ').trim() : '');
    const araclar = [], gorulen = new Set();
    for (let i = bi + 1; i < satirlar.length; i++) {
      const r = satirlar[i] || [];
      const plaka = al(r, 'plaka').toLocaleUpperCase('tr-TR').replace(/\s/g, '');
      if (!plaka) continue;
      if (!/^\d{2}[A-ZÇĞİÖŞÜ]{1,3}\d{2,5}$/.test(plaka)) { uyarilar.push(`${i + 1}. satır atlandı: "${plaka}" plaka gibi görünmüyor.`); continue; }
      const km = sayi(S.km >= 0 ? r[S.km] : '');
      if (!isFinite(km) || km < 0) { hatalar.push(`${plaka}: km değeri okunamadı (${S.km >= 0 ? r[S.km] : 'sütun yok'}).`); continue; }
      if (gorulen.has(plaka)) { hatalar.push(`${plaka} plakası listede iki kez var.`); continue; }
      gorulen.add(plaka);
      const yil = parseInt(al(r, 'yil'), 10);
      araclar.push({ plaka, daire: al(r, 'daire') || 'Belirtilmemiş', mudurluk: al(r, 'mudurluk'), marka: al(r, 'marka'), model: al(r, 'model'), cins: al(r, 'cins'), yil: isFinite(yil) ? yil : null, km: yuvarla(km, 1) });
    }
    if (!araclar.length) hatalar.push('Hiç araç satırı okunamadı.');
    const baslik = satirlar.slice(0, bi).map((r) => (r || []).filter((c) => String(c).trim()).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ');
    return { anahtar: donem ? donem.anahtar : null, donem: donem ? { bas: donem.bas, bit: donem.bit } : null, baslik, araclar, hatalar, uyarilar };
  }

  /** Ayı veri dosyasına ekler (aynı ay varsa üzerine yazar). Yeni nesne döner; girdi değişmez. */
  function birlestir(D, ay) {
    const Y = D ? JSON.parse(JSON.stringify(D)) : { tur: 'ev_km', surum: 1, aylar: {} };
    Y.tur = 'ev_km'; Y.surum = Y.surum || 1; Y.aylar = Y.aylar || {};
    Y.aylar[ay.anahtar] = { donem: ay.donem, baslik: ay.baslik || '', araclar: ay.araclar };
    return Y;
  }

  /** Veri dosyasını denetler; sorun listesi döner (boşsa geçerli). */
  function dogrula(D) {
    const h = [];
    if (!D || typeof D !== 'object' || D.tur !== 'ev_km') return ['Dosya elektrikli araç km verisi değil (tur: "ev_km" olmalı).'];
    if (!D.aylar || typeof D.aylar !== 'object' || !Object.keys(D.aylar).length) return ['Dosyada hiç ay yok.'];
    for (const [k, a] of Object.entries(D.aylar)) {
      if (!/^\d{4}-\d{2}$/.test(k)) h.push(`"${k}" geçerli bir ay anahtarı değil (YYYY-AA).`);
      if (!a || !Array.isArray(a.araclar) || !a.araclar.length) { h.push(`${k}: araç listesi boş.`); continue; }
      const p = new Set();
      a.araclar.forEach((x, i) => {
        if (!x || !x.plaka) h.push(`${k}: ${i + 1}. araçta plaka yok.`);
        else if (p.has(x.plaka)) h.push(`${k}: ${x.plaka} iki kez var.`); else p.add(x.plaka);
        if (!x || typeof x.km !== 'number' || !isFinite(x.km) || x.km < 0) h.push(`${k}: ${(x && x.plaka) || i + 1} km değeri geçersiz.`);
      });
    }
    return h;
  }

  const aylar = (D) => (D && D.aylar ? Object.keys(D.aylar).sort() : []);
  const ayEtiket = (k) => { const [y, a] = String(k).split('-').map(Number); return a ? `${AY_AD[a - 1]} ${y}` : String(k); };
  const ayKisa = (k) => { const [y, a] = String(k).split('-').map(Number); return a ? `${AY_KISA[a - 1]} ${y}` : String(k); };
  const varsayim = (v) => Object.assign({}, VARSAYILAN, v || {});

  /** Seçili ayın göstergeleri. Varsayımlarla kaçınılan motorin, şarj elektriği, CO₂ ve (fiyat varsa) maliyet farkı. */
  function ayOzet(ay, vars) {
    const V = varsayim(vars), A = (ay && ay.araclar) || [];
    const km = A.reduce((t, x) => t + x.km, 0), n = A.length;
    const sirali = A.slice().sort((a, b) => b.km - a.km || a.plaka.localeCompare(b.plaka));
    const kmSira = sirali.map((x) => x.km).reverse();
    const medyan = n ? (n % 2 ? kmSira[(n - 1) / 2] : (kmSira[n / 2 - 1] + kmSira[n / 2]) / 2) : 0;
    const grup = (alan) => {
      const g = new Map();
      A.forEach((x) => { const k = x[alan] == null || x[alan] === '' ? 'Belirtilmemiş' : x[alan]; const o = g.get(k) || { ad: k, arac: 0, km: 0 }; o.arac++; o.km += x.km; g.set(k, o); });
      return [...g.values()].map((o) => Object.assign(o, { km: yuvarla(o.km, 1), ort: o.km / o.arac, pay: km ? o.km / km : 0 })).sort((a, b) => b.km - a.km);
    };
    const kwh = km * V.kwh_km, motorinL = km * V.motorin_l100 / 100;
    const co2Kg = motorinL * V.motorin_kg_l - kwh * V.sebeke_kg_kwh;
    const fiyatVar = V.motorin_tl_l > 0 && V.elektrik_tl_kwh > 0;
    return {
      km: yuvarla(km, 1), arac: n, ort: n ? km / n : 0, medyan,
      enCok: sirali.slice(0, 5), enAz: sirali.slice(-5).reverse(),
      dusuk: sirali.filter((x) => x.km < V.dusuk_km).reverse(),
      daire: grup('daire'), yil: grup('yil').sort((a, b) => String(b.ad).localeCompare(String(a.ad))),
      tahmin: { kwh, motorinL, co2Kg, kgKm: km ? co2Kg / km : 0,
        maliyet: fiyatVar ? { motorinTl: motorinL * V.motorin_tl_l, elektrikTl: kwh * V.elektrik_tl_kwh, farkTl: motorinL * V.motorin_tl_l - kwh * V.elektrik_tl_kwh } : null },
      V,
    };
  }

  /** Aylık eğilim (birden çok ay olduğunda). */
  function egilim(D, vars) {
    return aylar(D).map((k) => { const o = ayOzet(D.aylar[k], vars); return { ay: k, km: o.km, arac: o.arac, ort: o.ort, co2Kg: o.tahmin.co2Kg }; });
  }

  const hesap = { VARSAYILAN, sayi, donemBul, aydanOku, birlestir, dogrula, aylar, ayEtiket, ayKisa, ayOzet, egilim };
  if (typeof document === 'undefined') return hesap;   // Node: yalnız saf hesap

  // ======================= tarayıcı =======================
  const AD = 'ev_km', YOL = 'data/ev_km.enc.json', VARS_ANAHTAR = 'ev_varsayim_v1';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (v, b) => (v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: b || 0, minimumFractionDigits: b || 0 }));
  const yuzde = (v) => (v == null || !isFinite(v) ? '—' : '%' + (v * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
  const fark = (v) => (v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '') + (v * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '%');
  const oturum = (k, v) => { try { return v === undefined ? sessionStorage.getItem(k) : (v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v)); } catch (e) { return null; } };
  const vurgu = () => (window.TV ? TV() : '#17427a');

  let D = null, gecici = false, durum = 'bos', hataMetni = '', secAy = null, arama = '', kapEl = null;
  let V = {};
  try { V = JSON.parse(localStorage.getItem(VARS_ANAHTAR) || '{}') || {}; } catch (e) { V = {}; }
  const grafik = {};
  function cizGrafik(id, yapi) {
    if (grafik[id]) { grafik[id].destroy(); delete grafik[id]; }
    const el = document.getElementById(id);
    if (el && window.Chart) grafik[id] = new Chart(el, yapi);
  }
  const kart = (b, v, alt, renk) => `<div class="glass-card p-4"><div class="text-[11px] text-slate-400">${b}</div><div class="text-2xl font-bold mt-1 ${renk || 'text-white'}">${v}</div><div class="text-[11px] text-slate-500 mt-1">${alt}</div></div>`;
  const birim = (t) => ` <span class="text-sm font-medium text-slate-400">${t}</span>`;

  async function yukle() {
    if (D) { durum = 'hazir'; return; }
    if (!window.SifreliVeri) { durum = 'yok'; return; }
    try {
      if (!(await SifreliVeri.var(AD, YOL))) { durum = 'yok'; return; }
      const p = oturum('elp');
      if (!p) { durum = 'parola'; return; }
      D = await SifreliVeri.coz(AD, YOL, p);
      durum = 'hazir';
    } catch (e) { durum = 'parola'; hataMetni = 'Parola bu dosyayı açmadı.'; }
  }

  function betikYukle(src, hazir) {
    if (hazir()) return Promise.resolve();
    return new Promise((ok, hata) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => hata(new Error('Excel okuyucu yüklenemedi (internet bağlantısı?)')); document.head.appendChild(s); });
  }

  function excelDugme() {
    return `<label class="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer hover:text-white">
      <i data-lucide="file-spreadsheet" class="w-4 h-4"></i>Excel'den aç (yalnız bu tarayıcıda)<input type="file" accept=".xlsx,.xls,.csv,.txt" class="hidden" onchange="EvArac.excel(this)"></label>`;
  }

  function bosEkran() {
    const el = kapEl; if (!el) return;
    if (durum === 'parola') {
      el.innerHTML = `<form id="evGiris" class="max-w-sm mx-auto my-10 bg-slate-800/60 border border-slate-700 rounded-xl p-5 space-y-3">
        <div class="flex items-center gap-2 text-amber-300 font-semibold"><i data-lucide="lock" class="w-4 h-4"></i> Yönetici girişi</div>
        <p class="text-xs text-slate-400">Elektrikli araç km verisi şifreli saklanır. Görmek için parolayı girin (Elektrik ve ISO 50001 ile aynı parola).</p>
        <input id="evParola" type="password" autocomplete="current-password" class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm" placeholder="Parola" />
        <p class="text-xs text-rose-400 ${hataMetni ? '' : 'hidden'}">${esc(hataMetni)}</p>
        <button class="w-full bg-amber-500 hover:bg-amber-400 text-slate-900 font-semibold rounded-lg py-2 text-sm">Giriş</button></form>
        <div class="max-w-sm mx-auto -mt-6 mb-10 text-center space-y-2"><p class="text-[11px] text-slate-500">Yayınlamadan önce aylık Excel'e bakmak için (dosya bilgisayardan çıkmaz, kaydedilmez):</p><div>${excelDugme()}</div></div>`;
      document.getElementById('evGiris').onsubmit = async (ev) => {
        ev.preventDefault();
        const p = document.getElementById('evParola').value;
        try { D = await SifreliVeri.coz(AD, YOL, p); oturum('elp', p); durum = 'hazir'; hataMetni = ''; gecici = false; ciz(); } catch (e) { hataMetni = 'Parola yanlış.'; bosEkran(); }
      };
    } else {
      el.innerHTML = `<div class="glass-card rounded-xl p-6 max-w-2xl mx-auto my-6 space-y-3">
        <h2 class="text-lg font-semibold text-white">Elektrikli araçlar</h2>
        <p class="text-sm text-slate-300">Km verisi henüz yayında değil. Makine İkmal'in aylık "Elektrikli Taşıtlar Km Raporu" Excel'ini
          <a class="underline" href="araclar/ev-km-yukle.html">EV km yükleme aracı</a> ile Elektrik parolasıyla şifreleyip GitHub'da <code>data/</code> klasörüne yükleyin.</p>
        <p class="text-sm text-slate-400">Yayınlamadan önce görmek için Excel'i buradan açabilirsiniz; dosya bilgisayarınızdan dışarı gönderilmez ve kaydedilmez.</p>
        <div>${excelDugme()}</div>${hataMetni ? `<p class="text-xs text-rose-400 whitespace-pre-line">${esc(hataMetni)}</p>` : ''}</div>`;
    }
    if (window.lucide) lucide.createIcons();
  }

  async function excel(inp) {
    const f = inp.files && inp.files[0]; if (!f) return;
    try {
      await betikYukle('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', () => window.XLSX);
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const satirlar = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      const ay = aydanOku(satirlar, f.name);
      if (ay.hatalar.length) { hataMetni = 'Dosya okunamadı:\n' + ay.hatalar.slice(0, 8).join('\n'); if (durum === 'hazir') { alert(hataMetni); hataMetni = ''; } else bosEkran(); return; }
      D = birlestir(D, ay); gecici = true; durum = 'hazir'; hataMetni = ''; secAy = ay.anahtar; ciz();
    } catch (e) { hataMetni = 'Dosya okunamadı: ' + e.message; if (durum === 'hazir') { alert(hataMetni); hataMetni = ''; } else bosEkran(); }
  }

  function varsayimYaz(k, deger) {
    const v = sayi(deger);
    if (deger === '' || deger == null) delete V[k]; else if (isFinite(v) && v >= 0) V[k] = v; else return;
    try { localStorage.setItem(VARS_ANAHTAR, JSON.stringify(V)); } catch (e) { /* özel pencere */ }
    ciz();
  }
  function varsayimSifirla() { V = {}; try { localStorage.removeItem(VARS_ANAHTAR); } catch (e) { /* */ } ciz(); }

  function csv() {
    if (!D || !secAy) return;
    const A = D.aylar[secAy].araclar.slice().sort((a, b) => b.km - a.km);
    const q = (s) => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
    const satir = [['Plaka', 'Daire başkanlığı', 'Müdürlük', 'Marka', 'Model', 'Model yılı', 'Km'].map(q).join(';')]
      .concat(A.map((x) => [x.plaka, x.daire, x.mudurluk, x.marka, x.model, x.yil, String(x.km).replace('.', ',')].map(q).join(';')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + satir.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `elektrikli-arac-km-${secAy}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }

  function aracTablo(A) {
    const q = norm(arama);
    const s = A.filter((x) => !q || norm(`${x.plaka} ${x.daire} ${x.mudurluk}`).includes(q)).sort((a, b) => b.km - a.km);
    return `<tbody class="divide-y divide-slate-800/70">${s.map((x, i) => `<tr><td class="px-3 py-1.5 text-slate-500">${i + 1}</td><td class="px-3 py-1.5 text-slate-100 whitespace-nowrap">${esc(x.plaka)}</td><td class="px-3 py-1.5 text-slate-300">${esc(x.daire)}</td><td class="px-3 py-1.5 text-slate-400">${esc(x.mudurluk)}</td><td class="px-3 py-1.5 text-right text-slate-400">${x.yil || '—'}</td><td class="px-3 py-1.5 text-right font-semibold">${tr(x.km, 1)}</td></tr>`).join('') || '<tr><td colspan="6" class="px-3 py-3 text-slate-500">Eşleşen araç yok.</td></tr>'}</tbody>`;
  }
  function ara(v) { arama = v; const t = document.getElementById('evAracTablo'); if (t && D && secAy) t.querySelector('tbody').outerHTML = aracTablo(D.aylar[secAy].araclar); }

  function ciz() {
    const el = kapEl; if (!el) return;
    if (durum !== 'hazir' || !D) return bosEkran();
    const ky = aylar(D);
    if (!secAy || !D.aylar[secAy]) secAy = ky[ky.length - 1];
    const ay = D.aylar[secAy], O = ayOzet(ay, V), T = O.tahmin;
    const onceki = ky.indexOf(secAy) > 0 ? ayOzet(D.aylar[ky[ky.indexOf(secAy) - 1]], V) : null;
    const degisim = onceki && onceki.km ? O.km / onceki.km - 1 : null;
    const satirAd = (x) => `<span class="text-slate-100">${esc(x.plaka)}</span> <span class="text-slate-500">${esc(x.daire)}</span>`;
    const liste = (l) => `<ol class="space-y-1.5 text-xs">${l.map((x) => `<li class="flex justify-between gap-3"><span class="min-w-0 truncate">${satirAd(x)}</span><span class="font-semibold tabular-nums shrink-0">${tr(x.km, 1)} km</span></li>`).join('')}</ol>`;
    const vInput = (k, ad, adim, yer) => `<label class="block text-[11px] text-slate-400">${ad}<input type="number" step="${adim}" min="0" value="${V[k] != null ? V[k] : ''}" placeholder="${yer != null ? yer : ''}" onchange="EvArac.varsayim('${k}', this.value)" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-slate-100"></label>`;
    const daireYuk = Math.max(260, O.daire.length * 24 + 40);

    el.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-base font-semibold text-white mr-2">Elektrikli araçlar, ${esc(ayEtiket(secAy))}</h2>
        ${ky.length > 1 ? `<select onchange="EvArac.ay(this.value)" class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs">${ky.slice().reverse().map((k) => `<option value="${k}" ${k === secAy ? 'selected' : ''}>${esc(ayEtiket(k))}</option>`).join('')}</select>` : ''}
        <span class="text-[11px] text-slate-500">${gecici ? '<b class="text-amber-300">Excel\'den açıldı, kaydedilmedi</b> • ' : ''}${ky.length} ay veri</span>
        <span class="ml-auto">${excelDugme()}</span>
      </div>
      <div class="olcum-seridi grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
        ${kart('Toplam yol', tr(O.km) + birim('km'), onceki ? `Önceki ay ${tr(onceki.km)} km • ${fark(degisim)}` : `Dönem ${esc(ay.donem ? ay.donem.bas.split('-').reverse().join('.') + ' – ' + ay.donem.bit.split('-').reverse().join('.') : '')}`)}
        ${kart('Araç sayısı', tr(O.arac), `${O.daire.length} birimde`)}
        ${kart('Araç başı ortalama', tr(O.ort) + birim('km'), `Ortanca ${tr(O.medyan)} km`)}
        ${kart('Düşük kullanım', tr(O.dusuk.length) + birim('araç'), `Ayda ${tr(O.V.dusuk_km)} km'nin altında`, O.dusuk.length ? 'text-amber-300' : 'text-white')}
        ${kart('Kaçınılan CO₂ (tahmin)', tr(T.co2Kg / 1000, 1) + birim('t'), `Motorinli muadile göre, varsayımla • ${tr(T.motorinL)} lt motorin`, 'text-emerald-400')}
      </div>
      ${ky.length > 1 ? `<div class="glass-card rounded-xl p-4"><h3 class="text-sm font-semibold text-white mb-3">Aylık toplam km ve araç başı ortalama</h3><div class="h-64"><canvas id="chEvEgilim"></canvas></div></div>`
        : '<p class="text-[11px] text-slate-500">Aylık eğilim grafiği ikinci ay eklenince çizilir.</p>'}
      <div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div class="glass-card rounded-xl p-4 xl:col-span-2"><h3 class="text-sm font-semibold text-white mb-3">Daire başkanlığına göre toplam km</h3><div style="height:${daireYuk}px"><canvas id="chEvDaire"></canvas></div></div>
        <div class="space-y-4">
          <div class="glass-card rounded-xl p-4"><h3 class="text-sm font-semibold text-white mb-3">En çok kullanılan 5 araç</h3>${liste(O.enCok)}</div>
          <div class="glass-card rounded-xl p-4"><h3 class="text-sm font-semibold text-white mb-3">En az kullanılan 5 araç</h3>${liste(O.enAz)}
            ${O.dusuk.length ? `<p class="mt-3 text-[11px] text-amber-300">${O.dusuk.length} araç ayda ${tr(O.V.dusuk_km)} km'nin altında kaldı: ${O.dusuk.map((x) => esc(x.plaka)).join(', ')}. Araç bakımda, arızalı ya da başka birime devredilmek üzere olabilir; birimle teyit edilmeli.</p>` : ''}</div>
        </div>
      </div>
      <div class="glass-card rounded-xl overflow-hidden"><div class="overflow-x-auto"><table class="w-full text-xs">
        <thead class="text-[11px] text-slate-400"><tr><th class="px-3 py-3 text-left">Daire başkanlığı</th><th class="px-3 text-right">Araç</th><th class="px-3 text-right">Toplam km</th><th class="px-3 text-right">Araç başı km</th><th class="px-3 text-right">Pay</th></tr></thead>
        <tbody class="divide-y divide-slate-800/70">${O.daire.map((d) => `<tr><td class="px-3 py-1.5 text-slate-100">${esc(d.ad)}</td><td class="px-3 py-1.5 text-right">${d.arac}</td><td class="px-3 py-1.5 text-right font-semibold">${tr(d.km)}</td><td class="px-3 py-1.5 text-right ${d.ort < O.V.dusuk_km ? 'text-amber-300' : 'text-slate-300'}">${tr(d.ort)}</td><td class="px-3 py-1.5 text-right text-slate-400">${yuzde(d.pay)}</td></tr>`).join('')}
          <tr class="bg-slate-900/60 font-semibold"><td class="px-3 py-2 text-slate-100">Toplam</td><td class="px-3 py-2 text-right">${O.arac}</td><td class="px-3 py-2 text-right">${tr(O.km)}</td><td class="px-3 py-2 text-right">${tr(O.ort)}</td><td></td></tr></tbody></table></div>
        <p class="p-4 text-[11px] text-slate-500">Model yılına göre: ${O.yil.map((y) => `${esc(y.ad)}: ${y.arac} araç, araç başı ${tr(y.ort)} km`).join(' • ')}.</p></div>
      <div class="glass-card rounded-xl overflow-hidden">
        <div class="flex flex-wrap items-center gap-2 p-4 pb-2"><h3 class="text-sm font-semibold text-white mr-auto">Araçlar (${O.arac})</h3>
          <input type="search" value="${esc(arama)}" oninput="EvArac.ara(this.value)" placeholder="Plaka ya da birim ara" class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs w-48">
          <button onclick="EvArac.csv()" class="px-3 py-1 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 hover:text-white">CSV indir</button></div>
        <div class="overflow-x-auto max-h-[28rem]"><table id="evAracTablo" class="w-full text-xs">
          <thead class="text-[11px] text-slate-400 sticky top-0 bg-slate-900"><tr><th class="px-3 py-2 text-left">#</th><th class="px-3 text-left">Plaka</th><th class="px-3 text-left">Daire başkanlığı</th><th class="px-3 text-left">Müdürlük</th><th class="px-3 text-right">Model yılı</th><th class="px-3 text-right">Km</th></tr></thead>
          ${aracTablo(ay.araclar)}</table></div></div>
      <div class="glass-card rounded-xl p-4 space-y-3">
        <h3 class="text-sm font-semibold text-white">Tahmin ve varsayımlar</h3>
        <p class="text-xs text-slate-300">Bu ay ${tr(O.km)} km için tahmini şarj elektriği <b>${tr(T.kwh)} kWh</b>; aynı yolu motorinli binek araç yapsaydı <b>${tr(T.motorinL)} lt</b> motorin yakardı.
          Motorin emisyonundan şarj elektriğinin şebeke emisyonu düşülünce kaçınılan CO₂ <b>${tr(T.co2Kg / 1000, 1)} ton</b> (km başına ${tr(T.kgKm * 1000)} g).
          ${T.maliyet ? `Girilen fiyatlarla motorin ${tr(T.maliyet.motorinTl)} TL, elektrik ${tr(T.maliyet.elektrikTl)} TL; fark <b>${tr(T.maliyet.farkTl)} TL</b> (yalnız enerji gideri; bakım ve amortisman dahil değil).` : 'Maliyet farkı için motorin ve elektrik birim fiyatını aşağıya yazın.'}</p>
        <div class="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
          ${vInput('kwh_km', 'EV tüketimi (kWh/km)', 0.01, VARSAYILAN.kwh_km)}
          ${vInput('motorin_l100', 'Motorinli muadil (lt/100 km)', 0.1, VARSAYILAN.motorin_l100)}
          ${vInput('motorin_kg_l', 'Motorin (kg CO₂/lt)', 0.01, VARSAYILAN.motorin_kg_l)}
          ${vInput('sebeke_kg_kwh', 'Şebeke (kg CO₂/kWh)', 0.001, VARSAYILAN.sebeke_kg_kwh)}
          ${vInput('motorin_tl_l', 'Motorin fiyatı (TL/lt)', 0.01, '')}
          ${vInput('elektrik_tl_kwh', 'Elektrik fiyatı (TL/kWh)', 0.001, '')}
          ${vInput('dusuk_km', 'Düşük kullanım eşiği (km/ay)', 50, VARSAYILAN.dusuk_km)}
        </div>
        <p class="text-[11px] text-slate-500">Bunlar ölçüm değil varsayımdır: araçların şarj elektriği ayrıca ölçülmüyor. Varsayılanlar: Renault Zoe için üretici değeri yaklaşık 17 kWh/100 km'ye şarj kaybı (yaklaşık %10) eklenerek 0,19 kWh/km; muadil motorinli binek araç için şehir içi 6 lt/100 km; emisyon faktörleri panelin Su & Akaryakıt bölümündeki kurumsal emisyon değerleri (motorin 2,69 kg/lt, şebeke elektriği 0,469 kg/kWh). Değiştirdiğiniz değerler yalnız bu tarayıcıda saklanır. <button onclick="EvArac.sifirla()" class="underline">Varsayılanlara dön</button></p>
      </div>
      <p class="text-[11px] text-slate-500">Kaynak: ${esc(ay.baslik || 'Makine İkmal, Bakım ve Onarım Dairesi Başkanlığı aylık elektrikli taşıt km raporu')}. Km değerleri rapordaki "Toplam Km" sütunudur, ondalık bir haneye yuvarlanmıştır. Plaka ve birim bazlı veri şifreli dosyadadır; parola olmadan görünmez.</p>`;
    if (window.lucide) lucide.createIcons();

    const renk = vurgu();
    cizGrafik('chEvDaire', { type: 'bar', data: { labels: O.daire.map((d) => { const k = d.ad.replace(/ Dairesi Başkanlığı| Daire Başkanlığı/, ''); return k.length > 30 ? k.slice(0, 29) + '…' : k; }), datasets: [{ data: O.daire.map((d) => d.km), backgroundColor: renk, borderRadius: 2 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { title: (l) => (l[0] ? O.daire[l[0].dataIndex].ad : ''), label: (c) => { const d = O.daire[c.dataIndex]; return `${tr(d.km)} km • ${d.arac} araç • araç başı ${tr(d.ort)} km`; } } } },
        scales: { x: { ticks: { callback: (v) => tr(v) } }, y: { ticks: { autoSkip: false, font: { size: 11 } } } } } });
    if (ky.length > 1) {
      const E = egilim(D, V);
      cizGrafik('chEvEgilim', { data: { labels: E.map((e) => ayKisa(e.ay)), datasets: [
        { type: 'bar', label: 'Toplam km', data: E.map((e) => e.km), backgroundColor: E.map((e) => (e.ay === secAy ? renk : '#7f93ab')), borderRadius: 3, yAxisID: 'y' },
        { type: 'line', label: 'Araç başı km', data: E.map((e) => e.ort), borderColor: '#3f8fd2', backgroundColor: '#3f8fd2', tension: 0.3, yAxisID: 'y1' }] },
        options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${tr(c.parsed.y)} km` } } },
          scales: { y: { ticks: { callback: (v) => tr(v) } }, y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: (v) => tr(v) } } } } });
    } else if (grafik.chEvEgilim) { grafik.chEvEgilim.destroy(); delete grafik.chEvEgilim; }
  }

  async function ac(el) {
    kapEl = el || kapEl;
    if (!kapEl) return;
    if (durum !== 'hazir') { kapEl.innerHTML = '<p class="text-sm text-slate-400 p-6">Yükleniyor…</p>'; await yukle(); }
    ciz();
  }

  return Object.assign(hesap, {
    veri: () => D, geciciMi: () => gecici,
    ac, excel, csv, ara,
    ay(k) { secAy = k; ciz(); },
    varsayim: varsayimYaz, sifirla: varsayimSifirla,
    yeniden() { Object.values(grafik).forEach((g) => g && g.resize()); },
  });
});
