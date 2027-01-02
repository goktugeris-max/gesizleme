/* Laboratuvar: ortak tesis listesi (2.1.2027). Hangi tesiste hangi araç çalışıyor, eksik veri ne; yeni tesis ekleme formu.
 * Liste: ../data/lab_tesisler.json (collector/lab_ortak.py tesisler() denetler). Form dosyanın yeni halini indirtir,
 * kullanıcı GitHub'da data/ klasörüne yükler; iş akışları kendiliğinden hesaplar. Sayfa hiçbir yere veri göndermez. */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.tesisler = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const YUKLE = 'https://github.com/goktugeris-max/gesizleme/upload/main/data';
  const KULLANIM = { isitma: 'Isıtma', sicak_su: 'Sıcak su', karma: 'Isıtma ve sıcak su', mutfak: 'Mutfak' };
  const sayi = v => (v == null || !isFinite(v) ? '–' : Math.round(v).toLocaleString('tr-TR'));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const kimlik = ad => String(ad).replace(/[İIı]/g, 'i').toLowerCase()
    .replace(/[çğöşü]/g, c => ({ ç: 'c', ğ: 'g', ö: 'o', ş: 's', ü: 'u' })[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  // "1.250.000" ya da "1250,5": Türkçe yazımı sayıya çevirir; boşsa null, sayı değilse NaN
  const oku = m => { const t = String(m || '').trim(); return t ? Number(/^\d{1,3}(\.\d{3})+(,\d+)?$|,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t) : null; };

  // Son tam yıl (12 ayı da dolu) ve toplamı
  function sonYil(G, aboneler) {
    for (const y of Object.keys(G.m3).sort().reverse()) {
      if (+y > G.son_donem.yil || (+y === G.son_donem.yil && G.son_donem.ay < 12)) continue;
      const d = aboneler.map(a => G.m3[y][a]);
      if (d.length && d.every(s => s && s.length === 12 && s.every(v => v != null))) {
        const m3 = d.reduce((t, s) => t + s.reduce((a, b) => a + b, 0), 0);
        if (m3 > 0) return { yil: +y, m3 };
      }
    }
    return null;
  }

  // Tesiste hangi araç çalışır: { gaz, elektrik, ges } → araç adları ve eksikler
  function baglanti(t, G, etut) {
    const gaz = sonYil(G, (t.gaz || []).filter(g => g.kullanim !== 'mutfak').map(g => g.abone));
    const e = t.elektrik || {};
    const b = e.etut && etut && etut.binalar.find(x => x.id === e.etut);
    const yil = b && Object.keys(b.yillar).sort().pop();
    const kwh = e.yillik_kwh || (b ? b.yillar[yil].elek_kwh : null);
    const ges = t.ges && t.ges.kwp ? t.ges : null;
    const eksik = [];
    if (!gaz) eksik.push('doğalgaz');
    if (!kwh) eksik.push('yıllık elektrik');
    if (!ges) eksik.push('GES gücü');
    return { gaz, kwh, kwhYil: e.yillik_kwh ? null : yil, ges, isi: !!gaz, mikro: !!(kwh && ges), eksik };
  }

  // Formdan gelen tesisi listeye ekler; hata metinleri döner
  function ekle(liste, f) {
    const hata = [], id = kimlik(f.kisa || f.ad);
    if (!f.ad.trim()) hata.push('Tesis adı boş.');
    if (!f.ilce) hata.push('İlçe seçilmedi.');
    if (!id) hata.push('Kısa ad harf ya da rakam içermeli.');
    if (liste.tesisler.some(t => t.id === id)) hata.push('Bu kısa adla bir tesis zaten var.');
    if (!f.gaz.length && !(f.kwh && f.kwp)) hata.push('En az bir doğalgaz aboneliği ya da yıllık elektrikle birlikte GES gücü gerekli.');
    for (const [ad, v] of [['Yıllık elektrik', f.kwh], ['GES gücü', f.kwp], ['Batarya', f.batarya]])
      if (v != null && !(v > 0)) hata.push(`${ad} sıfırdan büyük bir sayı olmalı.`);
    if (f.kwp && !f.kwh) hata.push('GES hesabı için yıllık elektrik tüketimi de gerekli.');
    if (f.batarya && !f.kwp) hata.push('Batarya yazıldıysa GES gücü de yazılmalı.');
    if (hata.length) return { hata };
    const t = { id, ad: f.ad.trim(), kisa: (f.kisa || f.ad).trim(), ilce: f.ilce };
    if (f.gaz.length) t.gaz = f.gaz;
    if (f.kwh) t.elektrik = { yillik_kwh: f.kwh, profil: [[f.profil || 'MediumOffice', 1]] };
    if (f.kwp) t.ges = { kwp: f.kwp, batarya_kwh: f.batarya || 0, batarya_kw: Math.round((f.batarya || 0) / 2) };
    return { hata, tesis: t, yeni: { ...liste, tesisler: [...liste.tesisler, t] } };
  }

  const hesap = { kimlik, oku, sonYil, baglanti, ekle };
  if (typeof document === 'undefined') return hesap;

  let L = null, G = null, E = null, taslak = null;
  const al = async ad => { const r = await fetch(`../data/${ad}.json`, { cache: 'no-cache' }); if (!r.ok) throw new Error(ad); return r.json(); };

  async function ciz(el) {
    el.innerHTML = '<section class="panel"><p class="iskelet">Tesis listesi yükleniyor…</p></section>';
    try { if (!L) [L, G, E] = await Promise.all([al('lab_tesisler'), al('dogalgaz'), al('etut')]); }
    catch (e) { el.innerHTML = '<section class="panel"><h2>Tesisler ve veriler</h2><div class="not">Tesis listesi okunamadı. Sayfayı yenileyin; sürerse data/lab_tesisler.json dosyasının yazımı bozulmuş olabilir.</div></section>'; return; }
    sayfa(el);
  }

  function sayfa(el) {
    const D = taslak || L;
    const B = D.tesisler.map(t => [t, baglanti(t, G, E)]);
    const nokta = v => `<span class="nokta ${v ? 'ok' : ''}"${v ? '' : ' style="background:var(--gri)"'}></span>${v ? 'Hesaplanır' : 'Veri eksik'}`;
    const satir = ([t, b]) => `<tr><td>${esc(t.kisa)}${taslak && !L.tesisler.includes(t) ? ' <span class="rozet uyari">yüklenmedi</span>' : ''}</td>
      <td>${b.gaz ? `${sayi(b.gaz.m3)} <span class="kucuk">(${b.gaz.yil})</span>` : '–'}</td>
      <td>${b.kwh ? `${sayi(b.kwh / 1000)}${b.kwhYil ? ` <span class="kucuk">(${b.kwhYil})</span>` : ''}` : '–'}</td>
      <td>${b.ges ? sayi(b.ges.kwp) : '–'}</td><td>${nokta(b.isi)}</td><td>${nokta(b.mikro)}</td><td class="metin">${b.eksik.length ? esc(b.eksik.join(', ')) : 'yok'}</td></tr>`;
    const bagli = new Set(D.tesisler.flatMap(t => (t.gaz || []).map(g => g.abone)));
    const bos = G.aboneler.filter(a => !bagli.has(a.id) && a.durum !== 'kapali' && !/gizli/i.test(`${a.ad} ${a.bina || ''}`))
      .map(a => ({ ...a, son: sonYil(G, [a.id]) })).filter(a => a.son && a.son.yil >= G.son_donem.yil - 1).sort((a, b) => b.son.m3 - a.son.m3);   // eskiden kalan, artık tüketmeyen abonelik listelenmez
    const ilceler = [...new Set(G.aboneler.map(a => a.ilce))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'tr'));
    const say = k => B.filter(([, b]) => b[k]).length;
    el.innerHTML = `
      <section class="panel"><h2>Tesisler ve veriler</h2>
        <p class="aciklama">Laboratuvar araçları hangi binayı hesaplayacağını bu listeden öğrenir. Bir tesis eklenince referans çizgisi, kuyu boyutlandırma,
          iklim etkisi ve jeotermal kıyası o bina için de hesaplanır; yıllık elektriği ve GES gücü varsa GES ve batarya hesabına da girer.</p>
        <div class="olcum-seridi" style="--sutun: 3">
          <div><div class="et">Listedeki tesis</div><div class="dg">${D.tesisler.length}</div><div class="al">${bos.length} doğalgaz aboneliği daha eklenebilir</div></div>
          <div><div class="et">Isı hesapları</div><div class="dg">${say('isi')} <small>tesis</small></div><div class="al">Aylık doğalgaz verisi bağlı</div></div>
          <div><div class="et">GES ve batarya</div><div class="dg">${say('mikro')} <small>tesis</small></div><div class="al">Yıllık elektrik ve GES gücü bağlı</div></div>
        </div>
      </section>
      <section class="panel"><h3>Hangi tesiste ne bağlı?</h3>
        <div class="kaydir"><table><thead><tr><th>Tesis</th><th>Doğalgaz (m³)</th><th>Elektrik (MWh)</th><th>GES (kWp)</th><th>Isı hesapları</th><th>GES ve batarya</th><th style="text-align:left">Eksik veri</th></tr></thead>
          <tbody>${B.map(satir).join('')}</tbody></table></div>
        <p class="kucuk">Doğalgaz sütunu ısı amaçlı tüketimdir, mutfak gazı katılmaz. Elektrik, enerji etüdü raporlarındaki son yıldır. PTF ve tüketim tahmini tesise değil
          belediye ve il toplamlarına dayanır; açık kaynak radarı veri kullanmaz.</p>
      </section>
      <section class="panel"><details${taslak ? ' open' : ''}><summary>Tesis ekle</summary>
        ${taslak ? `<div class="not"><b>${esc(taslak.tesisler[taslak.tesisler.length - 1].kisa)}</b> eklendi, henüz yayında değil. Üç adım kaldı:
            <ol><li>Dosyayı indirin. Adı lab_tesisler.json kalmalı; bilgisayar adın sonuna (1) eklerse silin.</li>
              <li><a href="${YUKLE}" target="_blank" rel="noopener">GitHub yükleme sayfasını</a> açın, dosyayı sürükleyip "Commit changes" düğmesine basın.</li>
              <li>Hesaplar kendiliğinden başlar; sonuçlar yarım saat içinde araçlarda görünür.</li></ol></div>
          <div class="secimler" style="margin-top:12px"><button type="button" class="dugme" id="ltIndir" aria-pressed="true">Dosyayı indir</button><button type="button" class="dugme" id="ltVazgec">Vazgeç</button></div>`
    : `<form id="ltForm" class="lt-form" novalidate>
          <p class="kucuk">Dosya herkese açıktır. Abone numarası, adres, kişi adı ve tutar yazmayın.</p>
          <div class="lt-alanlar">
            <label>Tesis adı<input name="ad" maxlength="80" autocomplete="off"></label>
            <label>Kısa ad<input name="kisa" maxlength="24" autocomplete="off"></label>
            <label>İlçe<select name="ilce"><option value="">Seçin</option>${ilceler.map(i => `<option>${esc(i)}</option>`).join('')}</select></label>
          </div>
          <fieldset><legend>Doğalgaz abonelikleri</legend>
            <input type="search" name="ara" placeholder="Bina ya da ilçe ara" aria-label="Abonelik ara">
            <div class="lt-liste">${bos.map(a => `<div class="lt-abone" data-ara="${esc(`${a.bina || ''} ${a.ad} ${a.ilce}`.toLocaleLowerCase('tr'))}">
              <label><input type="checkbox" value="${esc(a.id)}"> <span>${esc(a.bina || a.ad)} <span class="kucuk">${esc(a.ilce)}, ${sayi(a.son.m3)} m³ (${a.son.yil})</span></span></label>
              <select aria-label="Kullanım">${Object.entries(KULLANIM).map(([k, v]) => `<option value="${k}"${k === 'karma' ? ' selected' : ''}>${v}</option>`).join('')}</select></div>`).join('')}</div>
          </fieldset>
          <fieldset><legend>GES ve batarya hesabı için (isteğe bağlı)</legend>
            <div class="lt-alanlar">
              <label>Yıllık elektrik (kWh)<input name="kwh" inputmode="decimal" autocomplete="off"></label>
              <label>Günlük kullanım şekli<select name="profil"><option value="MediumOffice">İdari bina</option><option value="Hospital">Hastane, bakım</option><option value="SmallHotel">Konaklama</option><option value="SecondarySchool">Okul, kurs</option><option value="Supermarket">Market tipi soğutma</option><option value="Duz">Gün boyu sabit</option></select></label>
              <label>GES gücü (kWp)<input name="kwp" inputmode="decimal" autocomplete="off"></label>
              <label>Batarya (kWh)<input name="batarya" inputmode="decimal" autocomplete="off"></label>
            </div>
            <p class="kucuk">Yıllık elektrik yazarsanız herkese açık olur; yayımlanması uygun değilse boş bırakın.</p></fieldset>
          <div id="ltHata" role="alert"></div>
          <button type="submit" class="dugme" aria-pressed="true">Listeye ekle</button></form>`}
      </details></section>`;
    bagla(el);
  }

  function bagla(el) {
    const q = s => el.querySelector(s);
    if (!el.querySelector) return;
    const form = q('#ltForm');
    if (form) {
      form.ara.addEventListener('input', () => { const a = form.ara.value.toLocaleLowerCase('tr').trim(); form.querySelectorAll('.lt-abone').forEach(d => { d.hidden = !!a && !d.dataset.ara.includes(a) && !d.querySelector('input').checked; }); });
      form.addEventListener('submit', e => {
        e.preventDefault();
        const gaz = [...form.querySelectorAll('.lt-abone')].filter(d => d.querySelector('input').checked).map(d => {
          const a = G.aboneler.find(x => x.id === d.querySelector('input').value);
          return { abone: a.id, ad: a.bina || a.ad, kullanim: d.querySelector('select').value };
        });
        const r = ekle(L, { ad: form.ad.value, kisa: form.kisa.value, ilce: form.ilce.value, gaz, kwh: oku(form.kwh.value), profil: form.profil.value, kwp: oku(form.kwp.value), batarya: oku(form.batarya.value) });
        if (r.hata.length) { q('#ltHata').innerHTML = `<div class="not" style="border-color:var(--hata);margin-bottom:12px">${r.hata.map(esc).join('<br>')}</div>`; return; }
        taslak = r.yeni; sayfa(el);
      });
      return;
    }
    q('#ltVazgec') && q('#ltVazgec').addEventListener('click', () => { taslak = null; sayfa(el); });
    q('#ltIndir') && q('#ltIndir').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(taslak, null, 1) + '\n'], { type: 'application/json' }));
      a.download = 'lab_tesisler.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }

  return Object.assign({ ciz }, hesap);
});
