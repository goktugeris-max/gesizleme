/* Laboratuvar aracı: toprak kaynaklı ısı pompası sondaj alanı boyutlandırma (GHEtool).
 * Veri: ../data/lab/kuyu_boyutlandirma.json (Actions "Laboratuvar: Kuyu Boyutlandırma (GHEtool)" → collector/lab_kuyu.py). */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.ghetool = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  const tarih = t => { const d = new Date(t); return isNaN(d) ? String(t) : `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}`; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const mwh = kwh => sayi(kwh / 1000, 0);

  const hesap = { sayi, tarih, mwh };
  if (typeof document === 'undefined') return hesap;

  let V = null, grafikler = [], analizId = null;
  const renk = ad => getComputedStyle(document.documentElement).getPropertyValue(ad).trim();

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Sonuçlar yükleniyor…</p></section>';
    try {
      if (!V) { const r = await fetch('../data/lab/kuyu_boyutlandirma.json', { cache: 'no-cache' }); if (!r.ok) throw 0; V = await r.json(); }
    } catch (e) {
      el.innerHTML = `<section class="panel"><h2>Isı pompası kuyu boyutlandırma</h2><div class="not">Henüz sonuç yok. GitHub'da
        Actions sekmesinde "Laboratuvar: Kuyu Boyutlandırma (GHEtool)" iş akışını bir kez çalıştırın (Run workflow);
        birkaç dakika sonra bu sayfa sonuçları gösterir.</div></section>`;
      return;
    }
    analizId = V.analizler.some(a => a.id === analizId) ? analizId : V.analizler[0].id;
    sayfa(el);
  }

  function sayfa(el) {
    grafikler.forEach(g => g.destroy()); grafikler = [];
    const A = V.analizler.find(a => a.id === analizId), v = V.varsayim;
    const [T, H] = A.senaryolar;
    const kuyuHucre = (s, baslik) => s.hata
      ? `<div><div class="et">${esc(baslik)}</div><div class="dg">–</div><div class="al">${esc(s.hata)}</div></div>`
      : `<div><div class="et">${esc(baslik)}</div><div class="dg">${sayi(s.toplam_sondaj_m)} <small>m sondaj</small></div>
         <div class="al">${s.kuyu_sayisi} kuyu × ${sayi(s.kuyu_boyu_m, 0)} m (${esc(s.yerlesim)}, yaklaşık ${sayi(s.alan_m2)} m² alan)</div></div>`;
    const duy = (T.duyarlilik || H.duyarlilik || []).map(({ iletkenlik }, i) => {
      const d = (T.duyarlilik || [])[i] || {}, h = (H.duyarlilik || [])[i] || {};
      return `<tr><td>${sayi(iletkenlik, 1)} W/mK${iletkenlik === v.zemin_iletkenlik_w_mk ? ' <span class="kucuk">(varsayılan)</span>' : ''}</td>
        <td>${d.kuyu ?? '–'}</td><td>${sayi(d.toplam_m)}</td><td>${h.kuyu ?? '–'}</td><td>${sayi(h.toplam_m)}</td></tr>`;
    }).join('');

    el.innerHTML = `
      <section class="panel">
        <h2>Isı pompası kuyu boyutlandırma: ${esc(A.ad)}</h2>
        <p class="aciklama">Binanın ${A.kaynak.yil} doğalgaz tüketiminden çıkan ısı ihtiyacını toprak kaynaklı ısı pompası karşılasaydı
          kaç metre sondaj gerekirdi? Kuyular ${sayi(v.hedef_kuyu_boyu_m)} m'yi geçmeyecek, aralarında ${sayi(v.kuyu_araligi_m)} m olacak şekilde dizildi.</p>
        ${V.analizler.length > 1 ? `<div class="secimler"><label>Tesis</label>${V.analizler.map(a => `<button type="button" class="dugme" data-analiz="${esc(a.id)}" aria-pressed="${a.id === analizId}">${esc(a.kisa)}</button>`).join('')}</div>` : ''}
        <div class="olcum-seridi">
          <div><div class="et">Yıllık ısı ihtiyacı</div><div class="dg">${mwh(A.isi_kwh)} <small>MWh</small></div>
            <div class="al">${sayi(A.gaz_m3)} m³ doğalgazdan; tepe yük ${sayi(A.tepe.kw)} kW</div></div>
          ${kuyuHucre(T, 'Isının tamamı ısı pompasından')}
          ${kuyuHucre(H, 'Hibrit (tepe yükün yarısı)')}
          <div><div class="et">Hibritte ısı pompasının payı</div><div class="dg">${H.hata ? '–' : `%${sayi(H.isi_payi_yuzde, 0)}`}</div>
            <div class="al">${H.hata ? 'Bu boyda hesaplanamadı' : `Kalan ${sayi(H.kalan_gaz_m3)} m³ gaz mevcut kazandan; ısı pompası elektriği ${mwh(H.isi_pompasi_elektrik_kwh)} MWh`}</div></div>
        </div>
      </section>
      <div class="iki">
        ${T.hata && H.hata ? `<section class="panel"><h3>Bu ihtiyaç tek kuyu alanına sığmıyor</h3><p class="aciklama">Hibrit çözüm bile ${esc(T.hata.split(' ')[0])} kuyudan fazlasını istiyor.
          Binaları ayrı tesis olarak listeye ekleyip tek tek denemek daha anlamlı olur.</p></section>` : `<section class="panel"><h3>25 yılda en düşük akışkan sıcaklığı (°C)</h3>
          <div class="grafik"><canvas id="labKuyuT" aria-label="Yıllara göre en düşük akışkan sıcaklığı"></canvas></div>
          <p class="kucuk">Bina yalnız ısıtıldığı için zemin her yıl biraz daha soğur. Kuyu sayısını ${sayi(v.akiskan_min_c)} °C sınırı 25. yılda belirliyor;
            yazın soğutmada zemine ısı verilirse daha az kuyu yeter.</p></section>`}
        <section class="panel"><h3>Aylık ısı ihtiyacı (MWh)</h3>
          <div class="grafik"><canvas id="labKuyuY" aria-label="Aylık ısı ihtiyacı"></canvas></div></section>
      </div>
      <section class="panel"><h3>Zemin ısıl iletkenliğine göre toplam sondaj</h3>
        <div class="kaydir"><table>
          <thead><tr><th>Zemin iletkenliği</th><th>Tam: kuyu</th><th>Tam: toplam m</th><th>Hibrit: kuyu</th><th>Hibrit: toplam m</th></tr></thead>
          <tbody>${duy || '<tr><td colspan="5">İhtiyaç bu kuyu sınırına sığmadığı için hesaplanmadı</td></tr>'}</tbody></table></div>
        <p class="kucuk">Zemin iletkenliği sahada ısıl tepki testiyle (TRT) ölçülmeden bilinmez; sonuç bu aralıkta değişir.</p>
      </section>
      <section class="panel">
        <details><summary>Varsayımlar ve sınırlar</summary>
          <ol>
            <li>Isı = doğalgaz × ${sayi(v.alt_isil_deger_kwh_m3, 2)} kWh/m³ × kazan verimi ${sayi(v.kazan_verimi * 100)} %. Kaynak: ${esc(A.kaynak.dosya)} (abone ${esc(A.kaynak.abone)}), ${A.kaynak.yil}. ${esc(A.neden)}</li>
            <li>Tepe yük: ${esc(A.tepe.kaynak)} günlük ${sayi(A.tepe.gunluk_gaz_m3)} m³ gaz; ısıtmanın tepe günde ${v.calisma_saati} saat çalıştığı varsayıldı.</li>
            <li>Isı pompası SCOP ${sayi(v.scop, 1)}; zemin ${sayi(v.zemin_sicaklik_c)} °C, iletkenlik ${sayi(v.zemin_iletkenlik_w_mk, 1)} W/mK; kuyu ısıl direnci ${sayi(v.rb_mk_w, 2)} mK/W; ortalama akışkan ${sayi(v.akiskan_min_c)}–${sayi(v.akiskan_maks_c)} °C arasında; ${v.sure_yil} yıl.</li>
            <li>Aylık yükle boyutlandırıldı; saatlik yük ve yerinde zemin testi olmadan sonuç ön fizibilite düzeyindedir. Maliyet hesaplanmadı.</li>
            <li>Hesap: ${esc(V.arac.kaynak)}, sürüm ${esc(V.arac.surum)}, ${esc(V.arac.lisans)}; ${esc(tarih(V.guncelleme))}.</li>
          </ol>
        </details>
      </section>`;
    el.querySelectorAll('[data-analiz]').forEach(x => x.addEventListener('click', () => { analizId = x.dataset.analiz; sayfa(el); }));
    grafikCiz(A, T, H);
  }

  function grafikCiz(A, T, H) {
    if (typeof Chart === 'undefined') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    const vurgu = renk('--vurgu'), turuncu = renk('--uyari'), kirmizi = renk('--hata');
    const yil = (T.akiskan_min_yillik || H.akiskan_min_yillik || []).map((_, i) => `${i + 1}. yıl`);
    if (!(T.hata && H.hata)) grafikler.push(new Chart(document.getElementById('labKuyuT'), {
      type: 'line',
      data: { labels: yil, datasets: [
        { label: 'Tam', data: T.akiskan_min_yillik || [], borderColor: vurgu, backgroundColor: vurgu, pointRadius: 0, borderWidth: 2 },
        { label: 'Hibrit', data: H.akiskan_min_yillik || [], borderColor: turuncu, backgroundColor: turuncu, pointRadius: 0, borderWidth: 2 },
        { label: 'Alt sınır', data: yil.map(() => V.varsayim.akiskan_min_c), borderColor: kirmizi, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 },
      ] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { y: { ticks: { callback: x => sayi(x, 0) } }, x: { ticks: { maxTicksLimit: 9, maxRotation: 0 } } },
        plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${sayi(c.parsed.y, 1)} °C` } } } },
    }));
    grafikler.push(new Chart(document.getElementById('labKuyuY'), {
      type: 'bar',
      data: { labels: AY, datasets: [{ label: 'Isı ihtiyacı', data: A.aylik_isi_kwh.map(x => x / 1000), backgroundColor: vurgu, borderRadius: 2 }] },
      options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { callback: x => sayi(x, 0) } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${sayi(c.parsed.y, 1)} MWh` } } } },
    }));
  }

  return Object.assign({ ciz }, hesap);
});
