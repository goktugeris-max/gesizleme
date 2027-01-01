/* Laboratuvar aracı: Açık kaynak radarı.
 * Veri: ../data/lab/radar.json (Actions "Laboratuvar: Açık Kaynak Radarı" → collector/lab_radar.py).
 * Kaynak liste protontypes/open-sustainable-technology (CC BY 4.0); yıldız ve güncelleme GitHub'dan. */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.radar = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  const tarih = t => { const d = new Date(t); return isNaN(d) ? '–' : `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}`; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // Yalnız http(s) bağlantısı; başka her şey bağlantısız gösterilir
  const guvenliUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : null);
  const once = g => {
    if (g == null) return '–';
    if (g < 1) return 'bugün';
    if (g < 31) return `${g} gün önce`;
    if (g < 365) return `${Math.round(g / 30)} ay önce`;
    return g < 730 ? `${sayi(g / 365, 1)} yıl önce` : `${Math.round(g / 365)} yıl önce`;
  };
  const SIRALAR = {
    yildiz: { ad: 'Yıldız', f: (a, b) => (b.yildiz ?? -1) - (a.yildiz ?? -1) },
    guncel: { ad: 'Son güncelleme', f: (a, b) => (a.gun_once ?? 1e9) - (b.gun_once ?? 1e9) },
    artis: { ad: 'Yıldız artışı', f: (a, b) => (b.yildiz_artis ?? -1e9) - (a.yildiz_artis ?? -1e9) },
  };
  // Filtre ve sıralama (sayfadan bağımsız, test edilebilir)
  function suz(projeler, s) {
    const q = (s.ara || '').trim().toLocaleLowerCase('tr-TR');
    return projeler
      .filter(p => !s.kategori || p.kategori === s.kategori)
      .filter(p => !s.hareketli || p.hareketli)
      .filter(p => !s.durgunGizle || !p.durgun)
      .filter(p => !q || `${p.ad} ${p.aciklama || ''}`.toLocaleLowerCase('tr-TR').includes(q))
      .slice().sort((SIRALAR[s.sira] || SIRALAR.yildiz).f);
  }
  const hesap = { sayi, tarih, once, suz, guvenliUrl };
  if (typeof document === 'undefined') return hesap;

  let V = null;
  const durum = { kategori: '', sira: 'yildiz', ara: '', hareketli: false, durgunGizle: true, goster: 60 };

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Radar yükleniyor…</p></section>';
    try {
      if (!V) { const r = await fetch('../data/lab/radar.json', { cache: 'no-cache' }); if (!r.ok) throw 0; V = await r.json(); }
    } catch (e) {
      el.innerHTML = `<section class="panel"><h2>Açık kaynak radarı</h2><div class="not">Henüz tarama yok. GitHub'da Actions sekmesinde
        "Laboratuvar: Açık Kaynak Radarı" iş akışını bir kez çalıştırın (Run workflow); birkaç dakika sonra bu sayfa listeyi gösterir.</div></section>`;
      return;
    }
    iskelet(el);
  }

  function rozet(p) {
    const r = [];
    if (p.kullaniyoruz) r.push(`<span class="rozet ok" title="${esc(p.kullaniyoruz)}">kullanıyoruz</span>`);
    if (p.yeni) r.push('<span class="rozet uyari">yeni</span>');
    if (p.arsiv) r.push('<span class="rozet">arşivlendi</span>');
    return r.join(' ');
  }

  function satir(p, ad) {
    const u = guvenliUrl(p.url);
    const isim = u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(p.ad)}</a>` : esc(p.ad);
    const artis = p.yildiz_artis ? ` <span class="kucuk">(${p.yildiz_artis > 0 ? '+' : ''}${sayi(p.yildiz_artis)})</span>` : '';
    return `<tr><td>${isim} ${rozet(p)}<div class="kucuk">${esc(ad[p.kategori] || p.kategori)}</div></td>
      <td class="kucuk metin">${esc(p.aciklama || '')}</td><td>${sayi(p.yildiz)}${artis}</td><td>${once(p.gun_once)}</td><td>${esc(p.lisans || '–')}</td></tr>`;
  }

  function iskelet(el) {
    const P = V.projeler, ad = Object.fromEntries(V.kategoriler.map(k => [k.anahtar, k.ad]));
    const hareketli = P.filter(p => p.hareketli).length;
    const yeni = P.filter(p => p.yeni);
    const kullanilan = P.filter(p => p.kullaniyoruz);
    const ilk = !V.onceki_guncelleme;
    const artan = P.filter(p => p.yildiz_artis > 0).sort(SIRALAR.artis.f).slice(0, 5);
    const one = (ilk ? P.filter(p => p.hareketli && !p.arsiv).sort(SIRALAR.yildiz.f) : yeni.length ? yeni : artan).slice(0, 5);
    const oneBaslik = ilk ? 'Son 30 günde güncellenen en çok yıldızlı projeler'
      : yeni.length ? `Listeye yeni giren projeler (${tarih(V.onceki_guncelleme)} taramasından beri)` : 'Yıldızı en çok artan projeler';
    el.innerHTML = `
      <section class="panel">
        <h2>Açık kaynak radarı</h2>
        <p class="aciklama">Enerji izleme, güneş, batarya, bina enerjisi, jeotermal, elektrikli araç ve karbon muhasebesi alanlarındaki açık kaynak
          projeler. Liste <a href="${esc(V.kaynak.adres)}" target="_blank" rel="noopener noreferrer">${esc(V.kaynak.ad)}</a> derlemesinden
          (${esc(V.kaynak.lisans)}), yıldız ve son güncelleme bilgisi GitHub'dan. Ayda bir taranır.</p>
        <div class="olcum-seridi">
          <div><div class="et">Taranan proje</div><div class="dg">${sayi(P.length)}</div><div class="al">${V.kategoriler.length} alt kategori</div></div>
          <div><div class="et">Hareketli</div><div class="dg">${sayi(hareketli)}</div><div class="al">Son ${V.esik.hareket_gun} günde kodu güncellenen</div></div>
          <div><div class="et">Yeni giren</div><div class="dg">${ilk ? '–' : sayi(yeni.length)}</div><div class="al">${ilk ? 'İlk tarama; karşılaştırma bir sonraki taramada' : `${tarih(V.onceki_guncelleme)} taramasından beri`}</div></div>
          <div><div class="et">Kullandıklarımız</div><div class="dg">${sayi(kullanilan.length)}</div><div class="al">${kullanilan.map(p => esc(p.ad)).join(', ') || '–'}</div></div>
        </div>
      </section>
      <section class="panel"><h3>${oneBaslik}</h3>
        ${one.length ? `<div class="kaydir"><table><tbody>${one.map(p => satir(p, ad)).join('')}</tbody></table></div>` : '<p class="kucuk">Bu taramada öne çıkan yok.</p>'}
      </section>
      <section class="panel"><h3>Tüm projeler</h3>
        <div class="suzgec">
          <label>Alan <select id="radKat"><option value="">Tümü (${sayi(P.length)})</option>${V.kategoriler.map(k => `<option value="${esc(k.anahtar)}">${esc(k.ad)} (${k.sayi})</option>`).join('')}</select></label>
          <label>Sırala <select id="radSira">${Object.entries(SIRALAR).map(([k, s]) => `<option value="${k}">${s.ad}</option>`).join('')}</select></label>
          <label>Ara <input id="radAra" type="search" placeholder="ad ya da açıklama"></label>
          <label><input id="radHar" type="checkbox"> Yalnız hareketli</label>
          <label><input id="radDur" type="checkbox" checked> Arşivlenmiş ve 2 yıldır durgun olanları gizle</label>
        </div>
        <div id="radTablo"></div>
      </section>
      <section class="panel"><details><summary>Nasıl okunur?</summary><ol>
        <li>Yıldız, GitHub'da projeyi takip eden kişi sayısıdır; popülerliği gösterir, kaliteyi değil.</li>
        <li>"Son güncelleme" depoya son kod gönderimidir. ${V.esik.hareket_gun} gün içindekiler hareketli, ${Math.round(V.esik.eski_gun / 365)} yıldan eskiler durgun sayılır.</li>
        <li>Açıklamalar kaynak listeden olduğu gibi (İngilizce) alınmıştır. Lisans kısaltması GitHub'ın tanıdığı lisanstır; "–" lisans belirtilmemiş ya da tanınmamış demektir.</li>
        <li>"Kullanıyoruz": Laboratuvar'da ya da panelde kullandığımız proje.</li>
        <li>Tarama: ${esc(tarih(V.guncelleme))}. Kaynak: ${esc(V.kaynak.ad)}, ${esc(V.kaynak.lisans)}; meta veri ${esc(V.kaynak.meta)}.</li>
      </ol></details></section>`;
    const bag = (id, olay, f) => { const e = document.getElementById(id); if (e) e.addEventListener(olay, f); };
    bag('radKat', 'change', e => { durum.kategori = e.target.value; durum.goster = 60; tablo(ad); });
    bag('radSira', 'change', e => { durum.sira = e.target.value; tablo(ad); });
    bag('radAra', 'input', e => { durum.ara = e.target.value; durum.goster = 60; tablo(ad); });
    bag('radHar', 'change', e => { durum.hareketli = e.target.checked; tablo(ad); });
    bag('radDur', 'change', e => { durum.durgunGizle = e.target.checked; tablo(ad); });
    tablo(ad);
  }

  function tablo(ad) {
    const kutu = document.getElementById('radTablo');
    if (!kutu) return;
    const L = suz(V.projeler, durum);
    const g = L.slice(0, durum.goster);
    kutu.innerHTML = `<p class="kucuk">${sayi(L.length)} proje</p>
      <div class="kaydir"><table><thead><tr><th>Proje</th><th style="text-align:left">Açıklama</th><th>Yıldız</th><th>Son güncelleme</th><th>Lisans</th></tr></thead>
      <tbody>${g.map(p => satir(p, ad)).join('')}</tbody></table></div>
      ${L.length > g.length ? `<button type="button" class="dugme" id="radDaha">${sayi(L.length - g.length)} proje daha göster</button>` : ''}`;
    const d = document.getElementById('radDaha');
    if (d) d.addEventListener('click', () => { durum.goster += 100; tablo(ad); });
  }

  return Object.assign({ ciz }, hesap);
});
