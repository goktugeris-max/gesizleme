/* Özet sayfasında "ISO 50001 tesisleri" haritası: 3 tesis (AASSM, Buz Sporları, Buca SYK) İzmir haritasında; üzerine gelince (telefonda dokununca)
 * son 30 günün elektrik tüketimi (TEP; kWh × 0,000086).
 *
 * Konumlar: depoda tesis konumu yoktu; açık kaynaklardan alındı (17.12.2026), aşağıdaki KONUM listesinde kaynağıyla. Buca SYK işaretçisi kampüsün
 * tek noktasıdır (Zübeyde Hanım Huzurevi adresi); kampüs içindeki binalar ve kampüs dışındaki tesisatlar (varsa) ayrı gösterilmez.
 * Tüketim: ARİL OSOS günlük verisi (osos-panel.js ile aynı şifreli kaynak, parola oturumdaki 'elp'). Tesisin "ISO tesisi" seçilmiş tüm tesisatları
 * toplanır; yalnız tüm tesisatların verisi olan günler sayılır (osos-panel `toplamTesisat`). Dönem: tesisin verisi olan son günden geriye 30 gün.
 * Parola yoksa harita yalnız konumları gösterir, tüketim yazılmaz. Tesisat numarası hiçbir yerde gösterilmez.
 * Saf hesap (donemOzet) Node'da da çalışır: node scripts/isoharita_test.js
 */
(function (kok, fabrika) {
  const m = fabrika(kok.OsosPanel || (typeof require === 'function' ? require('./osos-panel.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.IsoHarita = m;
})(typeof self !== 'undefined' ? self : this, function (OP) {
  'use strict';
  const GUN = 30;
  // Elektrik kWh → TEP (ton eşdeğer petrol): 860 kcal/kWh; baz.js ve etüt raporlarıyla aynı katsayı.
  const TEP_KWH = 0.000086;
  // TEP yazımı: küçük değerlerde ondalık artar (30 günlük tesis tüketimi birkaç TEP ile birkaç on TEP arası).
  const tepBasamak = (t) => (t >= 100 ? 0 : t >= 10 ? 1 : 2);
  // yaklasik: true → konum tesisin kendisi değil, yakın bir adres ya da tek kaynaktan; haritada kesikli çerçeveyle gösterilir
  const KONUM = [
    { id: 'aassm', ad: 'Ahmed Adnan Saygun Sanat Merkezi', kisa: 'AASSM', ilce: 'Konak', lat: 38.39694, lon: 27.07833, yaklasik: false,
      kaynak: 'Vikipedi (Ahmed Adnan Saygun Arts Center), Mithatpaşa Cad. No:1087, Güzelyalı' },
    { id: 'buz', ad: 'Buz Sporları Salonu', kisa: 'Buz Sporları', ilce: 'Bornova', lat: 38.46802, lon: 27.21260, yaklasik: false,
      kaynak: 'Vikipedi (Ice Sports Hall, İzmir), Aşık Veysel Rekreasyon Alanı, Erzene Mah.' },
    { id: 'buca', ad: 'Buca Sosyal Yaşam Kampüsü', kisa: 'Buca SYK', ilce: 'Buca', lat: 38.40205, lon: 27.15111, yaklasik: true,
      kaynak: 'Zübeyde Hanım Huzurevi adresi (izmir.bel.tr: Aydoğdu Mah. 1263 Sk. No:1D Evka-1) ve iki harita dizini; kampüsün tek noktası' },
  ];

  // ---------- saf hesap ----------
  const gunEkle = (g, n) => new Date(Date.parse(g + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  // liste: [{ ad, T }] (T: osos tesisatı, T.gunluk = { 'YYYY-AA-GG': kWh }); gun: dönem uzunluğu (takvim günü)
  // çıktı: { bas, son, gun (verisi olan gün sayısı), toplam, ortalama (kWh/gün), onceki (aynı uzunlukta önceki dönem, tam değilse null), tesisat: [{ ad, kwh }] } ya da null
  function donemOzet(liste, gun) {
    gun = gun || GUN;
    if (!liste || !liste.length) return null;
    const G = (OP && OP.toplamTesisat ? OP.toplamTesisat(liste.map((x) => x.T)) : { gunluk: {} }).gunluk;
    const gunler = Object.keys(G).sort();
    if (!gunler.length) return null;
    const son = gunler[gunler.length - 1], bas = gunEkle(son, -(gun - 1));
    const icinde = gunler.filter((g) => g >= bas && g <= son);
    const toplam = icinde.reduce((t, g) => t + G[g], 0);
    const oBas = gunEkle(bas, -gun), oSon = gunEkle(bas, -1);
    const oGun = gunler.filter((g) => g >= oBas && g <= oSon);
    const onceki = oGun.length === gun && icinde.length === gun ? oGun.reduce((t, g) => t + G[g], 0) : null;
    const tesisat = liste.map((x) => ({ ad: x.ad, kwh: icinde.reduce((t, g) => t + ((x.T.gunluk || {})[g] || 0), 0) })).sort((a, b) => b.kwh - a.kwh);
    return { bas: icinde[0], son, gun: icinde.length, toplam, ortalama: toplam / icinde.length, onceki, tesisat };
  }

  const hesap = { donemOzet, KONUM, GUN, TEP_KWH, tepBasamak };
  if (typeof document === 'undefined') return hesap;

  // ---------- tarayıcı ----------
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (n, k) => (n == null || !isFinite(n) ? '—' : n.toLocaleString('tr-TR', { minimumFractionDigits: k || 0, maximumFractionDigits: k || 0 }));
  const tarih = (g) => (g ? `${+g.slice(8)} ${AY[+g.slice(5, 7) - 1]}` : '—');
  const tepYaz = (kwh) => { const t = kwh * TEP_KWH; return `${tr(t, tepBasamak(t))} TEP`; };
  const parola = () => { try { return sessionStorage.getItem('elp'); } catch (e) { return null; } };
  const kurum = () => (typeof TV === 'function' ? TV() : '#211950');
  const koyu = () => (typeof koyuMu === 'function' && koyuMu());

  let harita = null, grup = null, ozet = {}, durum = 'bos', yukleniyor = null;

  function iskelet(kap) {
    kap.innerHTML = `<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 class="text-sm font-semibold text-white">ISO 50001 tesisleri</h3>
        <span id="isoHaritaNot" class="text-[11px] text-slate-500"></span></div>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-3">
        <div id="isoHaritaKap" class="lg:col-span-2 h-72 sm:h-80 rounded-md overflow-hidden border border-slate-800" role="region" aria-label="ISO 50001 tesisleri haritası"></div>
        <div id="isoHaritaListe" class="text-xs"></div></div>
      <p class="text-[11px] text-slate-500 mt-2">Tüketim GDZ ARİL saatlik verisinden (OSOS, şebekeden çekiş); TEP = kWh × 0,000086. Bilgi amaçlıdır, tahakkuka esas değildir. Buca SYK konumu yaklaşıktır (kampüsün tek noktası).</p>`;
  }

  function haritaKur() {
    const el = document.getElementById('isoHaritaKap');
    if (!el || !window.L) return false;
    if (harita && harita.getContainer() === el) return true;
    if (harita) { harita.remove(); harita = null; }
    const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/', tur = koyu() ? 'Dark' : 'Light';
    harita = L.map(el, { scrollWheelZoom: false, layers: [
      L.tileLayer(esri + `Canvas/World_${tur}_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap katkıcıları' }),
      L.tileLayer(esri + `Canvas/World_${tur}_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 16 })] });
    harita.on('click focus', () => harita.scrollWheelZoom.enable());
    harita.on('mouseout blur', () => harita.scrollWheelZoom.disable());
    ilceKatmani();
    grup = L.featureGroup().addTo(harita);
    harita.fitBounds(L.latLngBounds(KONUM.map((k) => [k.lat, k.lon])).pad(0.35), { maxZoom: 12 });
    return true;
  }

  // ilçe sınırları (data/izmir_ilceler.geojson, İzBB Açık Veri, CC BY 4.0; GES harita panosuyla aynı dosya): ince çizgi, yön bulmayı kolaylaştırır
  let ilceVeri = null;
  async function ilceKatmani() {
    try {
      if (!ilceVeri) ilceVeri = await (await fetch('data/izmir_ilceler.geojson')).json();
      if (!harita) return;
      L.geoJSON(ilceVeri, { interactive: false, style: { color: koyu() ? '#475569' : '#94a3b8', weight: 1, fill: false } }).addTo(harita).bringToBack();
      harita.attributionControl.addAttribution('İlçe sınırları: İzBB Açık Veri (CC BY 4.0)');
    } catch (e) { /* sınırlar olmadan da çalışır */ }
  }

  function icerik(k, tik) {
    const o = ozet[k.id];
    let govde;
    if (durum === 'parola') govde = '<div style="margin-top:4px;color:#64748b">Tüketim yönetici girişiyle görünür.</div>';
    else if (durum === 'yukleniyor' || durum === 'bos') govde = '<div style="margin-top:4px;color:#64748b">Tüketim yükleniyor…</div>';
    else if (durum !== 'hazir') govde = '<div style="margin-top:4px;color:#64748b">OSOS verisi açılamadı.</div>';
    else if (!o) govde = '<div style="margin-top:4px;color:#64748b">Bu tesis için OSOS tesisatı seçilmemiş.</div>';
    else {
      const deg = o.onceki ? o.toplam / o.onceki - 1 : null;
      govde = `<div style="margin-top:4px;font-size:15px;font-weight:600">${tepYaz(o.toplam)}</div>
        <div style="color:#64748b">Son ${GUN} gün: ${tarih(o.bas)} – ${tarih(o.son)}${o.gun < GUN ? `, ${o.gun} günlük veri` : ''}</div>
        <div style="color:#64748b">Günlük ortalama ${tr(o.ortalama * TEP_KWH, 3)} TEP${deg != null ? `; önceki ${GUN} güne göre ${deg >= 0 ? '+' : '−'}%${tr(Math.abs(deg) * 100, 1)}` : ''}</div>
        ${o.tesisat.length > 1 ? `<div style="margin-top:4px;border-top:1px solid #e2e8f0;padding-top:4px">${o.tesisat.map((t) => `<div style="display:flex;justify-content:space-between;gap:12px"><span>${esc(t.ad)}</span><span style="font-variant-numeric:tabular-nums">${tepYaz(t.kwh)}</span></div>`).join('')}</div>` : ''}`;
    }
    const en = genislik();
    return `<div style="min-width:${Math.min(180, en)}px;max-width:${en}px;font:12.5px/1.4 'IBM Plex Sans',system-ui"><b>${esc(k.ad)}</b><div style="color:#64748b">${esc(k.ilce)}${k.yaklasik ? ', yaklaşık konum' : ''}</div>${govde}${tik ? `<div style="margin-top:6px"><a href="#iso" onclick="IsoHarita.git('${k.id}');return false" style="text-decoration:underline">ISO 50001 sayfasında aç</a></div>` : ''}</div>`;
  }

  // Dar ekranda açılır kutu haritadan taşmasın: yakınlaştırma düğmeleri (sol üst) ve kenar payı kadar daralt.
  function genislik() {
    return harita ? Math.max(140, Math.min(260, harita.getSize().x - 104)) : 260;
  }

  function isaretciler() {
    if (!harita) return;
    grup.clearLayers();
    const enBuyuk = Math.max(1, ...KONUM.map((k) => (ozet[k.id] ? ozet[k.id].toplam : 0)));
    const renk = kurum(), cerceve = koyu() ? '#0f1623' : '#fff';
    KONUM.forEach((k) => {
      const o = ozet[k.id], r = o ? 9 + 13 * Math.sqrt(o.toplam / enBuyuk) : 10;
      const hale = koyu() ? '#090d16' : '#fff', yazi = koyu() ? '#e2e8f0' : '#1e293b';
      const ic = `<div style="position:relative;width:${r * 2}px;height:${r * 2}px"><div style="width:100%;height:100%;border-radius:50%;background:${renk};opacity:.9;border:2px solid ${cerceve};box-sizing:border-box;${k.yaklasik ? `outline:1.5px dashed ${renk};outline-offset:2px` : ''}"></div>`
        + `<span style="position:absolute;left:${r * 2 + 5}px;top:50%;transform:translateY(-50%);white-space:nowrap;font:600 11.5px/1 'IBM Plex Sans',system-ui;color:${yazi};text-shadow:0 0 3px ${hale},0 0 3px ${hale},0 0 3px ${hale};pointer-events:none">${esc(k.kisa)}</span></div>`;
      const m = L.marker([k.lat, k.lon], { keyboard: true, title: k.ad, alt: k.ad, icon: L.divIcon({ className: '', iconSize: [r * 2, r * 2], iconAnchor: [r, r], html: ic }) })
        .bindTooltip(icerik(k, false), { direction: 'top', offset: [0, -r], opacity: 1 })
        .bindPopup(icerik(k, true), { offset: [0, -r + 4], maxWidth: genislik() + 4, autoPanPaddingTopLeft: [52, 12], autoPanPaddingBottomRight: [12, 12] })
        .addTo(grup);
      m.on('popupopen', () => m.closeTooltip());
    });
  }

  function liste() {
    const el = document.getElementById('isoHaritaListe'), not = document.getElementById('isoHaritaNot');
    if (!el) return;
    if (not) not.textContent = durum === 'hazir' ? `Son ${GUN} gün elektrik tüketimi (TEP), üzerine gelin ya da dokunun` : durum === 'parola' ? 'Tüketim için yönetici girişi gerekir' : '';
    const satir = (k) => {
      const o = ozet[k.id];
      const deger = durum !== 'hazir' ? '' : o ? `<span class="font-semibold text-white tabular-nums whitespace-nowrap">${tepYaz(o.toplam)}</span>` : '<span class="text-slate-500">veri yok</span>';
      return `<button type="button" data-iso-harita="${k.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-800 text-left hover:text-white">
        <span><span class="text-slate-200">${esc(k.ad)}</span><span class="block text-[11px] text-slate-500">${esc(k.ilce)}${o ? `, ${tarih(o.bas)} – ${tarih(o.son)}` : ''}</span></span>${deger}</button>`;
    };
    const toplam = KONUM.reduce((t, k) => t + (ozet[k.id] ? ozet[k.id].toplam : 0), 0);
    el.innerHTML = KONUM.map(satir).join('') + (durum === 'hazir' && toplam
      ? `<div class="flex justify-between gap-3 pt-2.5 text-slate-400"><span>Üç tesis toplamı</span><span class="tabular-nums whitespace-nowrap">${tepYaz(toplam)}</span></div>`
      : durum === 'parola' ? '<p class="pt-2.5 text-[11px] text-slate-500">Elektrik ya da ISO 50001 sekmesinde parolayı girince tüketim burada görünür.</p>' : '');
    el.querySelectorAll('[data-iso-harita]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-iso-harita'), k = KONUM.find((x) => x.id === id);
      grup.eachLayer((m) => { if (m.options.title === k.ad) { harita.panTo(m.getLatLng()); m.openPopup(); } });
    }));
  }

  async function veriAl() {
    if (!parola()) { durum = 'parola'; ozet = {}; return; }
    if (!OP || !OP.veriAl) { durum = 'hata'; return; }
    durum = 'yukleniyor';
    const V = await OP.veriAl();
    if (!V) { durum = OP.durum && OP.durum() === 'parola' ? 'parola' : 'hata'; ozet = {}; return; }
    const tesisatlar = Object.values(V.tesisatlar || {});
    ozet = {};
    KONUM.forEach((k) => {
      const ls = tesisatlar.filter((T) => T.iso_tesis === k.id).map((T) => ({ ad: T.etiket || 'Adsız tesisat', T }));
      const o = donemOzet(ls, GUN); if (o) ozet[k.id] = o;
    });
    durum = 'hazir';
  }

  // Özet sekmesi görünür olunca çağrılır (dashboard.js sekmeGoster)
  async function ac() {
    const kap = document.getElementById('ozetIsoHarita');
    if (!kap || !window.L) return;
    if (!document.getElementById('isoHaritaKap')) iskelet(kap);
    haritaKur();
    setTimeout(() => harita && harita.invalidateSize(), 60);
    const istenen = parola() ? 'hazir' : 'parola';
    if (durum !== istenen || durum !== 'hazir') {
      if (!yukleniyor) yukleniyor = veriAl().catch(() => { durum = 'hata'; }).finally(() => { yukleniyor = null; });
      isaretciler(); liste();
      await yukleniyor;
    }
    isaretciler(); liste();
  }

  function git(id) {
    if (window.Iso) { if (Iso.sec) Iso.sec(id); Iso.alt('osos'); }
    location.hash = '#iso';
  }

  // açılışta Özet görünürse çiz (dashboard.js ilk sekmeyi bu dosya yüklenmeden gösterir)
  const ilk = () => { const t = document.getElementById('tab-ozet'); if (t && !t.classList.contains('hidden')) ac(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ilk); else setTimeout(ilk, 0);

  return Object.assign(hesap, { ac, git });
});
