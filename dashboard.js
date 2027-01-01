/* Genel Bakış / Santraller / Arıza Takip sekmeleri.
 *
 * Veri: data/performans.json (Excel'den collector/excel_to_json.py ile üretilir)
 *       data/durum.json     (saatlik canlı veri; index.html içindeki loadLive() window.CANLI'ya yazar)
 * index.html içindeki norm() ve esc() yardımcılarını kullanır.
 */
(function () {
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  if (window.Chart) Chart.defaults.locale = 'tr-TR';   // tüm grafiklerde eksen ve ipucu sayıları 35.000 biçiminde (35,000 değil)
  const AY_UZUN = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const SEKMELER = ['ozet', 'genel', 'santraller', 'harita', 'analiz', 'elektrik', 'dogalgaz', 'kaynak', 'iso', 'inceleme', 'karbon', 'sunum', 'veri', 'canli', 'ariza'];

  const GES_ALT = ['genel', 'santraller', 'harita', 'analiz', 'canli', 'ariza'];

  let PERF = null;
  let M = [];            // santral başına hesaplanan göstergeler
  const grafik = {};     // Chart.js örnekleri
  let sirala = { anahtar: 'verim', yon: 1 };

  // ---------- yardımcılar ----------
  const topla = (a) => (a || []).reduce((t, v) => t + (v || 0), 0);
  const tr0 = (n) => n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('tr-TR');
  const tr1 = (n) => n == null || isNaN(n) ? '—' : n.toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const yuzde = (v) => v == null || isNaN(v) ? '—' : '%' + Math.round(v * 100);
  const fark = (v) => v == null || isNaN(v) ? '—' : (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
  const mwh = (kwh) => (kwh / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' MWh';

  function verimSinifi(v) {
    if (v == null) return { yazi: 'text-slate-500', dolgu: '#475569' };
    if (v >= 0.95) return { yazi: 'text-emerald-400', dolgu: '#10b981' };
    if (v >= 0.85) return { yazi: 'text-amber-300', dolgu: '#fcd34d' };
    if (v >= 0.70) return { yazi: 'text-orange-400', dolgu: '#d9822b' };
    return { yazi: 'text-red-400', dolgu: '#ef4444' };
  }

  // ---------- hesaplama ----------
  function hesapla() {
    const { yil, ay } = PERF.son_donem;
    M = PERF.santraller.map((s) => {
      const a = s.aylik[String(yil)] || [];
      const onceki = s.aylik[String(yil - 1)] || [];
      const uretim = topla(a.slice(0, ay));
      const beklenen = topla((s.beklenen_aylik || []).slice(0, ay));
      const sonUretim = a[ay - 1], sonBeklenen = (s.beklenen_aylik || [])[ay - 1];
      // Geçen yılla karşılaştırma yalnızca geçen yıl aynı dönemin tüm ayları doluysa anlamlı
      const oncekiTam = onceki.slice(0, ay).filter((v) => v > 0).length === ay;
      return {
        s, id: s.id, ad: s.ad, kw: s.kw,
        uretim, beklenen,
        verim: beklenen > 0 && uretim > 0 ? uretim / beklenen : null,
        degisim: oncekiTam && uretim > 0 ? uretim / topla(onceki.slice(0, ay)) - 1 : null,
        sonUretim, sonBeklenen,
        sonVerim: sonBeklenen > 0 && sonUretim != null ? sonUretim / sonBeklenen : null,
        ozgul: s.kw ? uretim / s.kw : null,
      };
    });
  }

  function canliBul(s) {
    const c = window.CANLI;
    if (!c || !s.canli) return null;
    return (c.santraller || []).find((x) => x.kaynak === s.canli.portal && norm(x.ad) === norm(s.canli.ad)) || null;
  }

  // ---------- Genel Bakış ----------
  function kartlar() {
    const { yil, ay } = PERF.son_donem;
    const kw = topla(M.map((m) => m.kw));
    const uretim = topla(M.map((m) => m.uretim));
    const beklenen = topla(M.map((m) => m.beklenen));
    const verim = beklenen ? uretim / beklenen : null;
    const sonU = topla(M.map((m) => m.sonUretim)), sonB = topla(M.map((m) => m.sonBeklenen));
    const oncekiAy = (m) => (m.s.aylik[String(yil - 1)] || [])[ay - 1] || 0;   // geçen yıl verisi olmayan (yeni) santraller büyümeyi şişirmesin
    const ortak = M.filter((m) => oncekiAy(m) > 0), onceki = topla(ortak.map(oncekiAy));

    const canli = M.map((m) => canliBul(m.s)).filter(Boolean);
    const anlik = topla(canli.map((c) => c.anlik_kw)), bugun = topla(canli.map((c) => c.bugun_kwh));
    const sorunlu = canli.filter((c) => c.durum === 'Arızalı' || c.durum === 'Haberleşme Yok').length;
    const calisan = canli.filter((c) => c.durum === 'Çalışıyor').length;

    const birim = (b) => `<span class="text-base font-semibold text-slate-400 ml-1">${b}</span>`;
    const cubuk = (oran, dolgu, sol, sag) => `<div><div class="h-2 rounded-full bg-slate-800 overflow-hidden"><div class="h-full rounded-full" style="width:${Math.max(0, Math.min(100, (oran || 0) * 100))}%;background:${dolgu}"></div></div>
      <div class="flex justify-between text-[11px] mt-1 gap-2"><span>${sol}</span><span class="font-mono text-right">${sag || ''}</span></div></div>`;
    const kart = (ikon, baslik, deger, govde, renk, vurgu, sinif) => `
      <div class="glass-card p-4 sm:p-5 flex flex-col ${sinif || ''}">
        <div class="text-sm text-slate-400 font-medium truncate">${baslik}</div>
        <div class="text-3xl font-extrabold mt-3 leading-none ${renk || 'text-white'}">${deger}</div>
        <div class="mt-4 text-xs text-slate-400 space-y-2 flex-1">${govde}</div>
      </div>`;
    const sonOran = sonB ? sonU / sonB : null, sonBuyume = onceki ? topla(ortak.map((m) => m.sonUretim)) / onceki - 1 : null;
    const bekle = canli.filter((c) => c.durum === 'Beklemede').length;
    const parca = (n, renk) => (n ? `<div style="width:${(n / (canli.length || 1)) * 100}%;background:${renk}"></div>` : '');
    const rozet = (v) => (v == null || isNaN(v) ? '' : `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${v >= 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}">${v >= 0 ? '▲' : '▼'} ${fark(v).replace('+', '')}</span>`);
    document.getElementById('genelKartlar').innerHTML =
      kart('zap', 'Kurulu güç', tr0(kw) + birim('kW'), `<div>${PERF.santraller.length} santral devrede</div><div class="text-slate-500">Ayrıca ${PERF.planlanan.length} santral hazırlıkta (ihale ya da proje)</div>`, 'text-white', '#f5b301') +
      kart('sun', `${yil} üretimi, Oca–${AY[ay - 1]}`, mwh(uretim).replace(' MWh', '') + birim('MWh'), cubuk(beklenen ? uretim / beklenen : null, verimSinifi(verim).dolgu, `Beklenene oran ${yuzde(verim)}`, `${(uretim / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} / ${mwh(beklenen)}`), 'text-white', TV()) +
      kart('gauge', 'Beklenene göre verim', yuzde(verim), cubuk(verim, verimSinifi(verim).dolgu, `${yil} Ocak–${AY_UZUN[ay - 1]}`, 'hedef %100') + '<div class="text-[11px] text-slate-500">≥%95 iyi · %85–95 dikkat · %70–85 düşük · altı kötü</div>', verimSinifi(verim).yazi, verimSinifi(verim).dolgu) +
      kart('calendar-days', `${AY_UZUN[ay - 1]} ayı`, mwh(sonU).replace(' MWh', '') + birim('MWh'), `<div>Beklenene göre verim <b class="${verimSinifi(sonOran).yazi}">${yuzde(sonOran)}</b></div><div class="flex items-center justify-between gap-2 text-slate-500"><span>Üretim, geçen yılın aynı ayına göre</span>${rozet(sonBuyume)}</div>`, 'text-white', '#3f8fd2') +
      kart('radio', 'Canlı, şu an', tr1(anlik) + birim('kW'),
        canli.length ? `<div><div class="flex h-2 rounded-full overflow-hidden bg-slate-800">${parca(calisan, '#10b981')}${parca(bekle, '#38bdf8')}${parca(sorunlu, '#ef4444')}</div>
          <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] mt-1"><span><span class="inline-block w-2 h-2 rounded-full mr-1" style="background:#10b981"></span>${calisan} çalışıyor</span>${bekle ? `<span><span class="inline-block w-2 h-2 rounded-full mr-1" style="background:#38bdf8"></span>${bekle} beklemede</span>` : ''}${sorunlu ? `<span class="text-red-400"><span class="inline-block w-2 h-2 rounded-full mr-1" style="background:#ef4444"></span>${sorunlu} sorunlu</span>` : ''}</div></div>
          <div class="text-slate-500">Bugün ${tr0(bugun)} kWh · ${canli.length}/${M.length} santral canlı</div>` : '<div>Canlı veri henüz yok</div>', 'text-white', '#10b981', 'sm:col-span-2 xl:col-span-1');
    if (window.lucide) lucide.createIcons();
  }

  // ---------- Özet: modüllerden gelen kart + uyarı kayıtları ----------
  const ozetModul = {};
  let dikkatAcik = false;
  function ozetKaydet(ad, d) { ozetModul[ad] = d; ozetModulCiz(); faydaCiz(); }
  // Özet'teki modül kutusu: tek büyük rakam + birim + bir açıklama satırı (her modülde aynı yapı, kutular eşit boyda kalsın diye)
  const kutuHtml = (k) => `<div class="text-3xl font-semibold text-white tabular-nums leading-none">${k.deger}<span class="text-base font-semibold text-slate-400 ml-1.5">${k.birim || ''}</span></div>
    <p class="text-xs text-slate-400 mt-2.5 leading-relaxed">${k.alt || ''}</p>`;
  function ozetModulCiz() {
    ['elektrik', 'dogalgaz', 'kaynak', 'iso', 'inceleme'].forEach((ad) => { const el = document.getElementById('ozet-' + ad), m = ozetModul[ad]; if (!el || !m) return; if (m.kutu) el.innerHTML = kutuHtml(m.kutu); else if (m.kart) el.innerHTML = m.kart; });
    // sayfa genişliğinde modül bölümü (şimdilik iştirak incelemeleri): #ozetBolum-<ad>
    Object.entries(ozetModul).forEach(([ad, m]) => { const el = document.getElementById('ozetBolum-' + ad); if (el && m.bolum) el.innerHTML = m.bolum; });
    if (window.AnaSayfa) AnaSayfa.ciz();
    if (window.lucide) lucide.createIcons();
    const kutu = document.getElementById('ozetDikkat'); if (!kutu) return;
    const hepsi = Object.values(ozetModul).flatMap((m) => m.uyarilar || []).sort((a, b) => b.puan - a.puan);
    const goster = dikkatAcik ? hepsi.slice(0, 12) : hepsi.slice(0, 4);
    kutu.innerHTML = (hepsi.length ? goster.map((o) => `
      <a href="${o.href}" class="flex flex-col sm:flex-row sm:items-start gap-0.5 sm:gap-3 px-2 py-2 rounded-lg hover:bg-slate-800/70 transition">
        <span class="flex items-baseline gap-2 sm:contents">
          <span class="text-[10px] font-semibold uppercase tracking-wider text-slate-500 sm:w-16 sm:shrink-0 sm:mt-0.5">${esc(o.modul)}</span>
          <span class="text-[11px] font-semibold ${o.renk} sm:whitespace-nowrap sm:mt-0.5 sm:w-36 sm:shrink-0">${esc(o.etiket)}</span></span>
        <span class="text-xs sm:text-[13px] text-slate-300 min-w-0 break-words">${esc(o.metin)}</span></a>`).join('') : '<p class="px-2 py-4 text-center text-slate-500 text-sm">Şu an dikkat gerektiren bir durum yok.</p>')
      + (hepsi.length > 4 ? `<button onclick="Dash.dikkatGenislet()" class="mt-2 w-full text-center text-xs font-semibold text-slate-400 hover:text-slate-200 py-2 rounded-lg border border-dashed border-slate-700">${dikkatAcik ? 'Daha az göster' : 'Tümünü göster (' + Math.min(12, hepsi.length) + ')'}</button>` : '');
  }


  // ---------- Özet: fayda defteri (kazanç kalemleri, çift sayım yok) ----------
  let faydaEtut = false;
  function faydaCiz() {
    const el = document.getElementById('ozetFayda'); if (!el || !PERF) return;
    const { yil, ay } = PERF.son_donem, ef = window.Karbon ? Karbon.efElek() : 0.479, EF_GAZ = 1.994;
    const ges = topla(M.map((m) => m.uretim)), gd = window.Ptf && Ptf.gesDeger ? Ptf.gesDeger() : null;
    const iso = ozetModul.iso && ozetModul.iso.fayda;
    const isoCo2 = iso ? (iso.elek * ef + iso.gaz * EF_GAZ) / 1000 : null;
    const isoTep = iso ? iso.elek * 0.000086 + iso.gaz * 0.000825 : null;
    const isaret = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + tr0(Math.abs(v));
    if (window.Etut && Etut.yukle && !faydaEtut) { faydaEtut = true; Promise.resolve(Etut.yukle()).then(faydaCiz).catch(() => {}); }
    let etut = null;
    if (window.Etut && Etut.tesisOzet) { const l = ['aassm', 'buz', 'buca'].map((t) => Etut.tesisOzet(t)).filter(Boolean); if (l.length) etut = topla(l.map((x) => x.tlYil)); }
    const sat = (ad, miktar, co2, tl, yontem) => `<tr class="align-top"><td class="px-4 py-2.5 text-slate-100 font-medium">${ad}</td><td class="px-3 py-2.5 text-right whitespace-nowrap">${miktar}</td><td class="px-3 py-2.5 text-right whitespace-nowrap">${co2}</td><td class="px-3 py-2.5 text-right whitespace-nowrap">${tl}</td><td class="px-4 py-2.5 text-slate-400 min-w-[220px]">${yontem}</td></tr>`;
    el.innerHTML = `<h3 class="text-sm font-semibold text-white">Fayda defteri</h3>
      <p class="text-xs text-slate-400 mt-1">Kazanç kalemleri ayrı ayrı ve yöntemiyle gösterilir. Satırlar toplanmaz: birbirini kapsayabilirler.</p>
      <div class="overflow-x-auto mt-3 -mx-1"><table class="w-full text-xs" style="min-width:680px"><thead class="text-slate-400"><tr class="border-b border-slate-800"><th class="px-4 py-2 text-left font-medium">Kalem</th><th class="px-3 text-right font-medium">Miktar</th><th class="px-3 text-right font-medium">Kaçınılan CO₂ (t)</th><th class="px-3 text-right font-medium">Parasal değer</th><th class="px-4 text-left font-medium">Yöntem ve sınır</th></tr></thead>
      <tbody class="divide-y divide-slate-800/70">
      ${sat(`GES öz üretimi, ${yil} Ocak–${AY_UZUN[ay - 1]}`, mwh(ges), tr0((ges * ef) / 1000), gd ? `${tr1(gd.tl / 1e6)} milyon TL` : '—', `Ölçülen üretim × şebeke faktörü ${tr0(ef * 1000)} g/kWh. Parasal değer, üretim × aylık ortalama PTF olan piyasa göstergesidir${gd && gd.eksik ? `; ${gd.eksik} ay PTF verisi eksik` : ''}. Fatura tutarı değildir.`)}
      ${iso ? sat(`ISO tesisleri, referansa göre fark (${iso.yil})`, `<div>Elektrik ${isaret(iso.elek / 1000)} MWh</div><div>Doğalgaz ${isaret(iso.gaz)} Sm³</div><div class="text-slate-500">${isoTep < 0 ? '−' : '+'}${tr1(Math.abs(isoTep))} TEP</div>`, isaret(isoCo2), '—', `Referans − gerçekleşen, yalnız verisi olan aylar, ${iso.seri} seri. Artı = referansın altında. Referans hava ve etkinlikten arındırılmıştır; GES katkısı bu farkın içinde olabilir, o yüzden GES satırıyla toplanmaz.`) : sat('ISO tesisleri, referansa göre fark', '—', '—', '—', 'Yönetici girişinden sonra görünür.')}
      ${etut != null ? sat('Etüt raporu önlemleri (potansiyel)', '—', '—', `${tr0(etut)} TL/yıl`, 'Uygulanmamış önlemlerin yıllık potansiyeli, 2022 fiyatı. Gerçekleşmiş fayda sayılmaz.') : ''}
      </tbody></table></div>`;
  }

  // ---------- Özet (modül kartları) ----------
  function ozetCiz() {
    const { yil, ay } = PERF.son_donem;
    const kw = topla(M.map((m) => m.kw));
    const uretim = topla(M.map((m) => m.uretim)), beklenen = topla(M.map((m) => m.beklenen));
    const verim = beklenen ? uretim / beklenen : null;
    const canli = M.map((m) => canliBul(m.s)).filter(Boolean);
    const anlik = topla(canli.map((c) => c.anlik_kw));
    const sorunlu = canli.filter((c) => c.durum === 'Arızalı' || c.durum === 'Haberleşme Yok');
    const ef = window.Karbon ? Karbon.efElek() : 0.479, kac = (topla(M.map((m) => m.uretim)) * ef) / 1000;
    const gesEl = document.getElementById('ozetGes');
    if (gesEl) gesEl.innerHTML = kutuHtml({ deger: (uretim / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 0 }), birim: 'MWh',
      alt: `Oca–${AY_UZUN[ay - 1].slice(0, 3)} ${yil} üretim, ${tr0(kw)} kW kurulu güç. Verim <b class="${verimSinifi(verim).yazi}">${yuzde(verim)}</b>; kaçınılan CO₂ ${tr0(kac)} t${canli.length ? `; anlık ${tr1(anlik)} kW` : ''}` });
    const karbonEl = document.getElementById('ozetKarbon');   // eski düzen; Özet'te artık yok
    if (karbonEl) karbonEl.innerHTML = `<div class="text-lg font-bold text-lime-300">${tr0(kac)} <span class="text-xs text-slate-400">t</span></div>`;
    // Özet'in giriş cümlesini anasayfa.js yazar (tüm paneli tanıtır); burada yalnız canlı GES sorunu uyarısı var
    if (window.AnaSayfa) AnaSayfa.ciz();
    const u = document.getElementById('ozetUyari');
    u.classList.toggle('hidden', !sorunlu.length);
    u.innerHTML = sorunlu.length ? `<a href="#canli" class="inline-flex items-center gap-2 text-xs font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2"><i data-lucide="alert-triangle" class="w-4 h-4"></i> ${sorunlu.length} santralde sorun var: ${esc(sorunlu.slice(0, 3).map((c) => c.ad).join(', '))}${sorunlu.length > 3 ? '…' : ''}</a>` : '';
    if (window.lucide) lucide.createIcons();
  }

  function grafikOlustur(id, yapi) {
    if (grafik[id]) grafik[id].destroy();
    const el = document.getElementById(id);
    if (!el || !window.Chart) return;
    grafik[id] = new Chart(el, yapi);
  }

  function genelGrafikler() {
    const { yil, ay } = PERF.son_donem;
    Chart.defaults.color = koyuMu() ? '#94a3b8' : '#5b6b7e';
    Chart.defaults.borderColor = koyuMu() ? 'rgba(148,163,184,.12)' : 'rgba(91,107,126,.16)';
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;

    // 1) Aylık toplam üretim: son 3 yıl + beklenen
    const yillar = [yil - 2, yil - 1, yil];
    const renk = { [yil - 2]: '#64748b', [yil - 1]: '#3f8fd2', [yil]: TV() };
    const aylikToplam = (y) => Array.from({ length: 12 }, (_, i) => {
      const dolu = PERF.santraller.filter((s) => (s.aylik[String(y)] || [])[i] != null);
      return dolu.length ? topla(dolu.map((s) => s.aylik[String(y)][i])) : null;
    });
    const sets = yillar.map((y) => ({ label: String(y), data: aylikToplam(y), borderColor: renk[y], backgroundColor: renk[y], borderWidth: y === yil ? 3 : 2, tension: 0.3, pointRadius: y === yil ? 3 : 0, spanGaps: false }));
    sets.push({ label: `Beklenen (${yil})`, data: Array.from({ length: 12 }, (_, i) => topla(PERF.santraller.map((s) => (s.beklenen_aylik || [])[i]))), borderColor: '#10b981', borderDash: [6, 4], borderWidth: 2, pointRadius: 0, tension: 0.3 });
    grafikOlustur('chAylik', {
      type: 'line', data: { labels: AY, datasets: sets },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${tr0(c.parsed.y)} kWh` } } },
        scales: { y: { ticks: { callback: (v) => (v / 1000).toLocaleString('tr-TR') + ' MWh' } } } },
    });

    // 2) Yıllık toplam (resmi yıllık özet)
    const yilToplam = {};
    PERF.santraller.forEach((s) => Object.entries(s.yillik || {}).forEach(([y, v]) => { yilToplam[y] = (yilToplam[y] || 0) + v; }));
    const ys = Object.keys(yilToplam).sort();
    grafikOlustur('chYillik', {
      type: 'bar', data: { labels: ys.map((y) => (Number(y) === yil ? `${y} (Oca–${AY[ay - 1]})` : y)), datasets: [{ label: 'Üretim (kWh)', data: ys.map((y) => yilToplam[y]), backgroundColor: ys.map((y) => (Number(y) === yil ? TV() : '#3f8fd2')), borderRadius: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${tr0(c.parsed.y)} kWh` } } },
        scales: { y: { ticks: { callback: (v) => (v / 1e6).toLocaleString('tr-TR') + ' GWh' } } } },
    });

    // 3) Verim sıralaması
    const sira = M.filter((m) => m.verim != null).sort((a, b) => a.verim - b.verim);
    document.getElementById('chVerimKap').style.height = Math.max(280, sira.length * 26 + 40) + 'px';
    grafikOlustur('chVerim', {
      type: 'bar', data: { labels: sira.map((m) => { const k = window.innerWidth < 640 ? 16 : 26; return m.ad.length > k ? m.ad.slice(0, k - 1) + '…' : m.ad; }), datasets: [{ data: sira.map((m) => Math.round(m.verim * 100)), backgroundColor: sira.map((m) => verimSinifi(m.verim).dolgu), borderRadius: 3 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `Verim: %${c.parsed.x}` } } },
        scales: { x: { min: 0, suggestedMax: 130, ticks: { callback: (v) => '%' + v } } } },
    });
  }

  // Santrallerin son ay veriminin ortancası. Kış aylarında "beklenen" model tüm santrallerde gerçekleşenin üstünde kaldığı için
  // son ay uyarısı tek tek santrali bu ortancayla kıyaslar: bütün santraller birlikte düşükse bu hava ya da model farkıdır, arıza değil.
  function sonAyOrtanca() {
    const l = M.map((m) => m.sonVerim).filter((v) => v != null && v > 0).sort((a, b) => a - b);
    if (l.length < 5) return null;
    const k = Math.floor(l.length / 2);
    return l.length % 2 ? l[k] : (l[k - 1] + l[k]) / 2;
  }

  // Arıza takip dönemi: Excel'deki "EYLÜL (2026)" biçimini "Eylül 2026" yapar; aylık veriden eskiyse işaretler
  function arizaDonem() {
    const d = (PERF && PERF.ariza && PERF.ariza.donem) || '';
    const e = d.match(/^\s*(\S+)\s*\(?(\d{4})\)?/);
    if (!e) return { metin: d, eski: false };
    const ay = AY_UZUN.findIndex((a) => a.toLocaleUpperCase('tr') === e[1].toLocaleUpperCase('tr')) + 1, yil = +e[2];
    if (!ay) return { metin: d, eski: false };
    const { yil: sy, ay: sa } = PERF.son_donem;
    return { metin: `${AY_UZUN[ay - 1]} ${yil}`, eski: yil * 12 + ay < sy * 12 + sa };
  }

  function dikkat() {
    const oge = [], ort = sonAyOrtanca();
    M.forEach((m) => {
      if (m.verim != null && m.verim < 0.85) oge.push({ puan: 100 - m.verim * 100, m, metin: `${yuzde(m.verim)} verim (${tr0(m.uretim)} / ${tr0(m.beklenen)} kWh)`, etiket: 'Düşük verim', renk: verimSinifi(m.verim).yazi });
      const goreli = ort ? m.sonVerim / ort : m.sonVerim;   // ortanca yoksa eski kural (verim < %75)
      if (m.sonVerim != null && goreli < 0.75 && !(m.verim != null && m.verim < 0.85)) oge.push({ puan: 60 - goreli * 60, m, metin: `${AY_UZUN[PERF.son_donem.ay - 1]} verimi ${yuzde(m.sonVerim)}${ort ? `; santrallerin ortancası ${yuzde(ort)}` : ''}`, etiket: 'Son ay düşük', renk: 'text-orange-400' });
      // pvlib günlük kontrolü (analiz.js): son 3 günde modelin beklediğinin eşik altında kalan gün
      const g = window.Analiz && Analiz.gunlukUyari ? Analiz.gunlukUyari(m.id) : null;
      if (g) oge.push({ puan: 90 - g.oran * 50, m, metin: `${g.gunMetin}: üretim ${tr0(g.g)} kWh, model beklentisi ${tr0(g.b)} kWh (oran ${yuzde(g.oran)}); arıza ya da kirlenme olabilir`, etiket: 'Beklenenin altında (pvlib)', renk: 'text-orange-400' });
      const c = canliBul(m.s);
      if (c && (c.durum === 'Arızalı' || c.durum === 'Haberleşme Yok')) oge.push({ puan: 200, m, metin: (c.invertorler || []).filter((i) => i.durum === 'Arızalı' || i.durum === 'Haberleşme Yok').map((i) => `${i.ad}: ${i.durum}`).join(' • ') || c.durum, etiket: 'Canlı: ' + c.durum, renk: 'text-red-400' });
    });
    const ad = arizaDonem();
    (PERF.ariza ? PERF.ariza.satirlar : []).forEach((r) => {
      const m = M.find((x) => x.id === r.id);
      if (m && (r.hataya_dusme >= 3 || r.izleme_disi > 0 || r.uretimsiz_gun >= 3)) {
        // Arıza kaydı aylık veriden eskiyse listede alta iner ve "eski kayıt" diye yazılır
        oge.push({ puan: (ad.eski ? 10 : 40) + r.hataya_dusme * 5 + r.izleme_disi * 5, m, etiket: ad.eski ? 'Arıza takip, eski kayıt' : 'Arıza takip', renk: ad.eski ? 'text-slate-400' : 'text-amber-300', metin: `${ad.metin}: hataya düşme ${r.hataya_dusme}, izleme dışı ${r.izleme_disi}, üretimsiz gün ${r.uretimsiz_gun}` });
      }
    });
    oge.sort((a, b) => b.puan - a.puan);
    ozetKaydet('ges', { uyarilar: oge.slice(0, 6).map((o) => ({ modul: 'GES', etiket: o.etiket, metin: `${o.m.ad} — ${o.metin}`, renk: o.renk, href: '#genel', puan: o.puan })) });
    const kutu = document.getElementById('dikkatListe');
    kutu.innerHTML = oge.length ? oge.slice(0, 10).map((o) => `
      <button onclick="Dash.detay('${o.m.id}')" class="w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-lg hover:bg-slate-800/70 transition">
        <span class="text-[11px] font-semibold ${o.renk} whitespace-nowrap mt-0.5">${esc(o.etiket)}</span>
        <span class="min-w-0"><span class="text-sm text-slate-100">${esc(o.m.ad)}</span><span class="block text-[11px] text-slate-500">${esc(o.metin)}</span></span>
      </button>`).join('') : '<p class="text-sm text-slate-500 px-3 py-6 text-center">Dikkat gerektiren bir santral yok.</p>';
  }

  // ---------- Santraller sekmesi ----------
  function durumRozeti(s) {
    const c = canliBul(s);
    if (!c) return '<span class="text-[11px] text-slate-600">—</span>';
    const renk = { 'Çalışıyor': 'text-emerald-400', 'Beklemede': 'text-sky-400', 'Haberleşme Yok': 'text-amber-400', 'Arızalı': 'text-red-400' }[c.durum] || 'text-slate-400';
    return `<span class="text-[11px] ${renk}">● ${esc(c.durum)}</span>`;
  }

  function tabloCiz() {
    const { yil, ay } = PERF.son_donem;
    const anahtarlar = { ad: (m) => m.ad, kw: (m) => m.kw, uretim: (m) => m.uretim, beklenen: (m) => m.beklenen, verim: (m) => m.verim, degisim: (m) => m.degisim, sonVerim: (m) => m.sonVerim, ozgul: (m) => m.ozgul };
    const f = anahtarlar[sirala.anahtar];
    const sirali = [...M].sort((a, b) => {
      const x = f(a), y = f(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y, 'tr') : x - y) * sirala.yon;
    });
    const baslik = (anahtar, metin, sag) => `<th onclick="Dash.sirala('${anahtar}')" class="px-3 py-3 cursor-pointer select-none hover:text-white ${sag ? 'text-right' : 'text-left'}">${metin}${sirala.anahtar === anahtar ? (sirala.yon === 1 ? ' ▲' : ' ▼') : ''}</th>`;
    document.getElementById('perfTablo').innerHTML = `
      <thead class="bg-slate-900/80 text-slate-400 uppercase tracking-wider text-[11px]"><tr>
        ${baslik('ad', 'Santral')}${baslik('kw', 'Güç (kW)', 1)}${baslik('uretim', `${yil} Oca–${AY[ay - 1]} (kWh)`, 1)}${baslik('beklenen', 'Beklenen (kWh)', 1)}
        ${baslik('verim', 'Verim', 1)}${baslik('degisim', 'Geçen yıl', 1)}${baslik('sonVerim', AY_UZUN[ay - 1], 1)}${baslik('ozgul', 'kWh/kW', 1)}
        <th class="px-3 py-3 text-left">Canlı</th>
      </tr></thead>
      <tbody class="divide-y divide-slate-800/70">${sirali.map((m) => {
        const v = verimSinifi(m.verim), sv = verimSinifi(m.sonVerim);
        return `<tr class="hover:bg-slate-800/40 cursor-pointer" onclick="Dash.detay('${m.id}')">
          <td class="px-3 py-2.5"><div class="font-medium text-slate-100">${esc(m.ad)}</div><div class="text-[11px] text-slate-500">${esc((m.s.inverter || '').split(',')[0])}</div></td>
          <td class="px-3 py-2.5 text-right font-mono">${tr0(m.kw)}</td>
          <td class="px-3 py-2.5 text-right font-mono">${tr0(m.uretim)}</td>
          <td class="px-3 py-2.5 text-right font-mono text-slate-400">${tr0(m.beklenen)}</td>
          <td class="px-3 py-2.5 text-right"><div class="inline-flex items-center gap-2"><div class="w-16 h-1.5 rounded bg-slate-800 overflow-hidden"><div class="h-full" style="width:${Math.min(100, (m.verim || 0) * 100)}%;background:${v.dolgu}"></div></div><span class="font-mono font-semibold ${v.yazi} w-10 text-right">${yuzde(m.verim)}</span></div></td>
          <td class="px-3 py-2.5 text-right font-mono ${m.degisim != null && m.degisim < -0.1 ? 'text-red-400' : 'text-slate-300'}">${fark(m.degisim)}</td>
          <td class="px-3 py-2.5 text-right font-mono ${sv.yazi}">${yuzde(m.sonVerim)}</td>
          <td class="px-3 py-2.5 text-right font-mono text-slate-300">${tr0(m.ozgul)}</td>
          <td class="px-3 py-2.5">${durumRozeti(m.s)}</td></tr>`;
      }).join('')}</tbody>`;

    const notlar = PERF.veri_notlari || [];
    document.getElementById('veriNotlari').innerHTML = notlar.length ? `
      <details class="glass-card rounded-xl p-4 text-xs text-slate-400">
        <summary class="cursor-pointer text-slate-300 font-medium">Excel'de tutarsız görünen ${notlar.length} kayıt (aylık toplam ile yıllık özet uyuşmuyor)</summary>
        <table class="mt-3 w-full"><thead class="text-slate-500"><tr><th class="text-left py-1">Santral</th><th class="text-left">Yıl</th><th class="text-right">Aylık toplam</th><th class="text-right">Özet sayfa</th><th class="text-right">Fark</th></tr></thead>
        <tbody>${notlar.map((n) => `<tr class="border-t border-slate-800"><td class="py-1">${esc(n.santral)}</td><td>${n.yil}</td><td class="text-right font-mono">${tr0(n.aylik_toplam)}</td><td class="text-right font-mono">${tr0(n.ozet_sayfa)}</td><td class="text-right font-mono ${Math.abs(n.fark_yuzde) > 10 ? 'text-red-400' : 'text-amber-300'}">${n.fark_yuzde > 0 ? '+' : ''}${n.fark_yuzde}%</td></tr>`).join('')}</tbody></table>
        <p class="mt-2">Grafiklerde aylık değerler, "Yıllık üretim" grafiğinde özet sayfadaki yıllık toplamlar kullanılır.</p>
      </details>` : '';
  }

  // ---------- Santral detayı ----------
  function detay(id) {
    const m = M.find((x) => x.id === id);
    if (!m) return;
    const s = m.s, { yil } = PERF.son_donem;
    const c = canliBul(s);
    const ariza = PERF.ariza && PERF.ariza.satirlar.find((r) => r.id === id);
    const yillar = Object.keys(s.aylik).sort().slice(-3);
    const palet = ['#64748b', '#3f8fd2', TV()];

    document.getElementById('detayBaslik').textContent = s.ad;
    document.getElementById('detayOzet').innerHTML = [
      ['Kurulu güç', tr0(s.kw) + ' kW'], ['Devreye alma', s.aktivasyon ? new Date(s.aktivasyon).toLocaleDateString('tr-TR') : '—'],
      ['Panel', s.panel_adet ? s.panel_adet + ' adet' : '—'], ['İnvertör', esc(s.inverter || '—') + (s.inverter_adet ? ` (${s.inverter_adet})` : '')],
      [`${yil} verimi`, `<span class="${verimSinifi(m.verim).yazi} font-semibold">${yuzde(m.verim)}</span>`], ['kWh/kW', tr0(m.ozgul)],
    ].map(([k, v]) => `<div class="rounded-lg bg-slate-900/70 border border-slate-800 px-3 py-2"><div class="text-[10px] uppercase tracking-wider text-slate-500">${k}</div><div class="text-sm text-slate-100 mt-0.5">${v}</div></div>`).join('');

    document.getElementById('detayCanli').innerHTML = c ? `
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        ${durumRozeti(s)}<span class="text-slate-400">Anlık <b class="text-slate-100">${tr1(c.anlik_kw)} kW</b></span><span class="text-slate-400">Bugün <b class="text-slate-100">${tr0(c.bugun_kwh)} kWh</b></span>
        ${(c.invertorler || []).length ? `<span class="text-slate-500">${c.invertorler.map((i) => esc(i.ad) + ': ' + esc(i.durum)).join(' • ')}</span>` : ''}
      </div>` : '<p class="text-xs text-slate-500">Bu santral için otomatik canlı veri yok (panelde elle takip edilir).</p>';

    document.getElementById('detayAriza').innerHTML = ariza && (ariza.hataya_dusme || ariza.bekleme || ariza.izleme_disi || ariza.uretimsiz_gun || ariza.neden)
      ? `<div class="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-slate-300"><b class="text-amber-300">${esc(PERF.ariza.donem)}:</b> hataya düşme ${ariza.hataya_dusme}, izleme dışı ${ariza.izleme_disi}, üretimsiz gün ${ariza.uretimsiz_gun}${ariza.tarih ? ` (${esc(ariza.tarih)})` : ''}${ariza.neden ? `<div class="mt-1 text-slate-400">${esc(ariza.neden)}</div>` : ''}</div>` : '';

    openModal('detayModal');
    const sets = yillar.map((y, i) => ({ label: y, data: s.aylik[y], borderColor: palet[3 - yillar.length + i], backgroundColor: palet[3 - yillar.length + i], borderWidth: Number(y) === yil ? 3 : 2, tension: 0.3, pointRadius: Number(y) === yil ? 3 : 0, spanGaps: false }));
    sets.push({ label: 'Beklenen', data: s.beklenen_aylik, borderColor: '#10b981', borderDash: [6, 4], borderWidth: 2, pointRadius: 0, tension: 0.3 });
    grafikOlustur('chDetay', {
      type: 'line', data: { labels: AY, datasets: sets },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${tr0(x.parsed.y)} kWh` } } } },
    });
    const yi = Object.entries(s.yillik || {}).sort();
    document.getElementById('detayYillik').innerHTML = yi.length ? `<div class="flex flex-wrap gap-2">${yi.map(([y, v]) => `<div class="rounded-lg bg-slate-900/70 border border-slate-800 px-3 py-1.5 text-center"><div class="text-[10px] text-slate-500">${y}</div><div class="text-xs font-mono text-slate-200">${tr0(v)}</div></div>`).join('')}</div>` : '';
  }

  // ---------- Arıza takip ----------
  function arizaCiz() {
    const a = PERF.ariza;
    const kutu = document.getElementById('arizaIcerik');
    if (!a) { kutu.innerHTML = '<p class="text-sm text-slate-500">Arıza takip verisi yok.</p>'; return; }
    const t = (k) => topla(a.satirlar.map((r) => r[k]));
    const kart = (b, d, renk) => `<div class="glass-card rounded-xl p-4"><div class="text-[11px] uppercase tracking-wider text-slate-400">${b}</div><div class="text-2xl font-bold mt-1 ${renk}">${d}</div></div>`;
    const ad = arizaDonem();
    const eskiNot = ad.eski ? `<p class="text-xs text-amber-300 mb-3">Bu kayıtlar ${esc(ad.metin)} dönemine ait. Aylık üretim verisi ${AY_UZUN[PERF.son_donem.ay - 1]} ${PERF.son_donem.yil}'e kadar geldi; sonraki ayların inceleme satırları Veri Girişi'nden girilince burada görünür.</p>` : '';
    const sirali = [...a.satirlar].sort((x, y) => (y.hataya_dusme + y.izleme_disi * 2 + y.uretimsiz_gun) - (x.hataya_dusme + x.izleme_disi * 2 + x.uretimsiz_gun));
    kutu.innerHTML = `${eskiNot}
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        ${kart('Hataya düşme', t('hataya_dusme'), 'text-red-400')}${kart('Bekleme', t('bekleme'), 'text-sky-400')}
        ${kart('İzleme dışı', t('izleme_disi'), 'text-amber-300')}${kart('Üretimsiz gün', t('uretimsiz_gun'), 'text-orange-400')}
      </div>
      <div class="glass-card rounded-xl overflow-x-auto"><table class="w-full text-xs">
        <thead class="bg-slate-900/80 text-slate-400 uppercase tracking-wider text-[11px]"><tr><th class="text-left px-3 py-3">Santral</th><th class="px-3 text-right">Hataya düşme</th><th class="px-3 text-right">Bekleme</th><th class="px-3 text-right">İzleme dışı</th><th class="px-3 text-right">Üretimsiz gün</th><th class="px-3 text-left">Tarih</th><th class="px-3 text-left">Neden</th></tr></thead>
        <tbody class="divide-y divide-slate-800/70">${sirali.map((r) => `
          <tr class="${r.id ? 'hover:bg-slate-800/40 cursor-pointer' : ''}" ${r.id ? `onclick="Dash.detay('${r.id}')"` : ''}>
            <td class="px-3 py-2.5 font-medium text-slate-100">${esc(r.ad)}</td>
            <td class="px-3 py-2.5 text-right font-mono ${r.hataya_dusme ? 'text-red-400' : 'text-slate-600'}">${r.hataya_dusme || '—'}</td>
            <td class="px-3 py-2.5 text-right font-mono ${r.bekleme ? 'text-sky-400' : 'text-slate-600'}">${r.bekleme || '—'}</td>
            <td class="px-3 py-2.5 text-right font-mono ${r.izleme_disi ? 'text-amber-300' : 'text-slate-600'}">${r.izleme_disi || '—'}</td>
            <td class="px-3 py-2.5 text-right font-mono ${r.uretimsiz_gun ? 'text-orange-400' : 'text-slate-600'}">${r.uretimsiz_gun || '—'}</td>
            <td class="px-3 py-2.5 text-slate-400">${esc(r.tarih || '')}</td>
            <td class="px-3 py-2.5 text-slate-400 max-w-md">${esc(r.neden || '')}</td></tr>`).join('')}</tbody></table></div>
      <p class="text-[11px] text-slate-500 mt-2">Kaynak: Güneş Enerjisi Santralleri Arıza Takip Listesi — ${esc(a.donem || '')}</p>`;
  }

  // ---------- sekmeler ----------
  function sekmeGoster(ad) {
    if (ad === 'etut' || ad === 'olcum' || ad === 'belge' || ad === 'baglam') { const alt = ad; ad = 'iso'; if (window.Iso) Iso.alt(alt); }   // eski #etut bağlantısı: enerji etüdü artık ISO 50001 içinde
    if (!SEKMELER.includes(ad)) ad = 'ozet';
    SEKMELER.forEach((t) => {
      document.getElementById('tab-' + t).classList.toggle('hidden', t !== ad);
      const b = document.getElementById('nav-' + t);
      if (!b) return;
      if (t === 'veri') {   // Veri Girişi ana menüde değil, sağ üstte (tema düğmesinin yanında)
        b.className = 'px-3 py-2 rounded-lg text-xs font-semibold border transition flex items-center ' + (t === ad ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'border-slate-700 text-slate-300 hover:text-white');
        return;
      }
      const alt = GES_ALT.includes(t);
      b.className = (alt ? 'px-3 py-1.5 rounded-md text-xs font-medium transition ' : 'px-3.5 py-2 rounded-lg text-xs font-semibold transition ') +
        (t === ad ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30' : 'text-slate-400 hover:text-slate-200 border border-transparent');
    });
    const ges = GES_ALT.includes(ad);
    document.getElementById('nav-ges').className = 'px-3.5 py-2 rounded-lg text-xs font-semibold transition ' + (ges ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30' : 'text-slate-400 hover:text-slate-200 border border-transparent');
    document.getElementById('subNav').classList.toggle('hidden', !ges);
    document.getElementById('liveButtons').classList.toggle('hidden', ad !== 'canli');
    const anaBtn = document.getElementById(ges ? 'nav-ges' : 'nav-' + ad);
    if (anaBtn && anaBtn.parentElement && anaBtn.parentElement.id === 'anaNav') {
      const nv = anaBtn.parentElement;
      nv.scrollTo({ left: Math.max(0, anaBtn.offsetLeft - (nv.clientWidth - anaBtn.offsetWidth) / 2), behavior: 'smooth' });
    }
    if (ad === 'elektrik' && window.Elek) Elek.ac();
    if (ad === 'dogalgaz' && window.Dogalgaz) Dogalgaz.ac();
    if (ad === 'kaynak' && window.Kaynak) Kaynak.ac();
    if (ad === 'iso' && window.Iso) Iso.ac();
    if (ad === 'inceleme' && window.IstInceleme) IstInceleme.ac();
    if (ad === 'harita' && window.Harita) Harita.ac();
    if (ad === 'karbon' && window.Karbon) Karbon.ac();
    if (ad === 'sunum' && window.Sunum) Sunum.ac();
    if (ad === 'analiz' && window.Analiz) Analiz.ac();
    if (ad === 'veri' && window.Veri) Veri.ac();
    if (history.replaceState) history.replaceState(null, '', '#' + ad);
    // Grafikler gizli sekmede çizilirse boyutları bozulur; görünür olunca yeniden boyutla
    setTimeout(() => Object.values(grafik).forEach((g) => g && g.resize()), 50);
    window.scrollTo({ top: 0 });
  }

  function hepsiniCiz() {
    if (!PERF) return;
    kartlar(); dikkat(); tabloCiz(); arizaCiz(); ozetCiz(); faydaCiz(); if (window.Harita) Harita.yenile(); if (window.Ptf) Ptf.ciz(); if (window.AnaSayfa) AnaSayfa.ciz();
    if (window.Chart) genelGrafikler();
    if (window.lucide) lucide.createIcons();
  }

  async function veriYukle() {
    const r = await fetch('data/performans.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    // PERF, Veri Girişi birleştirmesi ve hesap bitince atanır: arada gelen canlı veri boş göstergelerle "0 MWh" çizmesin
    const p = await r.json();
    if (window.VeriDB) await VeriDB.birlestir(p);   // Veri Girişi'nde girilen aylar Excel verisinin üstüne uygulanır
    PERF = p;
    hesapla();
    hepsiniCiz();
    const { yil, ay } = PERF.son_donem;
    document.getElementById('veriKaynak').textContent = `Üretim verisi: ${AY_UZUN[ay - 1]} ${yil} sonuna kadar (${PERF.veritabani_satir ? 'Excel + Veri Girişi' : 'Excel'}). Canlı veri: GoodWe ve SMA santralleri, saatlik.`;
    ['Harita', 'Analiz', 'Karbon', 'Veri'].forEach((m) => { if (window[m] && window[m].yenile) window[m].yenile(); });
    if (typeof window.renderAll === 'function') window.renderAll();   // Canlı Durum resmi santral adlarını ve kurulu gücü performans verisinden alır
  }

  async function yukle() {
    sekmeGoster((location.hash || '#ozet').slice(1));
    try {
      await veriYukle();
    } catch (e) {
      document.getElementById('genelKartlar').innerHTML = '<p class="col-span-full text-sm text-slate-400">Performans verisi yüklenemedi.</p>';
      ['ozetGes', 'ozetDikkat'].forEach((id) => { const el = document.getElementById(id); if (el && el.querySelector('.iskelet, .iskelet-satir')) el.innerHTML = '<p class="text-xs text-slate-500 mt-1">Veri yüklenemedi.</p>'; });
    }
  }

  // Telefonda kısaltılan Özet bölümleri: başlık düğme gibi çalışır (tıklama + Enter/Boşluk); başlık yeniden çizilince özellikler yenilenir
  (function () {
    const duzenle = (k) => { const b = k.firstElementChild; if (b && b.tagName === 'H3') { b.setAttribute('role', 'button'); b.tabIndex = 0; b.setAttribute('aria-expanded', k.classList.contains('acik') ? 'true' : 'false'); } };
    const degis = (k) => { k.classList.toggle('acik'); duzenle(k); };
    document.querySelectorAll('.ozet-kisalt').forEach((k) => {
      new MutationObserver(() => duzenle(k)).observe(k, { childList: true });
      k.addEventListener('click', (e) => { if (e.target.closest('h3') === k.firstElementChild) degis(k); });
      k.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === k.firstElementChild) { e.preventDefault(); degis(k); } });
      duzenle(k);
    });
  })();

  window.Dash = {
    sekme: sekmeGoster,
    yenidenYukle: veriYukle,
    detay,
    ozetKaydet, faydaCiz,
    // Aylık yönetim raporu: Özet sayfası açık temayla yazdırılır (PDF olarak kaydedilebilir)
    raporYazdir() {
      sekmeGoster('ozet');
      const t = document.getElementById('raporTarih');
      if (t) t.textContent = 'Rapor tarihi: ' + new Date().toLocaleDateString('tr-TR') + (PERF ? ` • GES verisi: ${AY_UZUN[PERF.son_donem.ay - 1]} ${PERF.son_donem.yil}` : '') + ' • Şifreli modüller (Elektrik, ISO) giriş yapıldıysa dahil edilir.';
      const koyu = document.documentElement.classList.contains('dark');
      if (koyu) document.documentElement.classList.remove('dark');
      const geri = () => { if (koyu) document.documentElement.classList.add('dark'); window.removeEventListener('afterprint', geri); };
      window.addEventListener('afterprint', geri);
      const ayr = document.getElementById('ozetAyrintilar'); if (ayr) ayr.open = true;   // rapora ayrıntılar da girsin
      setTimeout(() => { Object.values(grafik).forEach((g) => g && g.resize()); if (window.Chart && Chart.instances) Object.values(Chart.instances).forEach((g) => g.resize()); window.print(); }, 300);
    },
    sirala(k) { sirala = { anahtar: k, yon: sirala.anahtar === k ? -sirala.yon : (k === 'ad' ? 1 : -1) }; tabloCiz(); },
    dikkatGenislet() { dikkatAcik = !dikkatAcik; ozetModulCiz(); },
    canliGuncelle() { if (PERF) { kartlar(); dikkat(); tabloCiz(); ozetCiz(); if (window.Harita) Harita.yenile(); if (window.AnaSayfa) AnaSayfa.ciz(); } },
    perf: () => PERF,   // ana sayfa (anasayfa.js) veri tazeliği için
    modulAcik: (ad) => !!(ozetModul[ad] && ozetModul[ad].kart),
    veri() { return { PERF, M, canliBul }; },
  };
  // ---------- kaydırma (swipe) ile ana sekmeler arasında geçiş ----------
  // Sola kaydır = sonraki ana sekme, sağa kaydır = önceki. GES alt sekmeleri (Genel Bakış hariç), harita, tablo/grafik gibi
  // kendi kaydırması olan alanlar ve pencereler etkilenmez.
  const ANA_SIRA = ['ozet', 'genel', 'elektrik', 'dogalgaz', 'kaynak', 'iso', 'inceleme', 'karbon'];
  function anaIndeks(ad) { return GES_ALT.includes(ad) ? 1 : ANA_SIRA.indexOf(ad); }
  function kaydirmaEngelli(el) {
    if (!el || !el.closest) return true;
    if (el.closest('.leaflet-container, input, textarea, select, canvas, [data-noswipe], [id$="Modal"], nav, dialog, details[open] table')) return true;
    for (let n = el; n && n !== document.body; n = n.parentElement) {   // yatay kaydırılabilen kutular (tablolar vb.)
      if (n.scrollWidth > n.clientWidth + 4) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
    }
    return false;
  }
  let dokunma = null;
  document.addEventListener('touchstart', (e) => {
    dokunma = null;
    if (e.touches.length !== 1 || kaydirmaEngelli(e.target)) return;
    const t = e.touches[0];
    dokunma = { x: t.clientX, y: t.clientY, z: Date.now() };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const d = dokunma; dokunma = null;
    if (!d || !e.changedTouches.length) return;
    const t = e.changedTouches[0], dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (Date.now() - d.z > 700 || Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2) return;
    if (String(window.getSelection && window.getSelection()).length) return;   // metin seçiliyorsa karışma
    const ad = (location.hash || '#ozet').slice(1), i = anaIndeks(ad);
    if (i < 0 || (GES_ALT.includes(ad) && ad !== 'genel')) return;   // GES alt sekmelerinde (harita, tablo…) kaydırma kapalı; alt sekme çubuğu kullanılır
    const j = i + (dx < 0 ? 1 : -1);
    if (j < 0 || j >= ANA_SIRA.length) return;
    sekmeGoster(ANA_SIRA[j]);
  }, { passive: true });

  window.addEventListener('hashchange', () => sekmeGoster((location.hash || '#ozet').slice(1)));
  yukle();
})();
