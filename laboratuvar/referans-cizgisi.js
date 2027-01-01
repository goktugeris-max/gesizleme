/* Laboratuvar aracı: enerji referans çizgisi (opendsm). Veri: ../data/lab/referans_cizgisi.json
 * (GitHub Actions "Laboratuvar: Referans Çizgisi (opendsm)" → collector/lab_referans_cizgisi.py).
 * Saf biçimleme ve özet işlevleri Node'da da çalışır (module.exports). */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.referans = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  // İşaretli yüzde: −%1,2 / %1,2
  const yuzde = (v, n = 1) => v == null || !isFinite(v) ? '–' : (Math.round(v * 10 ** n) < 0 ? '−' : '') + '%' + sayi(Math.abs(v), n);
  const tarih = t => { const d = new Date(t); return isNaN(d) ? String(t) : `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}`; };
  const ayAdi = k => `${AY[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // Sonucun okunur özeti (Node testinde de kullanılır)
  function ozet(s) {
    const tam = s.yillar.filter(y => y.ay_sayisi === 12);
    const sonTam = tam[tam.length - 1] || null;
    const topG = s.yillar.reduce((t, y) => t + y.gercek, 0), topT = s.yillar.reduce((t, y) => t + y.tahmin, 0);
    const isitma = (s.model.alt_modeller || []).filter(a => a.isitma_denge_c != null);
    return {
      sonTam,
      toplam: s.yillar.length ? { gercek: topG, tahmin: topT, tasarruf: topT - topG, yuzde: topT ? (topT - topG) / topT * 100 : null } : null,
      isitma: isitma[0] || null,
      altModelSayisi: (s.model.alt_modeller || []).length,
    };
  }

  // Uyum değerlendirmesi: ASHRAE Guideline 14 aylık eşik
  function uyumMetni(u, esik) {
    if (!u) return { sinif: 'hata', metin: 'Hesaplanamadı' };
    if (u.uygun) return { sinif: 'ok', metin: `Eşik içinde (CV(RMSE) ≤ %${esik.cvrmse}, NMBE ±%${esik.nmbe})` };
    if (Math.abs(u.nmbe) <= esik.nmbe && u.cvrmse <= esik.cvrmse * 2) return { sinif: 'uyari', metin: `Sınırda: CV(RMSE) eşiği %${esik.cvrmse}` };
    return { sinif: 'hata', metin: `Eşiğin dışında: CV(RMSE) eşiği %${esik.cvrmse}, model tasarruf kanıtı için zayıf` };
  }

  const hesap = { ozet, uyumMetni, ayAdi, sayi, yuzde, tarih };
  if (typeof document === 'undefined') return hesap;

  let V = null, grafikler = [], analizId = null, bazYil = null;
  const renk = ad => getComputedStyle(document.documentElement).getPropertyValue(ad).trim();

  async function yukle() {
    const r = await fetch('../data/lab/referans_cizgisi.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('yok');
    return r.json();
  }

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Sonuçlar yükleniyor…</p></section>';
    try { V = V || await yukle(); } catch (e) {
      el.innerHTML = `<section class="panel"><h2>Enerji referans çizgisi</h2><div class="not">Henüz sonuç yok. GitHub'da
        Actions sekmesinde "Laboratuvar: Referans Çizgisi (opendsm)" iş akışını bir kez çalıştırın (Run workflow);
        birkaç dakika sonra bu sayfa sonuçları gösterir.</div></section>`;
      return;
    }
    if (!V.analizler || !V.analizler.length) { el.innerHTML = '<section class="panel"><div class="not">Sonuç dosyasında analiz yok.</div></section>'; return; }
    analizId = analizId && V.analizler.some(a => a.id === analizId) ? analizId : V.analizler[0].id;
    sayfa(el);
  }

  function sayfa(el) {
    grafikler.forEach(g => g.destroy()); grafikler = [];
    const A = V.analizler.find(a => a.id === analizId);
    const sonuclar = A.sonuclar || [];
    if (!sonuclar.some(s => s.baz.bas.slice(0, 4) === bazYil)) bazYil = A.onerilen_baz || (sonuclar[0] && sonuclar[0].baz.bas.slice(0, 4));
    const S = sonuclar.find(s => s.baz.bas.slice(0, 4) === bazYil);
    const O = ozet(S), U = uyumMetni(S.uyum, V.esik), b = A.birim;

    const tesisDugme = V.analizler.length > 1
      ? `<label>Tesis</label>${V.analizler.map(a => `<button type="button" class="dugme" data-analiz="${esc(a.id)}" aria-pressed="${a.id === analizId}">${esc(a.kisa)} · ${esc(a.enerji)}</button>`).join('')}`
      : '';
    const bazDugme = `<label>Baz yılı</label>${sonuclar.map(s => {
      const y = s.baz.bas.slice(0, 4);
      return `<button type="button" class="dugme" data-baz="${y}" aria-pressed="${y === bazYil}">${y}${y === A.onerilen_baz ? ' (uyumu en iyi)' : ''}</button>`;
    }).join('')}`;

    const isit = O.isitma;
    const modelHucre = isit
      ? `<div class="dg">${sayi(isit.isitma_denge_c, 1)} <small>°C</small></div>
         <div class="al">Isıtma bunun altında başlıyor; her derece-gün ${sayi(isit.isitma_egim, 1)} ${b}, sabit ${sayi(isit.sabit_gunluk, 1)} ${b}/gün</div>`
      : `<div class="dg">Isıtmasız</div><div class="al">Model tüketimi sıcaklığa bağlamadı (sabit ${sayi((S.model.alt_modeller[0] || {}).sabit_gunluk, 1)} ${b}/gün)</div>`;
    const st = O.sonTam;
    const sonHucre = st
      ? `<div class="dg">${st.tasarruf >= 0 ? '' : '−'}${sayi(Math.abs(st.tasarruf))} <small>${b}</small></div>
         <div class="al">${st.yil}: referansın %${sayi(Math.abs(st.yuzde), 1)} ${st.tasarruf >= 0 ? 'altında' : 'üstünde'}${st.belirsizlik ? ` (model belirsizliği ±${sayi(st.belirsizlik)} ${b})` : ''}</div>`
      : '<div class="dg">–</div><div class="al">Baz yılından sonra tam yıl yok</div>';
    const T = O.toplam;
    const topHucre = T
      ? `<div class="dg">${T.tasarruf >= 0 ? '' : '−'}${sayi(Math.abs(T.tasarruf))} <small>${b}</small></div>
         <div class="al">${ayAdi(S.raporlama.bas)} – ${ayAdi(S.raporlama.bit)}, referansın %${sayi(Math.abs(T.yuzde), 1)} ${T.tasarruf >= 0 ? 'altında' : 'üstünde'}</div>`
      : '<div class="dg">–</div><div class="al">Raporlama dönemi yok</div>';

    const yilSatir = S.yillar.map(y => `<tr><td>${y.yil}${y.ay_sayisi < 12 ? ` <span class="kucuk">(${y.ay_sayisi} ay)</span>` : ''}</td>
      <td>${sayi(y.gercek)}</td><td>${sayi(y.tahmin)}</td><td>${y.tasarruf >= 0 ? '' : '−'}${sayi(Math.abs(y.tasarruf))}</td>
      <td>${y.yuzde == null ? '–' : `${y.tasarruf >= 0 ? '' : '−'}%${sayi(Math.abs(y.yuzde), 1)}`}</td><td>${y.belirsizlik ? `±${sayi(y.belirsizlik)}` : '–'}</td></tr>`).join('');

    const alt = (S.model.alt_modeller || []).map(a => `<li>${esc(a.aciklama)}: ${a.isitma_denge_c != null ? `ısıtma denge sıcaklığı ${sayi(a.isitma_denge_c, 1)} °C, eğim ${sayi(a.isitma_egim, 2)} ${b}/(°C·gün)` : 'ısıtma yok'}${a.sogutma_denge_c != null ? `; soğutma ${sayi(a.sogutma_denge_c, 1)} °C üstünde, eğim ${sayi(a.sogutma_egim, 2)}` : ''}; sabit ${sayi(a.sabit_gunluk, 2)} ${b}/gün${a.yumusatma ? '; geçiş yumuşatılmış' : ''}</li>`).join('');
    const uyarilar = [...(S.uyarilar || []), ...(A.hesaplanamayan || [])];

    el.innerHTML = `
      <section class="panel">
        <h2>Enerji referans çizgisi: ${esc(A.ad)} · ${esc(A.enerji)}</h2>
        <p class="aciklama">Baz yılındaki tüketim ile hava sıcaklığı arasındaki ilişki modellenir. Model sonraki aylara uygulanınca
          "hava bu ayki gibi olsaydı, baz yılındaki işletme ne tüketirdi" sorusunun cevabı çıkar. Gerçekleşen bunun altındaysa fark tasarruftur.</p>
        ${A.hata ? `<div class="not" style="margin-bottom:12px">${esc(A.hata)}</div>` : ''}
        <div class="secimler">${tesisDugme}${bazDugme}</div>
        <div class="olcum-seridi">
          <div><div class="et">Baz yılı uyumu (${S.baz.bas.slice(0, 4)})</div>
            <div class="dg">%${sayi(S.uyum && S.uyum.cvrmse, 1)} <small>CV(RMSE)</small></div>
            <div class="al"><span class="nokta ${U.sinif}"></span>${esc(U.metin)}; NMBE ${yuzde(S.uyum && S.uyum.nmbe)}, R² ${sayi(S.uyum && S.uyum.r2, 2)}</div></div>
          <div><div class="et">Isıtma denge sıcaklığı</div>${modelHucre}</div>
          <div><div class="et">Son tam yıl farkı</div>${sonHucre}</div>
          <div><div class="et">Baz yılından bu yana toplam fark</div>${topHucre}</div>
        </div>
      </section>
      <div class="iki">
        <section class="panel"><h3>Aylık gerçekleşen ve havaya göre referans (${esc(b)})</h3>
          <div class="grafik"><canvas id="labAylik" aria-label="Aylık gerçekleşen ve referans tüketim grafiği"></canvas></div>
          <p class="kucuk">Gri sütunlar baz yılı, koyu sütunlar sonrası. Çizgi modelin o ayın havasıyla verdiği referanstır.</p></section>
        <section class="panel"><h3>Sıcaklığa göre günlük tüketim (model)</h3>
          <div class="grafik"><canvas id="labTepki" aria-label="Sıcaklığa göre günlük tüketim eğrisi"></canvas></div>
          <p class="kucuk">Gün boyu aynı sıcaklık varsayımıyla modelin verdiği günlük tüketim.</p></section>
      </div>
      <section class="panel"><h3>Yıllara göre</h3>
        <div class="kaydir"><table>
          <thead><tr><th>Yıl</th><th>Gerçekleşen</th><th>Referans</th><th>Fark (tasarruf)</th><th>Oran</th><th>Model belirsizliği</th></tr></thead>
          <tbody>${yilSatir || '<tr><td colspan="6">Baz yılından sonra veri yok</td></tr>'}</tbody></table></div>
        <p class="kucuk">Fark = referans − gerçekleşen; pozitif değer tasarruf. Belirsizlik opendsm'in günlük tahmin belirsizliğinden, günler bağımsız varsayılarak toplandı; gerçek belirsizlik daha büyük olabilir.</p>
      </section>
      <section class="panel">
        <details><summary>Nasıl hesaplandı, neye dikkat edilmeli</summary>
          <ol>
            <li>Tüketim: ${esc(A.kaynak.dosya)} (abone ${esc(A.kaynak.abone)}), ${ayAdi(A.kaynak.ilk_ay)} – ${ayAdi(A.kaynak.son_ay)}, aylık ${esc(b)}. Pilot seçimi: ${esc(A.neden)}</li>
            <li>Hava: ${esc(V.hava.kaynak)}, ${esc(V.hava.degisken)} (${sayi(A.konum.lat, 3)}, ${sayi(A.konum.lon, 3)}); son gün ${esc(tarih(A.hava_son_gun))}. Havası tam gelmemiş ay hesaba girmez.</li>
            <li>Model: ${esc(V.arac.kaynak)}, sürüm ${esc(V.arac.surum)}, ${esc(V.arac.lisans)}; ${esc(V.arac.model)}. Denge sıcaklığı ve eğim veriden seçilir.</li>
            <li>Alt modeller: <ul>${alt}</ul></li>
            <li>Uyum eşiği: ${esc(V.esik.kaynak)} (CV(RMSE) ≤ %${V.esik.cvrmse}, NMBE ±%${V.esik.nmbe}). Eşiğin dışındaki modelle hesaplanan tasarruf yalnız fikir verir.</li>
            <li>Bu yaklaşım ISO 50015 ve IPMVP "C seçeneği" (tesisin tamamı) mantığıdır. ISO 50001 kayıtlarındaki resmî EnB/EnRÇ'nin yerine geçmez.</li>
            <li>Isıtmanın başlama tarihi gibi işletme kararları (kazanın hangi ay açıldığı) havadan değil yönetimden gelir. Bu tür aylar modelin hatasını büyütür.</li>
          </ol>
          ${uyarilar.length ? `<p class="kucuk">opendsm notları: ${uyarilar.map(esc).join(', ')}</p>` : ''}
          <p class="kucuk">Hesap: ${esc(tarih(V.guncelleme))} · Hava verisi: Open-Meteo.com (CC BY 4.0)</p>
        </details>
      </section>`;

    el.querySelectorAll('[data-baz]').forEach(x => x.addEventListener('click', () => { bazYil = x.dataset.baz; sayfa(el); }));
    el.querySelectorAll('[data-analiz]').forEach(x => x.addEventListener('click', () => { analizId = x.dataset.analiz; bazYil = null; sayfa(el); }));
    grafikCiz(S, b);
  }

  function grafikCiz(S, b) {
    if (typeof Chart === 'undefined') return;
    const azalt = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    if (azalt) Chart.defaults.animation = false;
    const vurgu = renk('--vurgu'), gri = renk('--gri'), turuncu = renk('--uyari');
    const sayiEks = { callback: v => sayi(v) };
    const ipucu = { callbacks: { label: c => `${c.dataset.label}: ${sayi(c.parsed.y)} ${c.dataset.birim || b}` } };

    grafikler.push(new Chart(document.getElementById('labAylik'), {
      data: {
        labels: S.aylar.map(x => ayAdi(x.ay)),
        datasets: [
          { type: 'bar', label: 'Gerçekleşen', data: S.aylar.map(x => x.gercek),
            backgroundColor: S.aylar.map(x => x.donem === 'baz' ? gri : vurgu), borderRadius: 2, order: 2 },
          { type: 'line', label: 'Referans (havaya göre)', data: S.aylar.map(x => x.tahmin), borderColor: turuncu,
            backgroundColor: turuncu, pointRadius: 0, borderWidth: 2, tension: 0.2, order: 1 },
        ],
      },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { y: { beginAtZero: true, ticks: sayiEks }, x: { ticks: { maxRotation: 0, autoSkipPadding: 12 } } },
        plugins: { legend: { position: 'bottom' }, tooltip: ipucu } },
    }));
    grafikler.push(new Chart(document.getElementById('labTepki'), {
      type: 'line',
      data: { labels: S.tepki.map(x => `${x.c} °C`),
        datasets: [{ label: 'Günlük tüketim', birim: `${b}/gün`, data: S.tepki.map(x => x.gunluk), borderColor: vurgu, backgroundColor: vurgu, pointRadius: 0, borderWidth: 2 }] },
      options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: sayiEks }, x: { ticks: { maxTicksLimit: 9, maxRotation: 0 } } },
        plugins: { legend: { display: false }, tooltip: ipucu } },
    }));
  }

  return Object.assign({ ciz }, hesap);
});
