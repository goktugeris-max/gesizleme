/* İştirak incelemeleri (üst sekme "İştirak incelemeleri", #inceleme; 19.12.2026, kullanıcı isteği):
 * Enerji Verimliliği Misyon Ekibi'nin iştirak tesislerinde yaptığı enerji teknik incelemeleri. ISO 50001 sekmesi gibi ayrı bir bölüm:
 * "Genel bakış" (yönetici özeti, ölçüm şeridi, incelenen tesislerin haritası, iştirak şirketi kırılımı, tesis tablosu, ortak bulgular,
 * açık yüksek öncelikli önlemler) ve her tesis için ayrı sayfa (künye, göstergeler, bulgular, tasarruf potansiyeli, GES senaryoları, önlem takibi).
 * Üstteki şirket düğmeleri (Tümü / İZDOĞA / Grand Plaza) her şeyi iştirak bazında süzer.
 *
 * Veri: data/istirak_inceleme.enc.json, ŞİFRELİ (Elektrik/ISO ile aynı parola, oturumda 'elp'), SifreliVeri ile (Supabase `sifreli_veri` ad='istirak_inceleme'
 * ya da GitHub dosyası). Şifresiz kaynak düzenlenebilir bir JSON dosyasıdır (alanlar aşağıdaki `dogrula`da); depoya KONMAZ (iştirak şirketlerinin iç bulguları,
 * TL tutarları). araclar/istirak-inceleme-sifrele.html JSON'u denetleyip şifreler. Dosya yayında değilken sekmedeki "Dosyadan aç" düğmesi JSON'u yalnız
 * tarayıcıda açar (kaydedilmez, sayfa yenilenince gider).
 *
 * Önlem takibi (durum, sorumlu, termin) tarayıcıda ('istirak_inceleme_takip_v1'); giriş yapılmışsa ortak-takip.js ile ekip arasında paylaşılır (modul istirak_onlem). Ayrıca JSON'daki önleme
 * "durum" alanı yazılıp dosya yeniden şifrelenir (tarayıcıdaki kayıt varsa o öndedir). CSV ve JSON yedek düğmeleri var.
 *
 * Saf hesap (dogrula, oncelikSira, tesisOzet, ozet, cumle) Node'da da çalışır: node scripts/istirak_inceleme_test.js
 */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.IstInceleme = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ONCELIK = ['Hemen', 'Yüksek', 'Orta', 'Düşük–Orta', 'Düşük', 'Diğer'];
  const DURUMLAR = ['Önerildi', 'Planlandı', 'Uygulanıyor', 'Tamamlandı', 'Uygulanmayacak'];
  const ESIK_TEP = 1000;   // 5627 sayılı Kanun: endüstriyel işletmede enerji yöneticisi ve ISO 50001 eşiği
  const oncelikSira = (o) => { const i = ONCELIK.indexOf(o); return i < 0 ? ONCELIK.length : i; };

  // ---------- saf hesap ----------
  /** Veri dosyasını denetler; hata listesi döner (boşsa geçerli). */
  function dogrula(D) {
    const h = [];
    if (!D || typeof D !== 'object') return ['Dosya bir JSON nesnesi değil.'];
    if (!Array.isArray(D.sirketler) || !D.sirketler.length) h.push('"sirketler" listesi yok.');
    if (!Array.isArray(D.tesisler) || !D.tesisler.length) h.push('"tesisler" listesi yok.');
    if (h.length) return h;
    const sId = new Set(D.sirketler.map((s) => s.id)), tId = new Set(), oId = new Set();
    D.tesisler.forEach((t, i) => {
      const ad = t.ad || `${i + 1}. tesis`;
      if (!t.id) h.push(`${ad}: "id" yok.`); else if (tId.has(t.id)) h.push(`${ad}: "id" (${t.id}) iki kez kullanılmış.`); else tId.add(t.id);
      if (!t.ad) h.push(`${i + 1}. tesis: "ad" yok.`);
      if (!sId.has(t.sirket)) h.push(`${ad}: "sirket" (${t.sirket}) şirket listesinde yok.`);
      if (t.lat != null && !(t.lat > 37 && t.lat < 40 && t.lon > 26 && t.lon < 29)) h.push(`${ad}: konum İzmir dışında görünüyor (lat/lon).`);
      if (t.tep != null && !(typeof t.tep === 'number' && t.tep >= 0)) h.push(`${ad}: "tep" sayı olmalı.`);
      (t.onlemler || []).forEach((o) => {
        if (!o.id) h.push(`${ad}: kimliksiz önlem ("${String(o.metin || '').slice(0, 30)}").`);
        else if (oId.has(o.id)) h.push(`${ad}: önlem kimliği ${o.id} iki kez kullanılmış.`); else oId.add(o.id);
        if (o.durum && !DURUMLAR.includes(o.durum)) h.push(`${ad}: ${o.id} durumu tanınmıyor (${o.durum}).`);
      });
    });
    const nId = new Set([...tId, ...((D.noktalar || []).map((n) => n.id))]);
    (D.baglantilar || []).forEach((b) => { if (!nId.has(b.kaynak) || !nId.has(b.hedef)) h.push(`Bağlantı ${b.kaynak} → ${b.hedef}: nokta bulunamadı.`); });
    return h;
  }

  /** Önlemin geçerli durumu: tarayıcıdaki takip > dosyadaki durum > 'Önerildi'. */
  const durumu = (o, takip) => (takip && takip[o.id] && takip[o.id].durum) || o.durum || 'Önerildi';

  // GES tasarruf aralığı: aynı tesisin GES senaryoları birbirinin alternatifidir, toplanmaz: en küçük alt sınır ve en büyük üst sınır alınır.
  function gesTasarruf(t) {
    const g = (t.potansiyel || []).filter((x) => x.tur === 'ges' && (x.tl_min != null || x.tl != null));
    if (!g.length) return null;
    return { min: Math.min(...g.map((x) => (x.tl_min != null ? x.tl_min : x.tl))), max: Math.max(...g.map((x) => (x.tl_max != null ? x.tl_max : x.tl))) };
  }

  function tesisOzet(t, takip) {
    const on = t.onlemler || [], say = {};
    DURUMLAR.forEach((d) => { say[d] = 0; });
    on.forEach((o) => { say[durumu(o, takip)]++; });
    const gecerli = on.length - say['Uygulanmayacak'];
    return {
      onlem: on.length, yuksek: on.filter((o) => o.oncelik === 'Yüksek').length, hemen: on.filter((o) => o.oncelik === 'Hemen').length,
      durum: say, tamam: say['Tamamlandı'], oran: gecerli > 0 ? say['Tamamlandı'] / gecerli : null,
      acikYuksek: on.filter((o) => o.oncelik === 'Yüksek' && ['Önerildi', 'Planlandı'].includes(durumu(o, takip))),
      ges: t.ges ? { min: t.ges.min_kwp, max: t.ges.max_kwp } : null, gesTl: gesTasarruf(t),
    };
  }

  /** Genel bakış hesapları; sirket: 'hepsi' ya da şirket kimliği. */
  function ozet(D, takip, sirket) {
    const tesisler = D.tesisler.filter((t) => !sirket || sirket === 'hepsi' || t.sirket === sirket).map((t) => ({ t, o: tesisOzet(t, takip) }));
    const topla = (l) => {
      const r = { tesis: l.length, tep: 0, tepSay: 0, esikUstu: 0, onlem: 0, yuksek: 0, hemen: 0, tamam: 0, gecerli: 0, durum: {}, gesMin: 0, gesMax: 0, gesSay: 0, tlMin: 0, tlMax: 0, tlSay: 0, oncelik: {} };
      DURUMLAR.forEach((d) => { r.durum[d] = 0; });
      l.forEach(({ t, o }) => {
        if (typeof t.tep === 'number') { r.tep += t.tep; r.tepSay++; if (t.tep >= ESIK_TEP) r.esikUstu++; }
        r.onlem += o.onlem; r.yuksek += o.yuksek; r.hemen += o.hemen; r.tamam += o.tamam; r.gecerli += o.onlem - o.durum['Uygulanmayacak'];
        DURUMLAR.forEach((d) => { r.durum[d] += o.durum[d]; });
        (t.onlemler || []).forEach((x) => { const k = x.oncelik || 'Belirtilmedi'; r.oncelik[k] = (r.oncelik[k] || 0) + 1; });
        if (o.ges) { r.gesMin += o.ges.min; r.gesMax += o.ges.max; r.gesSay++; }
        if (o.gesTl) { r.tlMin += o.gesTl.min; r.tlMax += o.gesTl.max; r.tlSay++; }
      });
      r.oran = r.gecerli > 0 ? r.tamam / r.gecerli : null;
      return r;
    };
    const sirketler = D.sirketler.filter((s) => !sirket || sirket === 'hepsi' || s.id === sirket)
      .map((s) => Object.assign({ s }, topla(tesisler.filter((x) => x.t.sirket === s.id))));
    return { tesisler, sirketler, top: topla(tesisler) };
  }

  // sayı yazımı (Node'da da çalışsın diye toLocaleString yerine elle binlik ayırıcı)
  function sayi(n, k) {
    if (n == null || !isFinite(n)) return '—';
    const d = k || 0, [tam, kes] = Math.abs(n).toFixed(d).split('.');
    return (n < 0 ? '−' : '') + tam.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (kes ? ',' + kes : '');
  }
  const kisa = (n, k) => sayi(n, k).replace(/,0+$/, '');   // 500,0 → 500
  const aralik = (a, b, k) => (a == null ? '—' : Math.abs(a - b) < 1e-9 ? kisa(a, k) : `${kisa(a, k)}–${kisa(b, k)}`);

  /** Planlanan incelemeler (noktalar içinde tur: 'planlanan'); toplamlara katılmaz. */
  const planlananlar = (D) => ((D && D.noktalar) || []).filter((n) => n.tur === 'planlanan');

  /** Yönetici özeti cümlesi (sayılardan sonra ek yok). */
  function cumle(D, oz, sirket) {
    const s = sirket && sirket !== 'hepsi' ? D.sirketler.find((x) => x.id === sirket) : null, t = oz.top;
    const parca = [
      s ? `${s.ad} tesislerinden ${t.tesis} tanesi incelendi.` : `${oz.sirketler.filter((x) => x.tesis).length} iştirak şirketine ait ${t.tesis} tesis incelendi.`,
      t.onlem ? `Raporlarda önerilen önlem sayısı ${t.onlem}; ${t.yuksek} tanesi yüksek öncelikli, ${t.hemen} tanesi maliyetsiz ve hemen uygulanabilir.` : '',
      t.onlem ? (t.tamam ? `Takipte tamamlanan önlem sayısı ${t.tamam}.` : 'Takipte henüz tamamlanmış önlem yok.') : '',
      t.gesSay ? `Önerilen çatı GES potansiyeli ${aralik(t.gesMin, t.gesMax, 1)} kWp.` : '',
      !s && planlananlar(D).length ? `Planlanan inceleme sayısı ${planlananlar(D).length}.` : '',
    ];
    return parca.filter(Boolean).join(' ');
  }

  const hesap = { planlananlar, ESIK_TEP, ONCELIK, DURUMLAR, oncelikSira, dogrula, durumu, gesTasarruf, tesisOzet, ozet, cumle, sayi, aralik };
  if (typeof document === 'undefined') return hesap;

  // ---------- tarayıcı ----------
  const AD = 'istirak_inceleme', YOL = 'data/istirak_inceleme.enc.json', TAKIP = 'istirak_inceleme_takip_v1';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (n, k) => sayi(n, k);
  const tl = (n) => (n == null ? '—' : n >= 1e6 ? `${sayi(n / 1e6, 2)} milyon TL` : `${sayi(n)} TL`);
  const tlAralik = (a, b) => (a == null ? '—' : Math.abs(a - b) < 1 ? tl(a) : a >= 1e6 && b >= 1e6 ? `${sayi(a / 1e6, 2)}–${sayi(b / 1e6, 2)} milyon TL` : `${tl(a)} – ${tl(b)}`);
  const ondalik = (n) => sayi(n, 2).replace(/,?0+$/, (m) => (m.startsWith(',') ? '' : m.replace(/0+$/, '')));
  const tarih = (t) => (t ? t.split('-').reverse().join('.') : '—');
  const raporYaz = (x) => (x.rapor_tarihi ? tarih(x.rapor_tarihi) : x.rapor_durumu ? String(x.rapor_durumu).toLocaleLowerCase('tr') : '—');
  const oturum = (k, v) => { try { return v === undefined ? sessionStorage.getItem(k) : (v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v)); } catch (e) { return null; } };
  const kurum = () => (typeof TV === 'function' ? TV() : '#211950');
  const koyu = () => (typeof koyuMu === 'function' && koyuMu());
  const SIRKET_RENK = ['kurum', '#3f8fd2', '#13857a', '#f59e0b'];
  const DURUM_RENK = { 'Önerildi': '#94a3b8', 'Planlandı': '#3f8fd2', 'Uygulanıyor': '#f5b301', 'Tamamlandı': '#10b981', 'Uygulanmayacak': '#64748b' };
  const ONCELIK_RENK = { 'Hemen': '#3f8fd2', 'Yüksek': '#ef4444', 'Orta': '#f59e0b', 'Düşük–Orta': '#94a3b8', 'Düşük': '#94a3b8', 'Diğer': '#94a3b8' };
  const SECILI = '#f5b301';
  // Lucide simgeleri (ISC lisansı), 24×24
  const SIMGE = {
    geri_donusum: '<path d="M7 19H4.815a1.83 1.83 0 0 1-1.57-.881 1.785 1.785 0 0 1-.004-1.784L7.196 9.5"/><path d="M11 19h8.203a1.83 1.83 0 0 0 1.556-.89 1.784 1.784 0 0 0 0-1.775l-1.226-2.12"/><path d="m14 16-3 3 3 3"/><path d="M8.293 13.596 7.196 9.5 3.1 10.598"/><path d="m9.344 5.811 1.093-1.892A1.83 1.83 0 0 1 11.985 3a1.784 1.784 0 0 1 1.546.888l3.943 6.843"/><path d="m13.378 9.633 4.096 1.098 1.097-4.096"/>',
    damla: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
    bugday: '<path d="M2 22 16 8"/><path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/><path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/><path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/><path d="M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4Z"/>',
    sut: '<path d="M8 2h8"/><path d="M9 2v2.789a4 4 0 0 1-.672 2.219l-.656.984A4 4 0 0 0 7 10.212V20a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-9.789a4 4 0 0 0-.672-2.219l-.656-.984A4 4 0 0 1 15 4.788V2"/><path d="M7 15a6.472 6.472 0 0 1 5 0 6.47 6.47 0 0 0 5 0"/>',
    otopark: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',
    otobus: '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
    fabrika: '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M17 18h1"/><path d="M12 18h1"/><path d="M7 18h1"/>',
  };

  let D = null, gecici = false, durumYukle = 'bos', hataMetni = '', sirket = 'hepsi', sayfa = 'genel', takip = {};
  try { takip = JSON.parse(localStorage.getItem(TAKIP) || '{}') || {}; } catch (e) { takip = {}; }
  const takipKaydet = () => { try { localStorage.setItem(TAKIP, JSON.stringify(takip)); } catch (e) { /* özel pencere */ } };
  // Ortak takip (ortak-takip.js): giriş yapılmışsa önlem durumları ekip arasında paylaşılır; yerel kopya önbellek olur
  let ortakAcik = false, ortakDenendi = false;
  async function ortakAl() {
    if (ortakDenendi || !window.OrtakTakip) return;
    ortakDenendi = true;
    const o = await OrtakTakip.birlestir('istirak_onlem', takip);
    if (o) { takip = o; ortakAcik = true; takipKaydet(); if (D) ciz(); }
  }
  const sirketRenk = (id) => { const i = D ? D.sirketler.findIndex((s) => s.id === id) : 0, r = SIRKET_RENK[Math.max(0, i) % SIRKET_RENK.length]; return r === 'kurum' ? kurum() : r; };
  const sirketAd = (id, kisa) => { const s = D && D.sirketler.find((x) => x.id === id); return s ? (kisa ? s.kisa || s.ad : s.ad) : id; };
  const nokta = (r) => `<span class="inline-block w-2 h-2 rounded-full mr-1.5 align-middle shrink-0" style="background:${r}"></span>`;
  const kap = () => document.getElementById('incIcerik');

  async function yukle() {
    if (D) { durumYukle = 'hazir'; return; }
    if (!window.SifreliVeri) { durumYukle = 'yok'; return; }
    try {
      if (!(await SifreliVeri.var(AD, YOL))) { durumYukle = 'yok'; return; }
      const p = oturum('elp');
      if (!p) { durumYukle = 'parola'; return; }
      D = await SifreliVeri.coz(AD, YOL, p);
      durumYukle = 'hazir';
      ortakAl();
    } catch (e) { durumYukle = 'parola'; hataMetni = 'Parola bu dosyayı açmadı.'; }
  }

  function bosEkran() {
    const dosyaDugme = `<label class="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer hover:text-white">
      <i data-lucide="folder-open" class="w-4 h-4"></i>Dosyadan aç (yalnız bu tarayıcıda)<input type="file" accept=".json,application/json" class="hidden" onchange="IstInceleme.dosya(this)"></label>`;
    if (durumYukle === 'parola') {
      kap().innerHTML = `<form id="incGiris" class="max-w-sm mx-auto my-10 bg-slate-800/60 border border-slate-700 rounded-xl p-5 space-y-3">
        <div class="flex items-center gap-2 text-amber-300 font-semibold"><i data-lucide="lock" class="w-4 h-4"></i> Yönetici girişi</div>
        <p class="text-xs text-slate-400">İştirak inceleme verisi şifreli saklanır. Görmek için parolayı girin (Elektrik ve ISO 50001 ile aynı parola).</p>
        <input id="incParola" type="password" autocomplete="current-password" class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm" placeholder="Parola" />
        <p class="text-xs text-rose-400 ${hataMetni ? '' : 'hidden'}">${esc(hataMetni)}</p>
        <button class="w-full bg-amber-500 hover:bg-amber-400 text-slate-900 font-semibold rounded-lg py-2 text-sm">Giriş</button></form>
        <div class="max-w-sm mx-auto -mt-6 mb-10 text-center space-y-2">
          <p class="text-[11px] text-slate-500">Şifrelemeden önce güncel JSON dosyasına bakmak için (dosya bilgisayardan çıkmaz, kaydedilmez):</p>
          <div>${dosyaDugme}</div></div>`;
      document.getElementById('incGiris').onsubmit = async (ev) => {
        ev.preventDefault();
        const p = document.getElementById('incParola').value;
        try { D = await SifreliVeri.coz(AD, YOL, p); oturum('elp', p); durumYukle = 'hazir'; hataMetni = ''; ciz(); } catch (e) { hataMetni = 'Parola yanlış.'; bosEkran(); }
      };
    } else {
      kap().innerHTML = `<div class="glass-card rounded-2xl p-6 max-w-2xl mx-auto my-8 space-y-3">
        <h2 class="text-lg font-semibold text-white">İştirak incelemeleri</h2>
        <p class="text-sm text-slate-300">İnceleme verisi henüz yayında değil. Veri şifreli bir dosya olarak yayınlanır: düzenlenebilir JSON dosyasını
          <a class="underline" href="araclar/istirak-inceleme-sifrele.html">şifreleme aracı</a> ile Elektrik parolasıyla şifreleyip GitHub'da <code>data/</code> klasörüne yükleyin.</p>
        <p class="text-sm text-slate-400">Yayınlamadan önce görmek için JSON dosyasını buradan açabilirsiniz; dosya bilgisayarınızdan dışarı gönderilmez ve kaydedilmez.</p>
        <div>${dosyaDugme}</div>${hataMetni ? `<p class="text-xs text-rose-400 whitespace-pre-line">${esc(hataMetni)}</p>` : ''}</div>`;
    }
    if (window.lucide) lucide.createIcons();
  }

  // ---------- çizim ----------
  function ciz() {
    const el = kap(); if (!el) return;
    if (!D) { bosEkran(); return; }
    const tesisler = D.tesisler.filter((t) => sirket === 'hepsi' || t.sirket === sirket);
    if (sayfa !== 'genel' && !tesisler.some((t) => t.id === sayfa)) sayfa = 'genel';
    const dugme = (aktif, ic, tik, ek) => `<button type="button" onclick="${tik}" class="px-3.5 py-2 rounded-lg text-xs font-semibold ${aktif ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-slate-800 text-slate-300 hover:text-white border border-transparent'} ${ek || ''}">${ic}</button>`;
    el.innerHTML = `<div class="space-y-4">
      <div class="glass-card rounded-2xl p-5 space-y-3">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 class="text-lg font-semibold text-white">${esc(D.baslik || 'İştirak teknik incelemeleri')}</h2>
          <span class="text-[11px] text-slate-500">${esc(D.ekip || '')}${gecici ? ' • <b class="text-amber-300">Dosyadan açıldı, kaydedilmedi</b>' : ''}</span></div>
        <div class="flex flex-wrap items-center gap-2"><span class="text-[11px] text-slate-500 mr-1">İştirak</span>
          ${dugme(sirket === 'hepsi', 'Tümü', "IstInceleme.sirket('hepsi')")}
          ${D.sirketler.map((s) => dugme(sirket === s.id, `${nokta(sirketRenk(s.id))}${esc(s.ad)}`, `IstInceleme.sirket('${s.id}')`)).join('')}</div>
        <div class="flex flex-wrap items-center gap-2" id="incSayfalar"><span class="text-[11px] text-slate-500 mr-1">Sayfa</span>
          ${dugme(sayfa === 'genel', 'Genel bakış', "IstInceleme.tesis('genel')")}
          ${tesisler.map((t) => dugme(sayfa === t.id, `<span class="hidden sm:inline">${esc(t.ad)}</span><span class="sm:hidden">${esc(t.kisa || t.ad)}</span>`, `IstInceleme.tesis('${t.id}')`)).join('')}</div>
      </div>
      <div id="incSayfa" class="space-y-4"></div>
      <p class="text-[11px] text-slate-500">Kaynak: ${(D.kaynaklar || []).map(esc).join(' • ')}</p>
    </div>`;
    if (sayfa === 'genel') genelCiz(); else tesisCiz(D.tesisler.find((t) => t.id === sayfa));
    if (window.lucide) lucide.createIcons();
    if (window.AnaSayfa && AnaSayfa.inceleme) AnaSayfa.inceleme();   // ana sayfadaki iştirak özeti (anasayfa.js)
  }

  const hucre = (baslik, deger, renk, govde) => `<div class="glass-card p-5 flex flex-col text-left">
      <div class="text-sm text-slate-400 font-medium">${baslik}</div><div class="text-3xl font-semibold mt-2 leading-none tabular-nums ${renk || 'text-white'}">${deger}</div>
      <div class="mt-3 text-xs text-slate-400 space-y-1.5 flex-1">${govde}</div></div>`;
  const birim = (b) => `<span class="text-base font-semibold text-slate-400 ml-1">${b}</span>`;
  const cubuk = (parcalar) => { const t = parcalar.reduce((a, p) => a + p.n, 0) || 1; return `<div class="flex h-2 rounded-full overflow-hidden bg-slate-800">${parcalar.filter((p) => p.n).map((p) => `<div title="${esc(p.ad)}: ${p.n}" style="width:${(p.n / t) * 100}%;background:${p.renk}"></div>`).join('')}</div>`; };

  function genelCiz() {
    const oz = ozet(D, takip, sirket), t = oz.top, el = document.getElementById('incSayfa');
    const sahaT = oz.tesisler.map((x) => x.t.saha_tarihi).filter(Boolean).sort();
    const oncelikP = ['Hemen', 'Yüksek', 'Orta'].map((k) => ({ ad: k, n: t.oncelik[k] || 0, renk: ONCELIK_RENK[k] }))
      .concat([{ ad: 'Düşük, diğer ve belirtilmemiş', n: t.onlem - ['Hemen', 'Yüksek', 'Orta'].reduce((a, k) => a + (t.oncelik[k] || 0), 0), renk: '#94a3b8' }]);
    const serit = [
      hucre('İncelenen tesis', String(t.tesis), 'text-white',
        `${cubuk(oz.sirketler.map((s) => ({ ad: s.s.ad, n: s.tesis, renk: sirketRenk(s.s.id) })))}
        <div class="flex flex-wrap gap-x-3">${oz.sirketler.map((s) => `<span>${nokta(sirketRenk(s.s.id))}${esc(s.s.kisa || s.s.ad)} ${s.tesis}</span>`).join('')}</div>
        ${sahaT.length ? `<div class="text-[11px] text-slate-500">Saha ziyaretleri ${tarih(sahaT[0])} ile ${tarih(sahaT[sahaT.length - 1])} arasında.</div>` : ''}
        ${sirket === 'hepsi' && planlananlar(D).length ? `<div>${nokta(koyu() ? '#fbbf24' : '#b45309')}Planlanan inceleme sayısı ${planlananlar(D).length}: ${planlananlar(D).map((n) => esc(n.kisa || n.ad)).join(', ')}</div>` : ''}`),
      hucre('Enerji tüketimi, raporlarda', t.tepSay ? tr(t.tep, 0) + birim('TEP') : '—', 'text-white',
        `${cubuk(oz.tesisler.filter((x) => typeof x.t.tep === 'number').map((x) => ({ ad: x.t.kisa || x.t.ad, n: x.t.tep, renk: sirketRenk(x.t.sirket) })))}
        <div class="text-[11px] text-slate-500">Dönemler tesise göre farklıdır (son 12 ay, 2025 ya da yıllık tahmin). ${!t.tepSay ? '' : t.esikUstu ? `1.000 TEP eşiğinin üzerindeki tesis sayısı ${t.esikUstu}: enerji yöneticisi ve ISO 50001 yükümlülüğü.` : 'Tümü 1.000 TEP eşiğinin altında.'}</div>`),
      hucre('Önerilen önlem', String(t.onlem), 'text-white',
        `${cubuk(oncelikP)}<div class="flex flex-wrap gap-x-3">${oncelikP.filter((p) => p.n).map((p) => `<span>${nokta(p.renk)}${esc(p.ad === 'Hemen' ? 'Hemen (maliyetsiz)' : p.ad)} ${p.n}</span>`).join('')}</div>`),
      hucre('Önlem takibi', t.oran == null ? '—' : '%' + Math.round(t.oran * 100) + birim('tamamlandı'), t.tamam ? 'text-emerald-400' : 'text-white',
        `${cubuk(DURUMLAR.map((d) => ({ ad: d, n: t.durum[d], renk: DURUM_RENK[d] })))}
        <div class="flex flex-wrap gap-x-3">${DURUMLAR.filter((d) => t.durum[d]).map((d) => `<span>${nokta(DURUM_RENK[d])}${d} ${t.durum[d]}</span>`).join('')}</div>
        <div class="text-[11px] text-slate-500">${esc(window.OrtakTakip ? OrtakTakip.notMetni() : 'Durumlar bu tarayıcıda tutulur.')} Tesis sayfasındaki önlem tablosundan girilir.</div>`),
      hucre('Çatı GES potansiyeli', t.gesSay ? aralik(t.gesMin, t.gesMax, 1) + birim('kWp') : '—', 'text-white',
        `${t.tlSay ? `<div>Yıllık tasarruf ${esc(tlAralik(t.tlMin, t.tlMax))} (${t.tlSay} tesis)</div>` : ''}
        <div class="text-[11px] text-slate-500">Ön analiz; senaryolar birbirinin alternatifidir, tesis başına en düşük ve en yüksek alınır.</div>`),
    ].join('');

    const sirketTablo = `<div class="glass-card overflow-hidden"><div class="px-5 py-3 border-b border-slate-800 flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">İştirak şirketi kırılımı</h3><span class="text-[11px] text-slate-500">Satıra tıklayınca o iştirakin tesisleri süzülür.</span></div>
      <div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:720px"><thead class="text-slate-400"><tr class="border-b border-slate-800">
        <th class="px-5 py-2 text-left font-medium">İştirak</th><th class="px-3 text-right font-medium">Tesis</th><th class="px-3 text-right font-medium">TEP</th><th class="px-3 text-right font-medium">Önlem</th><th class="px-3 text-right font-medium">Yüksek öncelikli</th><th class="px-3 text-right font-medium">Hemen</th><th class="px-3 text-right font-medium">Tamamlanan</th><th class="px-3 text-right font-medium">GES (kWp)</th><th class="px-5 text-right font-medium">GES yıllık tasarruf</th></tr></thead>
      <tbody class="divide-y divide-slate-800/70">${oz.sirketler.map((s) => `<tr onclick="IstInceleme.sirket('${s.s.id}')" class="cursor-pointer hover:bg-slate-800/40">
        <td class="px-5 py-2.5"><span class="text-slate-100 font-medium">${nokta(sirketRenk(s.s.id))}${esc(s.s.ad)}</span><span class="block text-[11px] text-slate-500">${oz.tesisler.filter((x) => x.t.sirket === s.s.id).map((x) => esc(x.t.kisa || x.t.ad)).join(', ')}</span></td>
        <td class="px-3 text-right text-slate-200">${s.tesis}</td><td class="px-3 text-right font-semibold text-white">${s.tepSay ? tr(s.tep, 0) : '—'}</td>
        <td class="px-3 text-right text-slate-200">${s.onlem}</td><td class="px-3 text-right ${s.yuksek ? 'text-red-400 font-semibold' : 'text-slate-400'}">${s.yuksek}</td><td class="px-3 text-right text-slate-200">${s.hemen}</td>
        <td class="px-3 text-right text-slate-200">${s.tamam}${s.oran != null ? `<span class="block text-[11px] text-slate-500">%${Math.round(s.oran * 100)}</span>` : ''}</td>
        <td class="px-3 text-right text-slate-200">${s.gesSay ? aralik(s.gesMin, s.gesMax, 1) : '—'}</td><td class="px-5 text-right text-slate-200 whitespace-nowrap">${s.tlSay ? esc(tlAralik(s.tlMin, s.tlMax)) : '—'}</td></tr>`).join('')}
      </tbody></table></div></div>`;

    const tesisTablo = `<div class="glass-card overflow-hidden"><div class="px-5 py-3 border-b border-slate-800 flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">İncelenen tesisler</h3><span class="text-[11px] text-slate-500">Satıra tıklayınca tesis sayfası açılır.</span></div>
      <div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:860px"><thead class="text-slate-400"><tr class="border-b border-slate-800">
        <th class="px-5 py-2 text-left font-medium" style="min-width:13rem">Tesis</th><th class="px-3 text-left font-medium">Saha / rapor</th><th class="px-3 text-right font-medium">TEP</th><th class="px-3 text-left font-medium" style="min-width:18rem">Öne çıkan bulgu</th><th class="px-3 text-right font-medium">Önlem</th><th class="px-5 text-left font-medium" style="min-width:8rem">Takip</th></tr></thead>
      <tbody class="divide-y divide-slate-800/70">${oz.tesisler.map(({ t: x, o }) => `<tr onclick="IstInceleme.tesis('${x.id}')" class="cursor-pointer hover:bg-slate-800/40 align-top">
        <td class="px-5 py-2.5"><span class="text-slate-100 font-medium">${esc(x.ad)}</span><span class="block text-[11px] text-slate-500">${nokta(sirketRenk(x.sirket))}${esc(sirketAd(x.sirket, true))}, ${esc(x.ilce)}</span></td>
        <td class="px-3 py-2.5 text-slate-300 whitespace-nowrap">${tarih(x.saha_tarihi)}<span class="block text-[11px] text-slate-500">rapor ${esc(raporYaz(x))}</span></td>
        <td class="px-3 py-2.5 text-right"><span class="font-semibold text-white">${typeof x.tep === 'number' ? tr(x.tep, x.tep < 100 ? 1 : 0) : '—'}</span><span class="block text-[11px] text-slate-500 whitespace-nowrap">${esc(x.tep_donem || '')}</span></td>
        <td class="px-3 py-2.5 text-slate-300">${esc(x.one_cikan || '')}</td>
        <td class="px-3 py-2.5 text-right text-slate-200">${o.onlem}<span class="block text-[11px] ${o.yuksek ? 'text-red-400' : 'text-slate-500'} whitespace-nowrap">${o.yuksek} yüksek</span></td>
        <td class="px-5 py-2.5">${cubuk(DURUMLAR.map((d) => ({ ad: d, n: o.durum[d], renk: DURUM_RENK[d] })))}<span class="block text-[11px] text-slate-500 mt-1">${o.tamam}/${o.onlem} tamamlandı</span></td></tr>`).join('')}
      </tbody></table></div></div>`;

    // açık yüksek öncelikli önlemler (Önerildi ya da Planlandı); tıklayınca tesis sayfası
    const acik = oz.tesisler.flatMap(({ t: x, o }) => o.acikYuksek.map((on) => ({ x, on })));
    const acikHtml = `<div class="glass-card rounded-2xl p-5"><div class="flex items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">Açık yüksek öncelikli önlemler</h3><span class="text-[11px] text-slate-500">${acik.length ? `${Math.min(8, acik.length)}/${acik.length}` : ''}</span></div>
      ${acik.length ? `<div class="mt-2">${acik.slice(0, 8).map(({ x, on }) => `<button type="button" onclick="IstInceleme.tesis('${x.id}')" class="w-full flex items-start gap-2 py-2.5 border-t border-slate-800 first:border-t-0 text-left text-xs text-slate-200 hover:text-white"><span class="inline-block w-2 h-2 rounded-full mt-1 shrink-0" style="background:${ONCELIK_RENK['Yüksek']}"></span><span><b class="font-semibold">${esc(x.kisa || x.ad)}:</b> ${esc(on.metin)} <span class="text-slate-500">(${esc(durumu(on, takip).toLocaleLowerCase('tr'))})</span></span></button>`).join('')}</div>`
        : '<p class="text-xs text-slate-400 mt-2">Açık yüksek öncelikli önlem yok.</p>'}</div>`;
    const ortakHtml = `<div class="glass-card rounded-2xl p-5"><h3 class="text-sm font-semibold text-white">Tesislerde öne çıkan ortak bulgular</h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-5 mt-2">${(D.ortak_bulgular || []).map((b) => `<div class="py-2.5 border-t border-slate-800"><div class="text-xs font-semibold text-slate-100"><span class="text-slate-500 mr-1.5">${esc(b.kod)}</span>${esc(b.baslik)}</div><div class="text-xs text-slate-400 mt-0.5">${esc(b.metin)}</div></div>`).join('')}</div></div>`;
    const adimHtml = (D.sonraki_adimlar || []).length ? `<div class="glass-card rounded-2xl p-5"><h3 class="text-sm font-semibold text-white">Sonraki adımlar</h3>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3">${D.sonraki_adimlar.map((a, i) => `<div class="border border-slate-800 rounded-md p-3"><div class="text-[11px] text-slate-500">${i + 1}. ${esc(a.donem)}</div><div class="text-sm font-semibold text-white">${esc(a.baslik)}</div><ul class="mt-1.5 text-xs text-slate-300 space-y-1 list-disc pl-4">${a.maddeler.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`).join('')}</div>
      ${(D.ortak_beklentiler || []).length ? `<div class="text-xs text-slate-400 mt-3">Her iki iştirakten beklenen: ${D.ortak_beklentiler.map(esc).join(', ')}.</div>` : ''}</div>` : '';

    el.innerHTML = `<div class="glass-card rounded-2xl p-5"><div class="text-[11px] text-slate-500">Yönetici özeti</div><p id="incCumle" class="text-base text-white mt-1 leading-relaxed">${esc(cumle(D, oz, sirket))}</p></div>
      <div class="olcum-seridi grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5">${serit}</div>
      <div class="glass-card rounded-2xl p-5" id="incHarita"></div>
      ${sirketTablo}${tesisTablo}
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">${acikHtml}${ortakHtml}</div>${adimHtml}
      ${(D.notlar || []).length ? `<ul class="text-[11px] text-slate-500 space-y-0.5 list-disc pl-4">${D.notlar.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
    haritaCiz(oz);
  }

  // ---------- harita ----------
  let harita = null, grup = null;
  const PW = 34, PH = 44;
  function igne(k, sec) {
    const kyu = koyu(), zemin = kyu ? '#0f1623' : '#ffffff', yazi = kyu ? '#e2e8f0' : '#1e293b', soluk = kyu ? '#94a3b8' : '#64748b';
    const plan = k.tur === 'planlanan', ikincil = k.tur === 'mahsup' || plan;
    const renk = plan ? (kyu ? '#fbbf24' : '#b45309') : ikincil ? (kyu ? '#94a3b8' : '#64748b') : sirketRenk(k.sirket);
    const govde = 'M17 1.5C8.4 1.5 1.5 8.3 1.5 16.8 1.5 28 17 42.5 17 42.5S32.5 28 32.5 16.8C32.5 8.3 25.6 1.5 17 1.5Z';
    const cerceve = sec ? `stroke="${SECILI}" stroke-width="3"` : ikincil ? `stroke="${renk}" stroke-width="1.8" stroke-dasharray="4 2.5"` : `stroke="${zemin}" stroke-width="2"`;
    const svg = `<svg width="${PW}" height="${PH}" viewBox="0 0 ${PW} ${PH}" style="position:absolute;left:0;top:0;overflow:visible" aria-hidden="true">
      <ellipse cx="17" cy="43" rx="5" ry="1.6" fill="#0f172a" opacity="${kyu ? 0.5 : 0.18}"/>
      <path d="${govde}" fill="${ikincil ? zemin : renk}" ${cerceve}/>${ikincil ? '' : `<circle cx="17" cy="16.6" r="10.6" fill="${zemin}"/>`}
      <svg x="9" y="8.6" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${renk}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${SIMGE[k.simge] || SIMGE.fabrika}</svg></svg>`;
    const alt = plan ? 'planlanan' : ikincil ? 'mahsuplaşma noktası' : typeof k.tep === 'number' ? `${tr(k.tep, k.tep < 100 ? 1 : 0)} TEP` : '';
    const etiket = `<div class="inc-igne-etiket" style="position:absolute;left:${PW + 3}px;top:3px;white-space:nowrap;pointer-events:none;background:${zemin};border:1px solid ${kyu ? '#1f2a3a' : '#d6dbe4'};border-radius:6px;padding:3px 7px;font-family:'IBM Plex Sans',system-ui">
      <div style="font-weight:600;font-size:12px;line-height:1.2;color:${sec ? (kyu ? '#fbbf24' : '#92400e') : yazi}">${esc(k.kisa || k.ad)}</div>
      ${alt ? `<div style="font-size:11.5px;line-height:1.25;color:${soluk};font-variant-numeric:tabular-nums">${alt}</div>` : ''}</div>`;
    return `<div style="position:relative;width:${PW}px;height:${PH}px">${svg}${etiket}</div>`;
  }
  function ipucu(k, oz, tik) {
    const en = harita ? Math.max(150, Math.min(270, harita.getSize().x - 104)) : 270;
    const x = oz && oz.tesisler.find((q) => q.t.id === k.id);
    const govde = k.tur === 'mahsup' || k.tur === 'planlanan' ? `${k.tur === 'planlanan' ? '<div style="margin-top:4px;font-weight:600">Planlanan inceleme</div>' : ''}<div style="margin-top:4px;color:#64748b">${esc(k.not || '')}</div>`
      : `<div style="margin-top:4px">${esc(k.one_cikan || '')}</div>${x ? `<div style="margin-top:4px;color:#64748b">${x.o.onlem} önlem, ${x.o.yuksek} yüksek öncelikli; ${x.o.tamam} tamamlandı${typeof k.tep === 'number' ? ` • ${tr(k.tep, k.tep < 100 ? 1 : 0)} TEP (${esc(k.tep_donem || '')})` : ''}</div>` : ''}
        ${tik ? `<div style="margin-top:6px"><a href="#inceleme" onclick="IstInceleme.tesis('${k.id}');return false" style="text-decoration:underline">Tesis sayfasını aç</a></div>` : ''}`;
    return `<div style="min-width:${Math.min(180, en)}px;max-width:${en}px;font:12.5px/1.4 'IBM Plex Sans',system-ui"><b>${esc(k.ad)}</b><div style="color:#64748b">${esc(k.sirket ? sirketAd(k.sirket, true) : k.sirket_ad || 'İşletmeci teyit edilecek')}, ${esc(k.ilce || '')}${k.yaklasik ? ', yaklaşık konum' : ''}</div>${govde}</div>`;
  }

  function haritaCiz(oz) {
    const kapEl = document.getElementById('incHarita');
    if (!kapEl) return;
    const noktalar = oz.tesisler.map((x) => x.t).filter((t) => t.lat != null)
      .concat((D.noktalar || []).filter((n) => n.lat != null && (sirket === 'hepsi' || (n.sirket && n.sirket === sirket))));
    kapEl.innerHTML = `<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h3 class="text-sm font-semibold text-white">İncelenen tesisler haritası</h3>
        <span class="text-[11px] text-slate-500">İğne rengi iştirak şirketini gösterir; kesikli turuncu iğne planlanan inceleme, kesikli çizgi önerilen GES mahsuplaşmasıdır.</span></div>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-3">
        <div id="incHaritaKap" class="lg:col-span-2 h-80 lg:h-[26rem] rounded-md overflow-hidden border border-slate-800" role="region" aria-label="İncelenen iştirak tesisleri haritası"></div>
        <div id="incHaritaListe" class="text-xs"></div></div>
      <p class="text-[11px] text-slate-500 mt-2">${noktalar.some((n) => n.yaklasik) ? 'Konumlar yaklaşıktır (ilçe merkezi); doğru koordinat veri dosyasında düzeltilebilir.' : ''}</p>`;
    // liste
    const liste = document.getElementById('incHaritaListe');
    const nokListe = (tur, baslik, rozet) => {
      const l = (D.noktalar || []).filter((n) => n.tur === tur && (sirket === 'hepsi' || (n.sirket && n.sirket === sirket)));
      return l.length ? `<div class="text-[11px] text-slate-500 mt-3">${baslik}</div>` + l.map((n) => `<button type="button" data-inc-nokta="${n.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-800 text-left hover:text-white"><span class="min-w-0"><span class="text-slate-300">${esc(n.ad)}</span>${n.sirket_ad || tur === 'planlanan' ? `<span class="block text-[11px] text-slate-500">${esc(n.sirket_ad || 'İşletmeci teyit edilecek')}, ${esc(n.ilce || '')}</span>` : ''}</span><span class="shrink-0 whitespace-nowrap rounded-md border border-dashed ${tur === 'planlanan' ? 'border-amber-500/60 text-amber-300' : 'border-slate-500 text-slate-400'} px-2 py-0.5 text-[11px]">${rozet}</span></button>`).join('') : '';
    };
    liste.innerHTML = oz.sirketler.map((s) => `<div class="text-[11px] text-slate-500 mt-3 first:mt-0">${nokta(sirketRenk(s.s.id))}${esc(s.s.ad)}</div>` + oz.tesisler.filter((x) => x.t.sirket === s.s.id).map(({ t, o }) => `<button type="button" data-inc-nokta="${t.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-800 text-left hover:text-white">
        <span class="flex items-start gap-2 min-w-0"><svg class="shrink-0 mt-0.5" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${sirketRenk(t.sirket)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SIMGE[t.simge] || SIMGE.fabrika}</svg>
          <span class="min-w-0"><span class="text-slate-200">${esc(t.ad)}</span><span class="block text-[11px] text-slate-500">${esc(t.ilce)}, saha ${tarih(t.saha_tarihi)}, ${o.onlem} önlem</span></span></span>
        <span class="font-semibold text-white tabular-nums whitespace-nowrap">${typeof t.tep === 'number' ? `${tr(t.tep, t.tep < 100 ? 1 : 0)} TEP` : ''}</span></button>`).join('')).join('')
      + nokListe('mahsup', 'İncelenmedi, mahsuplaşma noktası', 'mahsuplaşma') + nokListe('planlanan', 'Planlanan incelemeler', 'planlanan');

    const el = document.getElementById('incHaritaKap');
    if (!window.L || !el) return;
    if (harita) { harita.remove(); harita = null; }
    const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/', tur = koyu() ? 'Dark' : 'Light';
    harita = L.map(el, { scrollWheelZoom: false, layers: [
      L.tileLayer(esri + `Canvas/World_${tur}_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap katkıcıları' }),
      L.tileLayer(esri + `Canvas/World_${tur}_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 16 })] });
    harita.on('click focus', () => harita.scrollWheelZoom.enable());
    harita.on('mouseout blur', () => harita.scrollWheelZoom.disable());
    ilceKatmani();
    grup = L.featureGroup().addTo(harita);
    const konum = {}; noktalar.forEach((n) => { konum[n.id] = [n.lat, n.lon]; });
    (D.baglantilar || []).forEach((b) => {
      if (!konum[b.kaynak] || !konum[b.hedef]) return;
      L.polyline([konum[b.kaynak], konum[b.hedef]], { color: koyu() ? '#94a3b8' : '#64748b', weight: 2, dashArray: '6 6', opacity: 0.9 }).bindTooltip(esc(b.etiket || 'Mahsuplaşma'), { sticky: true }).addTo(grup);
    });
    const isaret = {};
    noktalar.forEach((k) => {
      const m = L.marker([k.lat, k.lon], { keyboard: true, title: k.ad, alt: k.ad, riseOnHover: true, zIndexOffset: k.tur ? -100 : 0,
        icon: L.divIcon({ className: 'inc-igne', iconSize: [PW, PH], iconAnchor: [PW / 2, PH - 1], html: igne(k, false) }) })
        .bindTooltip(ipucu(k, oz, false), { direction: 'top', offset: [0, -PH + 2], opacity: 1 })
        .bindPopup(ipucu(k, oz, !k.tur), { offset: [0, -PH + 6], autoPanPaddingTopLeft: [52, 12], autoPanPaddingBottomRight: [12, 12] })
        .addTo(grup);
      m.on('popupopen', () => m.closeTooltip());
      isaret[k.id] = m;
    });
    if (noktalar.length) harita.fitBounds(L.latLngBounds(noktalar.map((k) => [k.lat, k.lon])).pad(0.3), { maxZoom: 12 });
    else harita.setView([38.42, 27.14], 9);
    liste.querySelectorAll('[data-inc-nokta]').forEach((b) => b.addEventListener('click', () => { const m = isaret[b.getAttribute('data-inc-nokta')]; if (m) { harita.panTo(m.getLatLng()); m.openPopup(); } }));
    // dar haritada etiketler üst üste biner: gizlenir, değerler listede ve ipucunda kalır
    if (!document.getElementById('incIgneStil')) {
      const st = document.createElement('style'); st.id = 'incIgneStil';
      st.textContent = '#incHaritaKap.inc-dar .inc-igne-etiket{display:none}'; document.head.appendChild(st);
      window.addEventListener('resize', () => { const k = document.getElementById('incHaritaKap'); if (k) k.classList.toggle('inc-dar', k.clientWidth > 0 && k.clientWidth < 560); });
    }
    el.classList.toggle('inc-dar', el.clientWidth > 0 && el.clientWidth < 560);
    setTimeout(() => { if (harita) { harita.invalidateSize(); el.classList.toggle('inc-dar', el.clientWidth > 0 && el.clientWidth < 560); } }, 60);
  }
  let ilceVeri = null;
  async function ilceKatmani() {
    try {
      if (!ilceVeri) ilceVeri = await (await fetch('data/izmir_ilceler.geojson')).json();
      if (!harita) return;
      L.geoJSON(ilceVeri, { interactive: false, style: { color: koyu() ? '#475569' : '#94a3b8', weight: 1, fill: false } }).addTo(harita).bringToBack();
      harita.attributionControl.addAttribution('İlçe sınırları: İzBB Açık Veri (CC BY 4.0)');
    } catch (e) { /* sınırlar olmadan da çalışır */ }
  }

  // ---------- tesis sayfası ----------
  function tesisCiz(t) {
    const el = document.getElementById('incSayfa'); if (!t) { sayfa = 'genel'; genelCiz(); return; }
    const o = tesisOzet(t, takip);
    const durumRenk = (d) => (d === 'kotu' ? 'text-red-400' : d === 'iyi' ? 'text-emerald-400' : 'text-white');
    const kunye = `<div class="glass-card rounded-2xl p-5">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h3 class="text-base font-semibold text-white">${esc(t.ad)}</h3>
        <span class="text-xs text-slate-400">${nokta(sirketRenk(t.sirket))}${esc(sirketAd(t.sirket))} • ${esc(t.ilce || '')}${t.yaklasik ? ' (yaklaşık konum)' : ''}</span></div>
      <p class="text-sm text-white mt-2 leading-relaxed">${esc(t.one_cikan || '')}</p>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3 text-xs">
        <div><div class="text-[11px] text-slate-500">Saha ziyareti</div><div class="text-slate-200">${tarih(t.saha_tarihi)}</div></div>
        <div><div class="text-[11px] text-slate-500">Rapor</div><div class="text-slate-200">${t.rapor_tarihi ? tarih(t.rapor_tarihi) : esc(t.rapor_durumu || '—')}</div></div>
        <div><div class="text-[11px] text-slate-500">Enerji tüketimi</div><div class="text-slate-200">${typeof t.tep === 'number' ? `${tr(t.tep, t.tep < 100 ? 2 : 0)} TEP (${esc(t.tep_donem || '')})` : '—'}</div></div>
        <div><div class="text-[11px] text-slate-500">Önlem takibi</div><div class="text-slate-200">${o.tamam}/${o.onlem} tamamlandı</div></div></div>
      ${t.kunye || t.tep_not ? `<p class="text-[11px] text-slate-500 mt-3">${esc([t.kunye, t.tep_not].filter(Boolean).join(' • '))}</p>` : ''}</div>`;
    const gost = (t.gostergeler || []).length ? `<div class="olcum-seridi grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">${t.gostergeler.map((g) => `<div class="glass-card p-5"><div class="text-2xl font-semibold leading-none tabular-nums ${durumRenk(g.durum)}">${esc(g.deger)}</div><div class="text-xs text-slate-400 mt-2">${esc(g.etiket)}</div></div>`).join('')}</div>` : '';
    const liste = (baslik, l, bos) => `<div class="glass-card rounded-2xl p-5"><h3 class="text-sm font-semibold text-white">${baslik}</h3>${(l || []).length ? `<ul class="mt-2 text-xs text-slate-300 space-y-1.5 list-disc pl-4">${l.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : `<p class="text-xs text-slate-500 mt-2">${bos}</p>`}</div>`;
    const ikili = `<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">${liste('Bulgular', t.bulgular, 'Kayıt yok.')}${liste('Teyit bekleyenler', t.teyit, 'Teyit bekleyen madde yok.')}${liste('İştirakten beklenen', t.beklenti, 'Kayıt yok.')}</div>`;

    const pot = t.potansiyel || [];
    const potHtml = pot.length ? `<div class="glass-card overflow-hidden"><div class="px-5 py-3 border-b border-slate-800 flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">Tasarruf potansiyeli</h3><span class="text-[11px] text-slate-500">Ön analiz; GES satırları birbirinin alternatifidir.</span></div>
      <div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:820px"><thead class="text-slate-400"><tr class="border-b border-slate-800">
        <th class="px-5 py-2 text-left font-medium" style="min-width:14rem">Kalem</th><th class="px-3 text-right font-medium">Yıllık enerji</th><th class="px-3 text-right font-medium">TL</th><th class="px-3 text-right font-medium">Yatırım</th><th class="px-3 text-right font-medium">Geri ödeme</th><th class="px-3 text-right font-medium">tCO₂/yıl</th><th class="px-5 text-left font-medium" style="min-width:14rem">Not</th></tr></thead>
      <tbody class="divide-y divide-slate-800/70">${pot.map((p) => `<tr class="align-top"><td class="px-5 py-2.5 text-slate-100">${esc(p.kalem)}</td>
        <td class="px-3 py-2.5 text-right text-slate-200 whitespace-nowrap">${p.kwh != null ? `${tr(p.kwh)} kWh` : p.sm3 != null ? `${tr(p.sm3)} Sm³` : '—'}</td>
        <td class="px-3 py-2.5 text-right text-slate-200 whitespace-nowrap">${p.tl != null ? tl(p.tl) : p.tl_min != null ? esc(tlAralik(p.tl_min, p.tl_max)) : '—'}${p.tl_not ? `<span class="block text-[11px] text-slate-500 whitespace-normal">${esc(p.tl_not)}</span>` : p.tur === 'ges' && p.tl_min != null ? '<span class="block text-[11px] text-slate-500">yıllık</span>' : ''}</td>
        <td class="px-3 py-2.5 text-right text-slate-200 whitespace-nowrap">${p.yatirim != null ? tl(p.yatirim) : p.yatirim_min != null ? esc(tlAralik(p.yatirim_min, p.yatirim_max)) : '—'}</td>
        <td class="px-3 py-2.5 text-right text-slate-200 whitespace-nowrap">${p.geri_min != null ? `${p.geri_min === p.geri_max ? ondalik(p.geri_min) : `${ondalik(p.geri_min)}–${ondalik(p.geri_max)}`} yıl` : '—'}</td>
        <td class="px-3 py-2.5 text-right text-slate-200">${p.co2 != null ? tr(p.co2, p.co2 < 100 ? 1 : 0) : '—'}</td>
        <td class="px-5 py-2.5 text-slate-400">${esc(p.not || '')}</td></tr>`).join('')}</tbody></table></div></div>` : '';

    const g = t.ges;
    const gesHtml = g ? `<div class="glass-card rounded-2xl p-5 space-y-3"><div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">Çatı GES ön analizi</h3><span class="text-xs text-slate-400">${aralik(g.min_kwp, g.max_kwp, g.min_kwp % 1 ? 2 : 0)} kWp</span></div>
      <p class="text-xs text-slate-300">${esc(g.aciklama || '')}</p>
      ${(g.senaryolar || []).length ? `<div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:640px"><thead class="text-slate-400"><tr class="border-b border-slate-800"><th class="py-2 pr-3 text-left font-medium">Senaryo</th><th class="px-3 text-right font-medium">Güç</th><th class="px-3 text-right font-medium">Yıllık üretim</th><th class="px-3 text-right font-medium">Yatırım</th><th class="px-3 text-right font-medium">Yıllık tasarruf</th><th class="px-3 text-right font-medium">Geri ödeme</th><th class="pl-3 text-right font-medium">Diğer</th></tr></thead>
        <tbody class="divide-y divide-slate-800/70">${g.senaryolar.map((s) => `<tr><td class="py-2 pr-3 text-slate-100">${esc(s.ad)}</td><td class="px-3 text-right text-slate-200 whitespace-nowrap">${tr(s.kwp, s.kwp % 1 ? 2 : 0)} kWp${s.kwe ? ` / ${tr(s.kwe)} kWe` : ''}</td>
          <td class="px-3 text-right text-slate-200">${s.kwh != null ? tr(s.kwh) + ' kWh' : '—'}</td><td class="px-3 text-right text-slate-200 whitespace-nowrap">${s.yatirim != null ? tl(s.yatirim) : '—'}</td>
          <td class="px-3 text-right text-slate-200 whitespace-nowrap">${esc(s.tasarruf || '—')}</td><td class="px-3 text-right text-slate-200 whitespace-nowrap">${esc(s.geri || '—')}</td>
          <td class="pl-3 text-right text-slate-400 whitespace-nowrap">${esc([s.oz_tuketim ? `öz tüketim/karşılama ${s.oz_tuketim}` : '', s.kirpilan ? `kırpılan ${s.kirpilan}` : '', s.co2 != null ? `${tr(s.co2, 1)} tCO₂/yıl` : ''].filter(Boolean).join(' • ') || '—')}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${g.on_kosul ? `<p class="text-xs"><b class="text-amber-300">Ön koşul:</b> <span class="text-slate-300">${esc(g.on_kosul)}</span></p>` : ''}
      ${(g.karar_oncesi || []).length ? `<p class="text-xs text-slate-400">Karardan önce: ${g.karar_oncesi.map(esc).join(' • ')}</p>` : ''}</div>` : '';

    const onlemler = (t.onlemler || []).slice().sort((a, b) => oncelikSira(a.oncelik) - oncelikSira(b.oncelik));
    const secim = (on) => `<select aria-label="Durum: ${esc(on.metin)}" onchange="IstInceleme.takip('${on.id}','durum',this.value)" class="bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs">${DURUMLAR.map((d) => `<option ${durumu(on, takip) === d ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
    const girdi = (on, alan, tip, yer) => `<input type="${tip}" value="${esc((takip[on.id] && takip[on.id][alan]) || on[alan] || '')}" placeholder="${yer}" aria-label="${yer}: ${esc(on.metin)}" onchange="IstInceleme.takip('${on.id}','${alan}',this.value)" class="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs" />`;
    const onlemHtml = `<div class="glass-card overflow-hidden"><div class="px-5 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div><h3 class="text-sm font-semibold text-white">Önlemler ve takip</h3><div class="text-[11px] text-slate-500">${o.onlem} önlem • ${o.yuksek} yüksek öncelikli • ${o.hemen} hemen uygulanabilir. Durum, sorumlu ve termin bu tarayıcıda saklanır.</div></div>
        <div class="flex flex-wrap gap-2"><button type="button" onclick="IstInceleme.csv()" class="px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 hover:text-white">Takibi CSV indir</button>
          <button type="button" onclick="IstInceleme.yedek()" class="px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 hover:text-white">Yedek al</button>
          <label class="px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 hover:text-white cursor-pointer">Yedeği yükle<input type="file" accept=".json" class="hidden" onchange="IstInceleme.yedekYukle(this)"></label></div></div>
      <div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:860px"><thead class="text-slate-400"><tr class="border-b border-slate-800">
        <th class="px-5 py-2 text-left font-medium" style="width:8rem">Öncelik</th><th class="px-3 text-left font-medium">Önlem</th><th class="px-3 text-left font-medium" style="width:9.5rem">Durum</th><th class="px-3 text-left font-medium" style="width:10rem">Sorumlu</th><th class="px-5 text-left font-medium" style="width:9rem">Termin</th></tr></thead>
      <tbody class="divide-y divide-slate-800/70">${onlemler.map((on) => `<tr class="align-top"><td class="px-5 py-2 text-slate-300 whitespace-nowrap">${nokta(ONCELIK_RENK[on.oncelik] || '#94a3b8')}${esc(on.oncelik === 'Hemen' ? 'Hemen (maliyetsiz)' : on.oncelik || 'Belirtilmedi')}</td>
        <td class="px-3 py-2 text-slate-100">${esc(on.metin)}${on.not ? `<span class="block text-[11px] text-slate-500">${esc(on.not)}</span>` : ''}</td>
        <td class="px-3 py-2">${secim(on)}</td><td class="px-3 py-2">${girdi(on, 'sorumlu', 'text', 'Sorumlu')}</td><td class="px-5 py-2">${girdi(on, 'termin', 'date', 'Termin')}</td></tr>`).join('')}</tbody></table></div></div>`;

    el.innerHTML = kunye + gost + ikili + potHtml + gesHtml + onlemHtml;
  }

  // ---------- dışa açık ----------
  async function ac() { const el = kap(); if (!el) return; if (!D) { el.innerHTML = '<div class="iskelet-kap p-4" role="status" aria-live="polite"><span class="iskelet-satir orta"></span><span class="iskelet-satir"></span><span class="iskelet-satir kisa"></span><span class="iskelet-yazi">Yükleniyor…</span></div>'; await yukle(); } ciz(); }
  function dosya(inp) {
    const f = inp.files && inp.files[0]; if (!f) return;
    f.text().then((m) => {
      let v; try { v = JSON.parse(m); } catch (e) { hataMetni = 'Dosya okunamadı: geçerli bir JSON değil.'; bosEkran(); return; }
      const h = dogrula(v);
      if (h.length) { hataMetni = 'Dosyada sorun var:\n' + h.slice(0, 8).join('\n'); bosEkran(); return; }
      D = v; gecici = true; hataMetni = ''; sayfa = 'genel'; ciz();
    });
  }
  function takipYaz(id, alan, deger) {
    takip[id] = Object.assign({}, takip[id], { [alan]: deger });
    if (!deger) delete takip[id][alan];
    if (!Object.keys(takip[id]).length) delete takip[id];
    takipKaydet();
    if (ortakAcik) OrtakTakip.yaz('istirak_onlem', id, takip[id] || null);
    if (alan === 'durum') ciz();
  }
  function indir(ad, icerik, tur) {
    const u = URL.createObjectURL(new Blob([icerik], { type: tur })), a = document.createElement('a');
    a.href = u; a.download = ad; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
  }
  function csv() {
    if (!D) return;
    const q = (s) => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
    const satir = ['İştirak;Tesis;Öncelik;Önlem;Durum;Sorumlu;Termin'];
    D.tesisler.filter((t) => sirket === 'hepsi' || t.sirket === sirket).forEach((t) => (t.onlemler || []).forEach((on) => {
      const k = takip[on.id] || {};
      satir.push([sirketAd(t.sirket), t.ad, on.oncelik || '', on.metin, durumu(on, takip), k.sorumlu || on.sorumlu || '', k.termin || on.termin || ''].map(q).join(';'));
    }));
    indir('istirak-inceleme-onlem-takibi.csv', '\ufeff' + satir.join('\n'), 'text/csv;charset=utf-8');
  }
  function yedekYukle(inp) {
    const f = inp.files && inp.files[0]; if (!f) return;
    f.text().then((m) => { try { const v = JSON.parse(m); if (!v || typeof v !== 'object') throw new Error(); takip = v; takipKaydet(); ciz(); } catch (e) { alert('Yedek dosyası okunamadı.'); } });
  }

  // Ana sayfa (anasayfa.js) için: parola oturumda varsa veri sekme açılmadan sessizce açılır; özet orada hesaplanır.
  if ((location.hash || '').slice(1) !== 'inceleme') yukle().then(() => { if (window.AnaSayfa && AnaSayfa.inceleme) AnaSayfa.inceleme(); }).catch(() => {});

  return Object.assign(hesap, {
    veri: () => D, takipVeri: () => takip, geciciMi: () => gecici, yuklemeDurumu: () => durumYukle,
    ac, dosya, csv, yedekYukle,
    yedek() { indir('istirak-inceleme-takip-yedek.json', JSON.stringify(takip, null, 1), 'application/json'); },
    takip: takipYaz,
    sirket(id) { sirket = id; sayfa = 'genel'; ciz(); window.scrollTo({ top: 0 }); },
    tesis(id) { if (harita) harita.closePopup(); sayfa = id; ciz(); window.scrollTo({ top: 0 }); },
  });
});
