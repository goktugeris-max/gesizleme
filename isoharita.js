/* ISO 50001 → Genel bakış sayfasında "ISO 50001 tesisleri" haritası: 3 tesis (AASSM, Buz Sporları, Buca SYK) İzmir haritasında; üzerine gelince
 * (telefonda dokununca) seçili yılın enerji tüketimi TEP olarak (elektrik + doğalgaz). Harita yalnız genel bakışta çizilir, tesis sayfalarında yok.
 * İşaretçi: tesisin simgesiyle iğne, yanında kısa ad ve TEP etiketi; iğnenin ucundaki soluk halka TEP ile büyür (alanı orantılı).
 * Eşrefpaşa Hastanesi ek hizmet binası (insaat: true) inşaat halindedir: kesikli gri iğne, "inşaat halinde" etiketi, tüketim verisi ve toplamda yeri yok.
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
  // insaat: true → ISO 50001 kapsamına girecek, henüz yapım aşamasında (tüketim verisi yok, toplamlara katılmaz)
  // simge: iğnedeki simge (SIMGE); etiket: 'sol' ise ad/TEP etiketi iğnenin soluna yazılır (yakın işaretçilerle çakışmasın)
  const KONUM = [
    { id: 'aassm', ad: 'Ahmed Adnan Saygun Sanat Merkezi', kisa: 'AASSM', ilce: 'Konak', lat: 38.39694, lon: 27.07833, yaklasik: false, simge: 'muzik',
      kaynak: 'Vikipedi (Ahmed Adnan Saygun Arts Center), Mithatpaşa Cad. No:1087, Güzelyalı' },
    { id: 'buz', ad: 'Buz Sporları Salonu', kisa: 'Buz Sporları', ilce: 'Bornova', lat: 38.46802, lon: 27.21260, yaklasik: false, simge: 'kar',
      kaynak: 'Vikipedi (Ice Sports Hall, İzmir), Aşık Veysel Rekreasyon Alanı, Erzene Mah.' },
    { id: 'buca', ad: 'Buca Sosyal Yaşam Kampüsü', kisa: 'Buca SYK', ilce: 'Buca', lat: 38.40205, lon: 27.15111, yaklasik: true, simge: 'ev',
      kaynak: 'Zübeyde Hanım Huzurevi adresi (izmir.bel.tr: Aydoğdu Mah. 1263 Sk. No:1D Evka-1) ve iki harita dizini; kampüsün tek noktası' },
    { id: 'esrefpasa_ek', ad: 'Eşrefpaşa Hastanesi ek hizmet binası', kisa: 'Eşrefpaşa ek bina', ilce: 'Konak', lat: 38.42389, lon: 27.16056, yaklasik: true, insaat: true, simge: 'hastane', etiket: 'sol',
      kaynak: 'Vikipedi (Eşrefpaşa Hospital), Gaziler Cad. No:315; ek bina hastane kampüsünde, eski C blok yerinde (yerel basın, 2025); hastanenin noktası' },
  ];
  // Lucide simgelerinden (ISC lisansı) yollar, 24×24
  const SIMGE = {
    muzik: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    kar: '<path d="M2 12h20M12 2v20M20 16l-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4"/>',
    ev: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    hastane: '<path d="M12 6v4M14 8h-4M14 14h-4M14 18h-4"/><path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18"/>',
  };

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

  const hesap = { KONUM, SIMGE, tepBasamak, donemEtiketi, ozetle };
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
        <div id="isoHaritaKap" class="lg:col-span-2 h-80 lg:h-[26rem] rounded-md overflow-hidden border border-slate-800" role="region" aria-label="ISO 50001 tesisleri haritası"></div>
        <div id="isoHaritaListe" class="text-xs"></div></div>
      <p class="text-[11px] text-slate-500 mt-2">Elektrik ve doğalgaz, ISO 50001 takip verisinden; TEP = elektrik kWh × 0,000086 + doğalgaz Sm³ × 0,000825 (etüt raporlarıyla aynı, motorin dahil değil). İğnenin ucundaki halka TEP ile büyür. Buca SYK kampüsün tek noktasıyla, Eşrefpaşa ek binası hastanenin noktasıyla yaklaşık gösterilir.</p>`;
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
    const govde = k.insaat
      ? `<div style="margin-top:4px;font-weight:600">İnşaat halinde</div><div style="color:#64748b">Tamamlanınca ISO 50001 kapsamına girecek. Henüz tüketim verisi yok.</div>`
      : o
        ? `<div style="margin-top:4px;font-size:15px;font-weight:600">${tepYaz(o.toplam)}</div>
        <div style="color:#64748b">${donemEtiketi(oz.yil, o.ay)}, elektrik + doğalgaz</div>
        <div style="margin-top:4px;border-top:1px solid #e2e8f0;padding-top:4px">${satir('Elektrik', '#f5b301', o.elek)}${satir('Doğalgaz', '#3f8fd2', o.gaz)}</div>`
        : `<div style="margin-top:4px;color:#64748b">${esc(oz.yil)} için veri yok.</div>`;
    const dugme = !tik || k.insaat ? '' : k.id === secili
      ? '<div style="margin-top:6px;color:#64748b">Bu tesisin sayfası açık.</div>'
      : `<div style="margin-top:6px"><a href="#iso" onclick="IsoHarita.sec('${k.id}');return false" style="text-decoration:underline">Tesis sayfasını aç</a></div>`;
    return `<div style="min-width:${Math.min(180, en)}px;max-width:${en}px;font:12.5px/1.4 'IBM Plex Sans',system-ui"><b>${esc(k.ad)}</b><div style="color:#64748b">${esc(k.ilce)}${k.yaklasik ? ', yaklaşık konum' : ''}</div>${govde}${dugme}</div>`;
  }

  // iğne: 34×44, ucu konumda. Tesis: kurum lacivertinde dolu iğne, beyaz dairede simge. İnşaat: kesikli gri çerçeveli boş iğne.
  const PW = 34, PH = 44;
  function igne(k, o, sec, enBuyuk) {
    const kyu = koyu(), zemin = kyu ? '#0f1623' : '#ffffff', yazi = kyu ? '#e2e8f0' : '#1e293b', soluk = kyu ? '#94a3b8' : '#64748b';
    const renk = k.insaat ? (kyu ? '#94a3b8' : '#64748b') : kurum();
    const govde = 'M17 1.5C8.4 1.5 1.5 8.3 1.5 16.8 1.5 28 17 42.5 17 42.5S32.5 28 32.5 16.8C32.5 8.3 25.6 1.5 17 1.5Z';
    const cerceve = sec ? `stroke="${SECILI}" stroke-width="3"` : k.insaat ? `stroke="${renk}" stroke-width="1.8" stroke-dasharray="4 2.5"` : `stroke="${zemin}" stroke-width="2"`;
    // halka: alanı TEP ile orantılı (en büyük tesis 26 px yarıçap)
    const R = o && !k.insaat ? 26 * Math.sqrt(o.toplam / (enBuyuk || 1)) : 0;
    const halka = R >= 6 ? `<div style="position:absolute;left:${PW / 2 - R}px;top:${PH - 1 - R}px;width:${R * 2}px;height:${R * 2}px;border-radius:50%;background:${renk};opacity:.13;border:1px solid ${renk}"></div>` : '';
    const svg = `<svg width="${PW}" height="${PH}" viewBox="0 0 ${PW} ${PH}" style="position:absolute;left:0;top:0;overflow:visible" aria-hidden="true">
      <ellipse cx="17" cy="43" rx="5" ry="1.6" fill="#0f172a" opacity="${kyu ? 0.5 : 0.18}"/>
      <path d="${govde}" fill="${k.insaat ? zemin : renk}" ${cerceve}/>
      ${k.insaat ? '' : `<circle cx="17" cy="16.6" r="10.6" fill="${zemin}"/>`}
      <svg x="9" y="8.6" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${renk}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${SIMGE[k.simge] || ''}</svg></svg>`;
    const alt = k.insaat ? `<span style="color:${kyu ? '#fbbf24' : '#b45309'}">inşaat halinde</span>` : o ? tepYaz(o.toplam) : 'veri yok';
    const yer = k.etiket === 'sol' ? `right:${PW + 3}px;text-align:right` : `left:${PW + 3}px`;
    const etiket = `<div class="iso-igne-etiket" style="position:absolute;${yer};top:3px;white-space:nowrap;pointer-events:none;background:${zemin};border:1px solid ${kyu ? '#1f2a3a' : '#d6dbe4'};border-radius:6px;padding:3px 7px;font-family:'IBM Plex Sans',system-ui">
      <div style="font-weight:600;font-size:12px;line-height:1.2;color:${sec ? (kyu ? '#fbbf24' : '#92400e') : yazi}">${esc(k.kisa)}</div>
      <div style="font-size:11.5px;line-height:1.25;color:${soluk};font-variant-numeric:tabular-nums">${alt}</div></div>`;
    return `<div style="position:relative;width:${PW}px;height:${PH}px">${halka}${svg}${etiket}</div>`;
  }

  function isaretciler() {
    if (!harita) return;
    grup.clearLayers();
    KONUM.forEach((k) => {
      const o = oz.tesis[k.id], sec = k.id === secili;
      const m = L.marker([k.lat, k.lon], { keyboard: true, title: k.ad, alt: k.ad, riseOnHover: true, zIndexOffset: sec ? 500 : k.insaat ? -100 : 0,
        icon: L.divIcon({ className: 'iso-igne', iconSize: [PW, PH], iconAnchor: [PW / 2, PH - 1], html: igne(k, o, sec, oz.enBuyuk) }) })
        .bindTooltip(icerik(k, false), { direction: 'top', offset: [0, -PH + 2], opacity: 1 })
        .bindPopup(icerik(k, true), { offset: [0, -PH + 6], maxWidth: genislik() + 4, autoPanPaddingTopLeft: [52, 12], autoPanPaddingBottomRight: [12, 12] })
        .addTo(grup);
      m.on('popupopen', () => m.closeTooltip());
      // haritanın üst kenarına yakın işaretçide ipucu aşağı açılır (yukarıda kesilmesin)
      m.on('tooltipopen', (e) => {
        const alt = harita.latLngToContainerPoint(m.getLatLng()).y < 150, t = e.tooltip.options;
        if ((t.direction === 'bottom') === alt) return;
        t.direction = alt ? 'bottom' : 'top'; t.offset = [0, alt ? 4 : -PH + 2]; e.tooltip.update();
      });
    });
  }

  function liste() {
    const el = document.getElementById('isoHaritaListe'), not = document.getElementById('isoHaritaNot');
    if (!el) return;
    const aylar = Object.values(oz.tesis).map((x) => x.ay), ortak = aylar.length ? Math.max(...aylar) : 12;
    if (not) not.textContent = `${donemEtiketi(oz.yil, ortak)} enerji tüketimi (TEP), üzerine gelin ya da dokunun`;
    const simge = (k) => `<svg class="shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${k.insaat ? '#94a3b8' : kurum()}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SIMGE[k.simge] || ''}</svg>`;
    const satir = (k) => {
      const o = oz.tesis[k.id], sec = k.id === secili;
      const deger = o ? `<span class="font-semibold text-white tabular-nums whitespace-nowrap">${tepYaz(o.toplam)}</span>` : '<span class="text-slate-500">veri yok</span>';
      const alt = o ? `${k.ilce}, elektrik ${tr(o.elek, tepBasamak(o.elek))} • doğalgaz ${tr(o.gaz, tepBasamak(o.gaz))}${o.ay < ortak ? `, ${o.ay} ay` : ''}` : k.ilce;
      return `<button type="button" data-iso-harita="${k.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-800 text-left hover:text-white">
        <span class="flex items-start gap-2 min-w-0"><span class="mt-0.5">${simge(k)}</span><span class="min-w-0"><span class="${sec ? 'text-amber-300 font-semibold' : 'text-slate-200'}">${esc(k.ad)}</span><span class="block text-[11px] text-slate-500">${esc(alt)}</span></span></span>${deger}</button>`;
    };
    const insaat = KONUM.filter((k) => k.insaat);
    el.innerHTML = KONUM.filter((k) => !k.insaat).map(satir).join('') + (oz.toplam
      ? `<div class="flex justify-between gap-3 pt-2.5 text-slate-400"><span>Üç tesis toplamı</span><span class="tabular-nums whitespace-nowrap">${tepYaz(oz.toplam)}</span></div>` : '')
      + (insaat.length ? `<div class="mt-4 text-[11px] text-slate-500">Kapsama girecek</div>` + insaat.map((k) => `<button type="button" data-iso-harita="${k.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-800 text-left hover:text-white">
        <span class="flex items-start gap-2 min-w-0"><span class="mt-0.5">${simge(k)}</span><span class="min-w-0"><span class="text-slate-300">${esc(k.ad)}</span><span class="block text-[11px] text-slate-500">${esc(k.ilce)}, tüketim verisi henüz yok</span></span></span>
        <span class="shrink-0 whitespace-nowrap rounded-md border border-dashed border-slate-500 px-2 py-0.5 text-[11px] text-slate-400">inşaat halinde</span></button>`).join('') : '');
    el.querySelectorAll('[data-iso-harita]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-iso-harita'), k = KONUM.find((x) => x.id === id);
      grup.eachLayer((m) => { if (m.options.title === k.ad) { harita.panTo(m.getLatLng()); m.openPopup(); } });
    }));
  }

  // dar haritada (telefon) iğne etiketleri yakın tesislerde üst üste biniyor: etiketler gizlenir, değerler alttaki listede ve ipucunda kalır
  function darKontrol() {
    const k = document.getElementById('isoHaritaKap'); if (!k) return;
    if (!document.getElementById('isoIgneStil')) {
      const st = document.createElement('style'); st.id = 'isoIgneStil';
      st.textContent = '#isoHaritaKap.iso-dar .iso-igne-etiket{display:none}'; document.head.appendChild(st);
      window.addEventListener('resize', darKontrol);
    }
    k.classList.toggle('iso-dar', k.clientWidth > 0 && k.clientWidth < 560);
  }

  // iso.js genel bakış her çizimde çağırır: kap = #isoHarita, veri = iso.js haritaVeri(), seciliId = vurgulanacak tesis (genel bakışta yok)
  function ciz(kap, veri, seciliId) {
    if (!kap || !window.L) return;
    if (!kap.querySelector('#isoHaritaKap')) iskelet(kap);
    oz = ozetle(veri); secili = seciliId;
    haritaKur();
    isaretciler(); liste();
    darKontrol();
    setTimeout(() => { if (harita) harita.invalidateSize(); darKontrol(); }, 60);
  }

  // açılır kutudaki "Tesis sayfasını aç": ISO sekmesinde o tesisin sayfasına geçer
  function sec(id) {
    if (harita) harita.closePopup();
    if (window.Iso && Iso.tesis) Iso.tesis(id);
  }

  return Object.assign(hesap, { ciz, sec });
});
