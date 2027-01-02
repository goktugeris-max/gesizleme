/* Laboratuvar aracı: İzmir iklim göstergeleri (xclim). Veri: ../data/lab/iklim_gostergeleri.json
 * (GitHub Actions "Laboratuvar: İklim Göstergeleri (xclim)" → collector/lab_iklim.py).
 * Saf biçimleme işlevleri Node'da da çalışır (module.exports). */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.iklim = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  const isaretli = (v, n = 0) => v == null || !isFinite(v) ? '–' : (Math.round(v * 10 ** n) > 0 ? '+' : Math.round(v * 10 ** n) < 0 ? '−' : '') + sayi(Math.abs(v), n);
  const tarih = t => { const d = new Date(t); return isNaN(d) ? String(t) : `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}`; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ondalik = g => g.birim === '°C' ? 1 : 0;

  // Göstergenin normale göre değişim cümlesi (ekleri sayıdan sonra kurmadan)
  function degisim(g) {
    const n = ondalik(g);
    if (g.fark == null) return 'Karşılaştırma için yeterli yıl yok';
    const yon = g.fark > 0 ? 'fazla' : g.fark < 0 ? 'az' : 'aynı';
    if (yon === 'aynı') return `Son 10 yıl normalle aynı`;
    const yuzde = g.fark_yuzde != null ? ` (${isaretli(g.fark_yuzde, 0)} %)` : '';
    return `Son 10 yıl normalden ${sayi(Math.abs(g.fark), n)} ${g.birim} ${yon}${yuzde}`;
  }

  // Doğrusal eğilim çizgisi (grafik için): en küçük kareler
  function egilimCizgisi(yillar) {
    const xs = yillar.map(y => y.yil), ys = yillar.map(y => y.deger);
    const n = xs.length; if (n < 2) return ys.map(() => null);
    const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
    const b = sxx ? sxy / sxx : 0;
    return xs.map(x => my + b * (x - mx));
  }

  const hesap = { sayi, isaretli, tarih, degisim, egilimCizgisi };
  if (typeof document === 'undefined') return hesap;

  let V = null, grafik = null, secili = 'sogutma_dg';
  const renk = ad => getComputedStyle(document.documentElement).getPropertyValue(ad).trim();

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Sonuçlar yükleniyor…</p></section>';
    try {
      if (!V) { const r = await fetch('../data/lab/iklim_gostergeleri.json', { cache: 'no-cache' }); if (!r.ok) throw 0; V = await r.json(); }
    } catch (e) {
      el.innerHTML = `<section class="panel"><h2>İzmir iklim göstergeleri</h2><div class="not">Henüz sonuç yok. GitHub'da Actions
        sekmesinde "Laboratuvar: İklim Göstergeleri (xclim)" iş akışını bir kez çalıştırın (Run workflow); birkaç dakika sonra
        bu sayfa sonuçları gösterir.</div></section>`;
      return;
    }
    sayfa(el);
  }

  function sayfa(el) {
    if (grafik) { grafik.destroy(); grafik = null; }
    const G = Object.fromEntries(V.gostergeler.map(g => [g.id, g]));
    if (!G[secili]) secili = V.gostergeler[0].id;
    const hucre = id => {
      const g = G[id]; if (!g) return '';
      return `<div><div class="et">${esc(g.ad)}</div>
        <div class="dg">${sayi(g.son10, ondalik(g))} <small>${esc(g.birim)}</small></div>
        <div class="al">${esc(degisim(g))}; 1991–2020 normali ${sayi(g.normal, ondalik(g))}</div></div>`;
    };
    const son = V.yillar.son;
    const tablo = V.gostergeler.map(g => `<tr><td>${esc(g.ad)}</td><td>${esc(g.birim)}</td><td>${sayi(g.normal, ondalik(g))}</td>
      <td>${sayi(g.son10, ondalik(g))}</td><td>${isaretli(g.fark, ondalik(g))}</td><td>${isaretli(g.egilim_on_yil, ondalik(g) + 1)}</td></tr>`).join('');
    const dugmeler = V.gostergeler.map(g => `<button type="button" class="dugme" data-gosterge="${esc(g.id)}" aria-pressed="${g.id === secili}">${esc(g.ad)}</button>`).join('');
    const gs = G[secili];

    const T = V.tesisler || [];
    const etki = T.length ? `
      <section class="panel"><h3>Bizim binaların doğalgazına etkisi</h3>
        <div class="kaydir"><table>
          <thead><tr><th>Tesis</th><th>Yıllık ortalama (m³)</th><th>Derece-gün başına (m³)</th><th>Uyum (R²)</th><th>1991–2020 normaline göre (m³/yıl)</th></tr></thead>
          <tbody>${T.map(x => `<tr><td>${esc(x.ad)}</td><td>${sayi(x.yillik_m3)}</td><td>${sayi(x.m3_derece_gun, 1)}</td><td>${sayi(x.r2, 2)}</td><td>${isaretli(x.iklim_farki_m3)}</td></tr>`).join('')}</tbody></table></div>
        <p class="kucuk">Son sütun: kışların ılımanlaşması yüzünden son 10 yıldaki derece-gün farkının gaz karşılığı. Bu kadarı hava sayesindedir, tasarruf önlemi sayılmaz.
          Aylık gaz = sabit × gün + katsayı × derece-gün; R² düşükse tüketimi havadan başka şeyler belirliyor.</p>
      </section>` : '';
    el.innerHTML = `
      <section class="panel">
        <h2>İzmir iklim göstergeleri, ${V.yillar.ilk}–${son}</h2>
        <p class="aciklama">İzmir merkezin günlük sıcaklık ve yağışından yıllık göstergeler. Son 10 yıl (${son - 9}–${son}),
          1991–2020 iklim normaliyle karşılaştırılır. Isıtma derece-günü doğalgaz, soğutma derece-günü ve tropik gece klima ihtiyacını belirler.</p>
        <div class="olcum-seridi">${hucre('isitma_dg')}${hucre('sogutma_dg')}${hucre('tropik_gece')}${hucre('sicak_gun')}</div>
      </section>
      <section class="panel"><h3>${esc(gs.ad)} (${esc(gs.birim)})</h3>
        <p class="aciklama">${esc(gs.aciklama)} On yılda ${isaretli(gs.egilim_on_yil, ondalik(gs) + 1)} ${esc(gs.birim)} eğilim.</p>
        <div class="secimler">${dugmeler}</div>
        <div class="grafik"><canvas id="labIklim" aria-label="${esc(gs.ad)} yıllık grafiği"></canvas></div>
        <p class="kucuk">Sütunlar yıllık değer, kesikli çizgi 1991–2020 normali, düz çizgi doğrusal eğilim.</p>
      </section>
      ${etki}
      <section class="panel"><h3>Tüm göstergeler</h3>
        <div class="kaydir"><table>
          <thead><tr><th>Gösterge</th><th>Birim</th><th>1991–2020 normali</th><th>Son 10 yıl</th><th>Fark</th><th>Eğilim (10 yılda)</th></tr></thead>
          <tbody>${tablo}</tbody></table></div>
      </section>
      <section class="panel">
        <details><summary>Nasıl hesaplandı, neye dikkat edilmeli</summary>
          <ol>
            <li>Veri: ${esc(V.hava.kaynak)}, ${esc(V.hava.degisken)}; ${esc(V.hava.konum.ad)} (${sayi(V.hava.konum.lat, 2)}, ${sayi(V.hava.konum.lon, 2)}). Yalnız tam yıllar kullanılır.</li>
            <li>Hesap: ${esc(V.arac.kaynak)}, sürüm ${esc(V.arac.surum)}, ${esc(V.arac.lisans)}.</li>
            <li>Isıtma derece-günü eşiği 15 °C (panelin doğalgaz uyarılarındaki derece-gün ile aynı), soğutma eşiği 22 °C.</li>
            <li>ERA5 yaklaşık 25 km'lik bir ızgaradır; kıyı ve şehir ısı adası etkisini tam göstermez. Değerler MGM istasyonundan biraz farklı olabilir, eğilim daha güvenilirdir.</li>
            <li>Bu bir gözlem dizisidir. Gelecek için iklim projeksiyonu (CMIP6) sonraki adımdır.</li>
          </ol>
          <p class="kucuk">Hesap: ${esc(tarih(V.guncelleme))} · Hava verisi: Open-Meteo.com (CC BY 4.0)</p>
        </details>
      </section>`;
    el.querySelectorAll('[data-gosterge]').forEach(b => b.addEventListener('click', () => { secili = b.dataset.gosterge; sayfa(el); }));
    grafikCiz(gs);
  }

  function grafikCiz(g) {
    if (typeof Chart === 'undefined') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    const n = ondalik(g), vurgu = renk('--vurgu'), turuncu = renk('--uyari'), gri = renk('--yazi-3');
    grafik = new Chart(document.getElementById('labIklim'), {
      data: {
        labels: g.yillar.map(y => y.yil),
        datasets: [
          { type: 'bar', label: g.ad, data: g.yillar.map(y => y.deger), backgroundColor: vurgu, borderRadius: 2, order: 3 },
          { type: 'line', label: '1991–2020 normali', data: g.yillar.map(() => g.normal), borderColor: gri, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, order: 2 },
          { type: 'line', label: 'Eğilim', data: egilimCizgisi(g.yillar), borderColor: turuncu, borderWidth: 2, pointRadius: 0, order: 1 },
        ],
      },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { y: { beginAtZero: g.birim !== '°C', ticks: { callback: v => sayi(v, n) } }, x: { ticks: { maxRotation: 0, autoSkipPadding: 10 } } },
        plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${sayi(c.parsed.y, n)} ${g.birim}` } } } },
    });
  }

  return Object.assign({ ciz }, hesap);
});
