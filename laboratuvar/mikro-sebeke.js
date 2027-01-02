/* Laboratuvar aracı: GES + batarya boyutlandırma (NREL REopt.jl), Buca Sosyal Yaşam Kampüsü.
 * Veri: ../data/lab/mikro_sebeke.json (Actions "Laboratuvar: GES ve Batarya Boyutlandırma (REopt.jl)" →
 * collector/lab_mikro_sebeke.py + lab_mikro_sebeke.jl). Tüketim varsayımsaldır; sayfa bunu açıkça yazar. */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.reopt = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  const yuzde = (v, n = 0) => (v == null || !isFinite(v) ? '–' : `%${sayi(v * 100, n)}`);
  const bin = usd => (usd == null || !isFinite(usd) ? '–' : `${sayi(usd / 1000, 0)} bin`);
  const tarih = t => { const d = new Date(t); return isNaN(d) ? String(t) : `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}`; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const TUR = { Hospital: 'hastane tipi bakım', SmallHotel: 'konaklama', MediumOffice: 'idari bina', Supermarket: 'market tipi soğutma', Duz: 'gün boyu sabit yük' };
  // Şebekeden alımdaki azalış (oran)
  const alimAzalis = s => (s.sebekeden_mwh != null && s.sebekeden_bau_mwh ? 1 - s.sebekeden_mwh / s.sebekeden_bau_mwh : null);
  const geri = y => (y == null ? 'geri dönmüyor' : `${sayi(y, 1)} yıl`);

  const hesap = { sayi, yuzde, bin, tarih, alimAzalis, geri };
  if (typeof document === 'undefined') return hesap;

  let V = null, grafikler = [], tesisId = null;
  const renk = ad => getComputedStyle(document.documentElement).getPropertyValue(ad).trim();

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Sonuçlar yükleniyor…</p></section>';
    try {
      if (!V) { const r = await fetch('../data/lab/mikro_sebeke.json', { cache: 'no-cache' }); if (!r.ok) throw 0; V = await r.json(); }
    } catch (e) {
      el.innerHTML = `<section class="panel"><h2>GES ve batarya boyutlandırma</h2><div class="not">Henüz sonuç yok. GitHub'da Actions
        sekmesinde "Laboratuvar: GES ve Batarya Boyutlandırma (REopt.jl)" iş akışını bir kez çalıştırın (Run workflow).
        İlk çalışmada kütüphane kurulumu 10–20 dakika sürer; sonra bu sayfa sonuçları gösterir.</div></section>`;
      return;
    }
    sayfa(el);
  }

  function sayfa(el) {
    grafikler.forEach(g => g.destroy()); grafikler = [];
    const liste = V.tesisler || [V];      // eski dosya biçimi tek tesisliydi
    const D = liste.find(x => x.id === tesisId) || liste.find(x => x.id === 'buca') || liste[0];
    const v = D.varsayim, t = D.tesis, o2 = v.ozgul;
    const S = Object.fromEntries(D.senaryolar.map(s => [s.ad, s]));
    const p = S.planlanan, o = S.optimum, d = S.dayaniklilik;
    const karisim = v.karisim.map(k => `${yuzde(k.pay)} ${TUR[k.tur] || esc(k.tur)}`).join(', ');
    const satir = s => `<tr><td>${esc(s.baslik)}</td><td>${sayi(s.ges_kwp)} kWp</td><td>${s.batarya_kwh ? `${sayi(s.batarya_kwh)} kWh / ${sayi(s.batarya_kw)} kW` : 'yok'}</td>
      <td>${bin(s.yatirim_usd)}</td><td>${bin(s.nbd_usd)}</td><td>${s.bau === false ? '–' : geri(s.geri_odeme_yil)}</td><td>${yuzde(alimAzalis(s))}</td></tr>`;
    const kesinti = d && d.kesinti ? `<p class="aciklama">${esc(d.kesinti.baslangic)}'den ${d.kesinti.sure_saat} saat süren bir kesintide
      kritik yükü (ortalama ${sayi(d.kesinti.kritik_ort_kw)} kW, toplam ${sayi(d.kesinti.kritik_kwh)} kWh) beslemek için REopt
      ${sayi(d.batarya_kwh)} kWh / ${sayi(d.batarya_kw)} kW batarya seçti. Bu güvence, en düşük maliyetli çözüme göre 25 yılda
      ${bin(o && d.nbd_usd != null && o.nbd_usd != null ? o.nbd_usd - d.nbd_usd : null)} USD daha pahalı.</p>` : '';
    const hata = (D.hatalar || []).length ? `<div class="not">Bazı senaryolar çözülemedi: ${D.hatalar.map(esc).join('; ')}</div>` : '';
    el.innerHTML = `
      <section class="panel">
        <h2>GES ve batarya boyutlandırma: ${esc(t.ad)}</h2>
        ${liste.length > 1 ? `<div class="secimler"><label>Tesis</label>${liste.map(x => `<button type="button" class="dugme" data-tesis="${esc(x.id)}" aria-pressed="${x === D}">${esc(x.kisa)}</button>`).join('')}</div>` : ''}
        <div class="not" style="margin-bottom:12px">Yıllık tüketim ${v.yuk_kaynak ? `bizim veriden: ${sayi(v.yillik_kwh / 1000)} MWh (${esc(v.yuk_kaynak)})` : `varsayım: ${sayi(v.yillik_kwh / 1000)} MWh`}.
          Saatlik tüketim herkese açık veride olmadığı için günün saatlerine dağılım ABD DOE referans bina profillerinden (${karisim}) alındı; fiyatlar da varsayımdır.</div>
        ${hata}
        <div class="olcum-seridi">
          <div><div class="et">Planlanan sistem</div><div class="dg">${sayi(p.ges_kwp)} <small>kWp</small></div>
            <div class="al">${p.batarya_kwh ? `${sayi(p.batarya_kwh)} kWh / ${sayi(p.batarya_kw)} kW batarya` : 'Batarya yok'}; yatırım ${bin(p.yatirim_usd)} USD</div></div>
          <div><div class="et">25 yıllık net bugünkü değer</div><div class="dg">${bin(p.nbd_usd)} <small>USD</small></div>
            <div class="al">Geri ödeme ${geri(p.geri_odeme_yil)}; iskonto %${sayi(v.iskonto * 100)}</div></div>
          <div><div class="et">GES üretimi</div><div class="dg">${sayi(p.ges_uretim_mwh)} <small>MWh/yıl</small></div>
            <div class="al">Tesiste kullanılan pay ${yuzde(p.oz_tuketim_orani)}; ${sayi(p.sebekeye_mwh)} MWh şebekeye satılıyor</div></div>
          <div><div class="et">Şebekeden alım</div><div class="dg">${yuzde(alimAzalis(p))} <small>azalır</small></div>
            <div class="al">${sayi(p.sebekeden_bau_mwh)} → ${sayi(p.sebekeden_mwh)} MWh/yıl; yılda ${sayi(p.co2_azalis_t_yil)} t CO₂ daha az</div></div>
        </div>
      </section>
      <section class="panel"><h3>Üç senaryo</h3>
        <div class="kaydir"><table><thead><tr><th>Senaryo</th><th>GES</th><th>Batarya</th><th>Yatırım (USD)</th><th>NBD (USD)</th><th>Geri ödeme</th><th>Şebekeden alım düşüşü</th></tr></thead>
          <tbody>${D.senaryolar.map(satir).join('')}</tbody></table></div>
        <p class="kucuk">"En düşük maliyet": REopt çatı sınırı ${sayi(t.ges_kwp)} kWp içinde 25 yıllık toplam maliyeti en aza indiren boyu seçer. NBD, yalnız şebekeden almaya göre kazançtır. Kesinti senaryosunda geri ödeme hesaplanmaz.</p>
        ${kesinti}
      </section>
      <div class="iki">
        <section class="panel"><h3>Temmuz'da ortalama bir gün (kW)</h3>
          <div class="grafik"><canvas id="labMsTem" aria-label="Temmuz ortalama gün enerji akışı"></canvas></div></section>
        <section class="panel"><h3>Ocak'ta ortalama bir gün (kW)</h3>
          <div class="grafik"><canvas id="labMsOca" aria-label="Ocak ortalama gün enerji akışı"></canvas></div></section>
      </div>
      <section class="panel">
        <details><summary>Varsayımlar ve sınırlar</summary>
          <ol>
            <li>Tüketim: yıllık ${sayi(v.yillik_kwh / 1000)} MWh${v.yuk_kaynak ? ` (${esc(v.yuk_kaynak)})` : ''}, saatlik şekil ABD DOE referans binalarından (${esc(String(v.sehir).replace(/([a-z])([A-Z])/g, '$1 $2'))} iklimi, Akdeniz iklimine en yakın). Kesintide beslenecek kritik yük, tüketimin ${yuzde(v.kritik_oran)} kadarı.</li>
            <li>GES: ${sayi(t.egim)}° eğim, güney; saatlik şekil pvlib ile (${esc(v.isinim_kaynak)}).${o2 ? ` Yıllık verim ${sayi(o2.kwh_kwp)} kWh/kWp: belediye santrallerinin ${o2.yillar.join(' ve ')} gerçekleşen ortancası (${o2.santral_yil} santral yılı, arıza ve duruşlar dahil); model tek başına ${sayi(v.model_kwh_kwp)} verirdi.` : ''} Planlanan kWe, kWp olarak alındı.</li>
            <li>Fiyatlar (USD): şebekeden alış ${sayi(v.alis_usd_kwh, 2)}/kWh, saatlik mahsup sonrası fazla üretimin satışı ${sayi(v.satis_usd_kwh, 2)}/kWh, güç bedeli yok. Yıllık elektrik fiyat artışı %${sayi(v.elektrik_artis * 100)}.</li>
            <li>Kurulum: GES ${sayi(v.ges_usd_kwp)} USD/kWp (bakım ${sayi(v.ges_bakim_usd_kwp_yil)}/kWp·yıl); batarya ${sayi(v.batarya_usd_kwh)} USD/kWh + ${sayi(v.batarya_usd_kw)} USD/kW, ${v.batarya_yenileme_yil}. yılda yenileme. Kamu kurumu olduğu için vergi ve teşvik yok.</li>
            <li>${v.omur_yil} yıl, iskonto %${sayi(v.iskonto * 100)}; CO₂ şebeke faktörü ${sayi(v.co2_kg_kwh, 3)} kg/kWh (panelin Karbon sekmesiyle aynı).</li>
            <li>Bu bir ön boyutlandırmadır: gerçek saatlik tüketim, tesisin birim fiyatı ve teklif fiyatları girilince sonuç değişir.</li>
            <li>Hesap: ${esc(V.arac.kaynak)} ${esc(V.arac.surum)} (${esc(V.arac.lisans)}), çözücü ${esc(V.arac.cozucu)}; ${esc(tarih(V.guncelleme))}.</li>
          </ol>
        </details>
      </section>`;
    el.querySelectorAll('[data-tesis]').forEach(x => x.addEventListener('click', () => { tesisId = x.dataset.tesis; sayfa(el); }));
    if (p.tipik_gun) { gunCiz('labMsTem', p.tipik_gun.temmuz); gunCiz('labMsOca', p.tipik_gun.ocak); }
  }

  function gunCiz(id, g) {
    if (typeof Chart === 'undefined' || !g) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    const saat = [...Array(24).keys()].map(h => String(h).padStart(2, '0'));
    const yig = (label, data, r) => ({ type: 'bar', label, data, backgroundColor: renk(r), stack: 'k', borderRadius: 1 });
    grafikler.push(new Chart(document.getElementById(id), {
      data: { labels: saat, datasets: [
        yig('GES\'ten', g.ges_yuke, '--ok'), yig('Bataryadan', g.batarya_yuke, '--uyari'), yig('Şebekeden', g.sebeke_yuke, '--gri'),
        { type: 'line', label: 'Tüketim', data: g.yuk, borderColor: renk('--yazi'), borderWidth: 1.5, pointRadius: 0, tension: 0.3, stack: 'tuketim' },
        { type: 'line', label: 'Şebekeye satış', data: g.ges_sebekeye, borderColor: renk('--vurgu'), borderDash: [4, 3], borderWidth: 1.5, pointRadius: 0, stack: 'satis' } ] },
      options: { maintainAspectRatio: false, scales: { x: { stacked: true, ticks: { maxTicksLimit: 8, maxRotation: 0 } }, y: { stacked: true, beginAtZero: true, ticks: { callback: x => sayi(x, 0) } } },
        plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${sayi(c.parsed.y, 0)} kW` } } } },
    }));
  }

  return Object.assign({ ciz }, hesap);
});
