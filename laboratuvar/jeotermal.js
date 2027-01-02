/* Laboratuvar aracı: jeotermal doğrudan ısı kullanımı ön fizibilitesi (GEOPHIRES-X).
 * Veri: ../data/lab/jeotermal.json (Actions "Laboratuvar: Jeotermal Ön Fizibilite (GEOPHIRES-X)" → collector/lab_jeotermal.py). */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.geophires = m; }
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
  // Duyarlılık değerinin okunur hali (oran yüzde olarak)
  const dgr = (d, v) => d.birim ? `${sayi(v, 0)} ${d.birim}` : `%${sayi(v * 100, 0)}`;
  const milyon = m3 => sayi(m3 / 1e6, 1);

  const hesap = { sayi, tarih, dgr, milyon };
  if (typeof document === 'undefined') return hesap;

  let V = null, grafik = null;
  const renk = ad => getComputedStyle(document.documentElement).getPropertyValue(ad).trim();

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Sonuçlar yükleniyor…</p></section>';
    try {
      if (!V) { const r = await fetch('../data/lab/jeotermal.json', { cache: 'no-cache' }); if (!r.ok) throw 0; V = await r.json(); }
    } catch (e) {
      el.innerHTML = `<section class="panel"><h2>Jeotermal ön fizibilite</h2><div class="not">Henüz sonuç yok. GitHub'da Actions
        sekmesinde "Laboratuvar: Jeotermal Ön Fizibilite (GEOPHIRES-X)" iş akışını bir kez çalıştırın (Run workflow);
        birkaç dakika sonra bu sayfa sonuçları gösterir.</div></section>`;
      return;
    }
    sayfa(el);
  }

  function sayfa(el) {
    if (grafik) { grafik.destroy(); grafik = null; }
    const v = V.varsayim, t = V.temel, k = V.kurum_gazi;
    const kat = k && t.gaz_esdegeri_m3_yil ? t.gaz_esdegeri_m3_yil / k.m3 : null;
    const duy = V.duyarlilik.map(d => `<tr><td>${esc(d.ad)}</td>${d.satirlar.map(s => `<td>${dgr(d, s.deger)}: ${s.hata ? '–' : sayi(s.lcoh_usd_mwh, 0)}</td>`).join('')}</tr>`).join('');
    const D = V.talep;
    const talep = D && D.tesisler && D.tesisler.length ? `
      <section class="panel"><h3>Bizim binaların ısı ihtiyacı bu sahanın ne kadarı?</h3>
        <div class="kaydir"><table><thead><tr><th>Tesis</th><th>Doğalgaz (m³)</th><th>Isı ihtiyacı (GWh)</th><th>Saha üretimindeki payı</th></tr></thead>
          <tbody>${D.tesisler.map(x => `<tr><td>${esc(x.ad)} <span class="kucuk">(${x.yil})</span></td><td>${sayi(x.gaz_m3)}</td><td>${sayi(x.isi_gwh, 2)}</td><td>%${sayi(x.saha_payi_yuzde, 1)}</td></tr>`).join('')}</tbody></table></div>
        ${D.cift ? `<p class="aciklama" style="margin-top:12px">Belediyenin tüm doğalgazı (${k.yil}) yılda ${sayi(D.kurum_isi_gwh, 1)} GWh ısı demek. Yalnız bu ihtiyaç için bir üretim ve bir reenjeksiyon kuyusu
          yeter, ama saha kapasitesinin yalnız %${sayi(D.cift.kullanim_orani * 100)} oranında çalışır; ısı maliyeti ${sayi(D.cift.lcoh_usd_mwh)} USD/MWh olur (temel senaryoda ${sayi(t.lcoh_usd_mwh)}).</p>` : ''}
        <p class="kucuk">Binalar kentin farklı yerlerinde; hepsini tek sahaya bağlamak gerçekçi değildir. Tablo yalnız büyüklük kıyasıdır, şebeke maliyeti yok.</p>
      </section>` : '';
    el.innerHTML = `
      <section class="panel">
        <h2>Jeotermal ön fizibilite: ${esc(v.ad)}</h2>
        <p class="aciklama">İzmir'deki sığ hidrotermal sahalara benzeyen bir kuyu grubu: ${v.uretim_kuyu} üretim ve ${v.enjeksiyon_kuyu} reenjeksiyon kuyusu,
          ${sayi(v.derinlik_km, 1)} km derinlik, ${sayi(v.rezervuar_c)} °C rezervuar. Isı bölgesel ısıtmada doğrudan kullanılır, su ${sayi(v.enjeksiyon_c)} °C'de geri basılır.</p>
        <div class="olcum-seridi">
          <div><div class="et">Isı gücü</div><div class="dg">${sayi(t.isi_ort_mw, 1)} <small>MW</small></div>
            <div class="al">Yılda ${sayi(t.yillik_isi_gwh, 0)} GWh; üretim sıcaklığı ${sayi(t.uretim_c_ilk)} °C'den ${sayi(t.uretim_c_son)} °C'ye</div></div>
          <div><div class="et">Seviyelendirilmiş ısı maliyeti</div><div class="dg">${sayi(t.lcoh_usd_mwh, 0)} <small>USD/MWh</small></div>
            <div class="al">${v.omur_yil} yıl, iskonto %${sayi(v.iskonto * 100)}; ABD maliyet bağıntılarıyla</div></div>
          <div><div class="et">Yatırım</div><div class="dg">${sayi(t.yatirim_musd, 1)} <small>milyon USD</small></div>
            <div class="al">Sondaj ${sayi(t.sondaj_musd, 1)}, yüzey tesisi ${sayi(t.yuzey_musd, 1)}, arama ${sayi(t.arama_musd, 1)}; işletme yılda ${sayi(t.isletme_musd_yil, 2)}</div></div>
          <div><div class="et">Doğalgaz eşdeğeri</div><div class="dg">${milyon(t.gaz_esdegeri_m3_yil)} <small>milyon m³/yıl</small></div>
            <div class="al">Yılda ${sayi(t.co2_t_yil)} t CO₂ önlenir${kat ? `; belediyenin ${k.yil} gazının ${sayi(kat, 1)} katı` : ''}</div></div>
        </div>
      </section>
      <div class="iki">
        <section class="panel"><h3>25 yılda yıllık ısı üretimi (GWh)</h3>
          <div class="grafik"><canvas id="labJeo" aria-label="Yıllara göre ısı üretimi"></canvas></div>
          <p class="kucuk">Rezervuar sıcaklığı yılda %${sayi(v.sicaklik_dususu_yil * 100, 1)} düştüğü varsayıldı.</p></section>
        <section class="panel"><h3>Maliyet neye duyarlı? (LCOH, USD/MWh)</h3>
          <div class="kaydir"><table><thead><tr><th>Değişken</th><th>Düşük</th><th>Temel</th><th>Yüksek</th></tr></thead><tbody>${duy}</tbody></table></div>
          <p class="kucuk">Diğer değerler sabitken yalnız o değişken oynatıldı.</p></section>
      </div>
      ${talep}
      <section class="panel">
        <details><summary>Varsayımlar ve sınırlar</summary>
          <ol>
            <li>Kuyu başına debi ${sayi(v.debi_kg_s)} kg/s, yıllık kullanım oranı %${sayi(v.kullanim_orani * 100)} (İzmir'de ısıtma mevsimi kısa), son kullanım verimi %${sayi(v.son_kullanim_verimi * 100)}, pompa verimi %${sayi(v.pompa_verimi * 100)}, pompa elektriği ${sayi(v.elektrik_usd_kwh, 2)} USD/kWh.</li>
            <li>Rezervuar modeli: doğrusal ısıl çekilme; hidrotermal saha olduğu için çatlatma (uyarım) maliyeti yok. Değerler sahaya özgü değildir.</li>
            <li>Maliyetler GEOPHIRES-X'in ABD bağıntılarıyla USD olarak hesaplandı; Türkiye'de sondaj ve boru hattı maliyetleri farklıdır. Bölgesel ısıtma şebekesi maliyeti dahil değil.</li>
            <li>Gaz eşdeğeri: ısı ÷ (${sayi(v.gaz_kwh_m3, 2)} kWh/m³); CO₂ ${sayi(v.gaz_co2_kg_m3, 3)} kg/m³ (panelin kullandığı katsayı).</li>
            <li>Gerçek değerler İzmir Jeotermal A.Ş. ve MTA sondaj raporlarından alınmalı; sonuç ön fizibilite düzeyindedir.</li>
            <li>Hesap: ${esc(V.arac.kaynak)}, sürüm ${esc(V.arac.surum)}, ${esc(V.arac.lisans)}; ${esc(tarih(V.guncelleme))}.</li>
          </ol>
        </details>
      </section>`;
    grafikCiz(t);
  }

  function grafikCiz(t) {
    if (typeof Chart === 'undefined' || !t.profil || !t.profil.length) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    grafik = new Chart(document.getElementById('labJeo'), {
      type: 'bar',
      data: { labels: t.profil.map(p => `${p.yil}. yıl`), datasets: [{ label: 'Isı üretimi', data: t.profil.map(p => p.isi_gwh), backgroundColor: renk('--vurgu'), borderRadius: 2 }] },
      options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { callback: x => sayi(x, 0) } }, x: { ticks: { maxTicksLimit: 9, maxRotation: 0 } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${sayi(c.parsed.y, 1)} GWh` } } } },
    });
  }

  return Object.assign({ ciz }, hesap);
});
