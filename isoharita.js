/* ISO 50001 → Özet sayfasında "ISO 50001 tesisleri" haritası: 3 tesis (AASSM, Buz Sporları, Buca SYK) İzmir haritasında; üzerine gelince
 * (telefonda dokununca) seçili yılın enerji tüketimi TEP olarak (elektrik + doğalgaz).
 *
 * Veri: iso.js'nin çözdüğü ISO 50001 verisi (Excel takip değerleri). iso.js `haritaVeri()` her tesis için seçili yılın elektrik ve doğalgaz
 * TEP'ini ve verisi olan ay sayısını verir; dönüşüm iso.js `tepHesap` ile aynı (elektrik kWh × 0,000086, doğalgaz Sm³ × 0,000825,
 * etüt raporlarıyla aynı; motorin dahil değil). Yıl, sayfanın üstündeki Yıl seçiminden gelir; yıl bitmemişse "Oca–Kas 2026" gibi yazılır.
 *
 * Konumlar: depoda tesis konumu yoktu; açık kaynaklardan alındı (17.12.2026), aşağıdaki KONUM listesinde kaynağıyla. Buca SYK işaretçisi kampüsün
 * tek noktasıdır (Zübeyde Hanım Huzurevi adresi); kampüs içindeki binalar ayrı gösterilmez.
 * Saf hesap (ozetle, donemEtiketi, tepBasamak) Node'da da çalışır: node scripts/isoharita_test.js
 */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.IsoHarita = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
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
  // TEP yazımı: küçük değerlerde ondalık artar
  const tepBasamak = (t) => (t >= 100 ? 0 : t >= 10 ? 1 : 2);
  // ay: yılın verisi olan ay sayısı (0–12); yıl tamamsa yalnız yıl
  const donemEtiketi = (yil, ay) => (ay && ay < 12 ? `${ay > 1 ? 'Oca–' : ''}${AY[ay - 1]} ${yil}` : String(yil));
  // veri: { yil, tesisler: [{ id, ad, elek, gaz, ay }] } (iso.js haritaVeri) → { yil, tesis: { id: { elek, gaz, toplam, ay } }, toplam, enBuyuk }
  // Verisi olmayan (elektrik ve doğalgaz 0) tesis listeye girmez.
  function ozetle(veri) {
    const tesis = {};
    ((veri && veri.tesisler) || []).forEach((t) => {
      const elek = +t.elek || 0, gaz = +t.gaz || 0;
      if (elek + gaz > 0) tesis[t.id] = { elek, gaz, toplam: elek + gaz, ay: t.ay || 0 };
    });
    const degerler = Object.values(tesis).map((x) => x.toplam);
    return { yil: veri ? veri.yil : null, tesis, toplam: degerler.reduce((a, b) => a + b, 0), enBuyuk: Math.max(0, ...degerler) };
  }

  const hesap = { KONUM, tepBasamak, donemEtiketi, ozetle };
  if (typeof document === 'undefined') return hesap;

  // ---------- tarayıcı ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (n, k) => (n == null || !isFinite(n) ? '—' : n.toLocaleString('tr-TR', { minimumFractionDigits: k || 0, maximumFractionDigits: k || 0 }));
  const tepYaz = (t) => `${tr(t, tepBasamak(t))} TEP`;
  const kurum = () => (typeof TV === 'function' ? TV() : '#211950');
  const koyu = () => (typeof koyuMu === 'function' && koyuMu());
  const SECILI = '#f5b301';   // ISO sekmesinde seçili tesis düğmesiyle aynı amber

  let harita = null, grup = null, oz = ozetle(null), secili = null;

  function iskelet(kap) {
    kap.innerHTML = `<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 class="text-sm font-semibold text-white">ISO 50001 tesisleri</h3>
        <span id="isoHaritaNot" class="text-[11px] text-slate-500"></span></div>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-3">
        <div id="isoHaritaKap" class="lg:col-span-2 h-72 sm:h-80 rounded-md overflow-hidden border border-slate-800" role="region" aria-label="ISO 50001 tesisleri haritası"></div>
        <div id="isoHaritaListe" class="text-xs"></div></div>
      <p class="text-[11px] text-slate-500 mt-2">Elektrik ve doğalgaz, ISO 50001 takip verisinden; TEP = elektrik kWh × 0,000086 + doğalgaz Sm³ × 0,000825 (etüt raporlarıyla aynı, motorin dahil değil). Buca SYK konumu yaklaşıktır (kampüsün tek noktası).</p>`;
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

  // Dar ekranda açılır kutu haritadan taşmasın: yakınlaştırma düğmeleri (sol üst) ve kenar payı kadar daralt.
  function genislik() {
    return harita ? Math.max(140, Math.min(260, harita.getSize().x - 104)) : 260;
  }

  function icerik(k, tik) {
    const o = oz.tesis[k.id], en = genislik();
    const satir = (ad, renk, t) => `<div style="display:flex;justify-content:space-between;gap:12px"><span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${renk};margin-right:5px"></span>${ad}</span><span style="font-variant-numeric:tabular-nums">${tepYaz(t)}</span></div>`;
    const govde = o
      ? `<div style="margin-top:4px;font-size:15px;font-weight:600">${tepYaz(o.toplam)}</div>
        <div style="color:#64748b">${donemEtiketi(oz.yil, o.ay)}, elektrik + doğalgaz</div>
        <div style="margin-top:4px;border-top:1px solid #e2e8f0;padding-top:4px">${satir('Elektrik', '#f5b301', o.elek)}${satir('Doğalgaz', '#3f8fd2', o.gaz)}</div>`
      : `<div style="margin-top:4px;color:#64748b">${esc(oz.yil)} için veri yok.</div>`;
    const dugme = !tik ? '' : k.id === secili
      ? '<div style="margin-top:6px;color:#64748b">Sayfada bu tesis seçili.</div>'
      : `<div style="margin-top:6px"><a href="#iso" onclick="IsoHarita.sec('${k.id}');return false" style="text-decoration:underline">Bu tesisi seç</a></div>`;
    return `<div style="min-width:${Math.min(180, en)}px;max-width:${en}px;font:12.5px/1.4 'IBM Plex Sans',system-ui"><b>${esc(k.ad)}</b><div style="color:#64748b">${esc(k.ilce)}${k.yaklasik ? ', yaklaşık konum' : ''}</div>${govde}${dugme}</div>`;
  }

  function isaretciler() {
    if (!harita) return;
    grup.clearLayers();
    const renk = kurum(), cerceve = koyu() ? '#0f1623' : '#fff', enBuyuk = oz.enBuyuk || 1;
    KONUM.forEach((k) => {
      const o = oz.tesis[k.id], r = o ? 9 + 13 * Math.sqrt(o.toplam / enBuyuk) : 10, sec = k.id === secili;
      const hale = koyu() ? '#090d16' : '#fff', yazi = koyu() ? '#e2e8f0' : '#1e293b';
      const halka = sec ? `box-shadow:0 0 0 3px ${SECILI};` : k.yaklasik ? `outline:1.5px dashed ${renk};outline-offset:2px;` : '';
      const ic = `<div style="position:relative;width:${r * 2}px;height:${r * 2}px"><div style="width:100%;height:100%;border-radius:50%;background:${renk};opacity:${o ? 0.9 : 0.35};border:2px solid ${cerceve};box-sizing:border-box;${halka}"></div>`
        + `<span style="position:absolute;left:${r * 2 + 6}px;top:50%;transform:translateY(-50%);white-space:nowrap;font:600 11.5px/1 'IBM Plex Sans',system-ui;color:${yazi};text-shadow:0 0 3px ${hale},0 0 3px ${hale},0 0 3px ${hale};pointer-events:none">${esc(k.kisa)}</span></div>`;
      const m = L.marker([k.lat, k.lon], { keyboard: true, title: k.ad, alt: k.ad, zIndexOffset: sec ? 500 : 0, icon: L.divIcon({ className: '', iconSize: [r * 2, r * 2], iconAnchor: [r, r], html: ic }) })
        .bindTooltip(icerik(k, false), { direction: 'top', offset: [0, -r], opacity: 1 })
        .bindPopup(icerik(k, true), { offset: [0, -r + 4], maxWidth: genislik() + 4, autoPanPaddingTopLeft: [52, 12], autoPanPaddingBottomRight: [12, 12] })
        .addTo(grup);
      m.on('popupopen', () => m.closeTooltip());
      // haritanın üst kenarına yakın işaretçide ipucu aşağı açılır (yukarıda kesilmesin)
      m.on('tooltipopen', (e) => {
        const alt = harita.latLngToContainerPoint(m.getLatLng()).y < 130, t = e.tooltip.options;
        if ((t.direction === 'bottom') === alt) return;
        t.direction = alt ? 'bottom' : 'top'; t.offset = [0, alt ? r : -r]; e.tooltip.update();
      });
    });
  }

  function liste() {
    const el = document.getElementById('isoHaritaListe'), not = document.getElementById('isoHaritaNot');
    if (!el) return;
    const aylar = Object.values(oz.tesis).map((x) => x.ay), ortak = aylar.length ? Math.max(...aylar) : 12;
    if (not) not.textContent = `${donemEtiketi(oz.yil, ortak)} enerji tüketimi (TEP), üzerine gelin ya da dokunun`;
    const satir = (k) => {
      const o = oz.tesis[k.id], sec = k.id === secili;
      const deger = o ? `<span class="font-semibold text-white tabular-nums whitespace-nowrap">${tepYaz(o.toplam)}</span>` : '<span class="text-slate-500">veri yok</span>';
      const alt = o ? `${k.ilce}, elektrik ${tr(o.elek, tepBasamak(o.elek))} • doğalgaz ${tr(o.gaz, tepBasamak(o.gaz))}${o.ay < ortak ? `, ${o.ay} ay` : ''}` : k.ilce;
      return `<button type="button" data-iso-harita="${k.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-800 text-left hover:text-white">
        <span><span class="${sec ? 'text-amber-300 font-semibold' : 'text-slate-200'}">${esc(k.ad)}</span><span class="block text-[11px] text-slate-500">${esc(alt)}</span></span>${deger}</button>`;
    };
    el.innerHTML = KONUM.map(satir).join('') + (oz.toplam
      ? `<div class="flex justify-between gap-3 pt-2.5 text-slate-400"><span>Üç tesis toplamı</span><span class="tabular-nums whitespace-nowrap">${tepYaz(oz.toplam)}</span></div>` : '');
    el.querySelectorAll('[data-iso-harita]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-iso-harita'), k = KONUM.find((x) => x.id === id);
      grup.eachLayer((m) => { if (m.options.title === k.ad) { harita.panTo(m.getLatLng()); m.openPopup(); } });
    }));
  }

  // iso.js PANEL.ozet her çizimde çağırır: kap = #isoHarita, veri = iso.js haritaVeri(), seciliId = sayfada seçili tesis
  function ciz(kap, veri, seciliId) {
    if (!kap || !window.L) return;
    if (!kap.querySelector('#isoHaritaKap')) iskelet(kap);
    oz = ozetle(veri); secili = seciliId;
    haritaKur();
    isaretciler(); liste();
    setTimeout(() => harita && harita.invalidateSize(), 60);
  }

  // açılır kutudaki "Bu tesisi seç": sayfanın tesis seçimini değiştirir (kartlar ve harita yeniden çizilir)
  function sec(id) {
    if (harita) harita.closePopup();
    if (window.Iso && Iso.tesis) Iso.tesis(id);
  }

  return Object.assign(hesap, { ciz, sec });
});
