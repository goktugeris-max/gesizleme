/* Laboratuvar aracı: PTF ve tüketim tahmini (Nixtla statsforecast).
 * Veri: ../data/lab/tahmin.json (Actions "Laboratuvar: PTF ve Tüketim Tahmini (statsforecast)" → collector/lab_tahmin.py). */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.tahmin = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const GUN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // Seri sıklığına göre zaman etiketi ("2027-01-03T14:00" → "3 Oca 14:00")
  const etiket = (t, siklik) => {
    const d = new Date(String(t).length <= 10 ? `${t}T00:00` : t);
    if (isNaN(d)) return String(t);
    if (siklik === 'MS') return `${AY[d.getMonth()]} ${d.getFullYear()}`;
    if (siklik === 'D') return `${d.getDate()} ${AY[d.getMonth()]} ${GUN[d.getDay()]}`;
    return `${d.getDate()} ${AY[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:00`;
  };
  const ort = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const top = a => a.reduce((x, y) => x + y, 0);
  // Serinin kısa özeti: sayfanın üst kartları
  function ozet(s) {
    const T = s.tahmin, G = s.gecmis;
    if (s.id === 'ptf_saatlik') {
      const en = (f) => T.reduce((a, b) => (f(b.v, a.v) ? b : a));
      return [['En ucuz saat', `${sayi(en((x, y) => x < y).v)} TL/MWh`, etiket(en((x, y) => x < y).t, s.siklik)],
        ['En pahalı saat', `${sayi(en((x, y) => x > y).v)} TL/MWh`, etiket(en((x, y) => x > y).t, s.siklik)]];
    }
    if (s.id === 'ptf_gunluk') {
      const y7 = ort(T.slice(0, 7).map(x => x.v)), g7 = ort(G.slice(-7).map(x => x.v));
      return [['Önümüzdeki 7 gün ortalaması', `${sayi(y7)} TL/MWh`, `Son 7 gün ${sayi(g7)} TL/MWh`]];
    }
    // Aylık seriler: tahmin edilen aylar, geçen yılın aynı aylarıyla kıyaslanır
    const n = T.length, y = top(T.map(x => x.v)), g = top(G.slice(-12, n < 12 ? n - 12 : undefined).map(x => x.v));
    const yaz = v => (s.birim === 'm³' ? `${sayi(v / 1000)} bin m³` : `${sayi(v)} ${s.birim}`);
    return [[`Önümüzdeki ${n} ay`, yaz(y), `Geçen yılın aynı ayları ${yaz(g)}`]];
  }
  const hesap = { sayi, etiket, ozet };
  if (typeof document === 'undefined') return hesap;

  let V = null, grafik = null, secili = null;
  const renk = ad => getComputedStyle(document.documentElement).getPropertyValue(ad).trim();

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Tahminler yükleniyor…</p></section>';
    try {
      if (!V) { const r = await fetch('../data/lab/tahmin.json', { cache: 'no-cache' }); if (!r.ok) throw 0; V = await r.json(); }
    } catch (e) {
      el.innerHTML = `<section class="panel"><h2>PTF ve tüketim tahmini</h2><div class="not">Henüz tahmin yok. GitHub'da Actions sekmesinde
        "Laboratuvar: PTF ve Tüketim Tahmini (statsforecast)" iş akışını bir kez çalıştırın (Run workflow); birkaç dakika sonra bu sayfa tahminleri gösterir.</div></section>`;
      return;
    }
    secili = secili || V.seriler[0].id;
    sayfa(el);
  }

  function sayfa(el) {
    if (grafik) { grafik.destroy(); grafik = null; }
    const s = V.seriler.find(x => x.id === secili) || V.seriler[0];
    const kartlar = ozet(s).map(([et, dg, al]) => `<div><div class="et">${esc(et)}</div><div class="dg">${esc(dg)}</div><div class="al">${esc(al)}</div></div>`).join('');
    const hata = (V.hatalar || []).length ? `<div class="not">Hesaplanamayan seri: ${V.hatalar.map(esc).join('; ')}</div>` : '';
    el.innerHTML = `
      <section class="panel">
        <h2>PTF ve tüketim tahmini</h2>
        <p class="aciklama">Panelin topladığı verilerden istatistiksel tahmin. Her seride birkaç yöntem geçmiş dönemlerde denenir,
          en az hata yapanın tahmini ve %${V.seviye} olasılık aralığı gösterilir. Hava, tatil, kur ve piyasa kararlarını bilmez; fikir içindir.</p>
        ${hata}
        <div class="secimler">${V.seriler.map(x => `<button type="button" class="dugme" data-seri="${esc(x.id)}" aria-pressed="${x.id === s.id}">${esc(x.ad)}</button>`).join('')}</div>
        <div class="olcum-seridi"${ozet(s).length + 1 < 4 ? ` style="--sutun: ${ozet(s).length + 1}"` : ''}>${kartlar}
          <div><div class="et">Seçilen yöntem</div><div class="dg">${esc(s.en_iyi_ad)}</div>
            <div class="al">Geçmişte ortalama %${sayi(s.hata[0].goreli)} sapma (${sayi(s.hata[0].mae)} ${esc(s.birim)})</div></div>
        </div>
      </section>
      <section class="panel"><h3>${esc(s.ad)} (${esc(s.birim)})</h3>
        <div class="grafik"><canvas id="labTah" aria-label="${esc(s.ad)} geçmiş ve tahmin"></canvas></div>
        <p class="kucuk">Koyu çizgi gerçekleşen, kesikli çizgi tahmin, gölge %${V.seviye} aralık. Veri: ${esc(s.kaynak)}; ${sayi(s.nokta)} nokta, son ${esc(etiket(s.son, s.siklik))}.</p>
      </section>
      <section class="panel"><details><summary>Yöntemler ne kadar tuttu?</summary>
        <div class="kaydir"><table><thead><tr><th>Yöntem</th><th>Ortalama sapma</th><th>Ortalama hata (${esc(s.birim)})</th></tr></thead>
          <tbody>${s.hata.map(h => `<tr><td>${esc(h.ad)}${h.model === s.en_iyi ? ' <span class="rozet ok">seçildi</span>' : ''}</td><td>%${sayi(h.goreli, 1)}</td><td>${sayi(h.mae)}</td></tr>`).join('')}</tbody></table></div>
        <p class="kucuk">Geri test: ${esc(s.geri_test)}; her pencerede geçmişin o noktaya kadarki kısmıyla tahmin yapılıp gerçekleşenle karşılaştırıldı.
          Sapma = ortalama mutlak hata ÷ gerçekleşen ortalaması. Hesap: ${esc(V.arac.kaynak)} ${esc(V.arac.surum)} (${esc(V.arac.lisans)}).</p>
      </details></section>`;
    el.querySelectorAll && el.querySelectorAll('[data-seri]').forEach(b => b.addEventListener('click', () => { secili = b.dataset.seri; sayfa(el); }));
    grafikCiz(s);
  }

  function grafikCiz(s) {
    if (typeof Chart === 'undefined') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    const G = s.gecmis, T = s.tahmin, n = G.length;
    const bos = Array(n).fill(null);
    const son = G[n - 1];
    grafik = new Chart(document.getElementById('labTah'), {
      type: 'line',
      data: { labels: [...G, ...T].map(x => etiket(x.t, s.siklik)), datasets: [
        // order: küçük olan üstte çizilir (aralık gölgesi çizgilerin altında kalsın)
        { label: 'Aralık üst', data: [...bos.slice(1), son.v, ...T.map(x => x.ust)], borderWidth: 0, pointRadius: 0, fill: false, order: 3 },
        { label: `%${V.seviye} aralık`, data: [...bos.slice(1), son.v, ...T.map(x => x.alt)], borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: renk('--vurgu-zemin'), order: 2 },
        { label: 'Gerçekleşen', data: [...G.map(x => x.v), ...Array(T.length).fill(null)], borderColor: renk('--yazi'), borderWidth: 1.5, pointRadius: 0, order: 1 },
        { label: 'Tahmin', data: [...bos.slice(1), son.v, ...T.map(x => x.v)], borderColor: renk('--vurgu'), borderDash: [5, 3], borderWidth: 2, pointRadius: 0, order: 0 } ] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { y: { beginAtZero: true, ticks: { callback: x => sayi(x, 0) } }, x: { ticks: { maxTicksLimit: 8, maxRotation: 0 } } },
        plugins: { legend: { labels: { filter: i => i.text !== 'Aralık üst' } },
          tooltip: { filter: i => i.dataset.label !== 'Aralık üst', callbacks: { label: c => `${c.dataset.label}: ${sayi(c.parsed.y, 0)} ${s.birim}` } } } },
    });
  }

  return Object.assign({ ciz }, hesap);
});
