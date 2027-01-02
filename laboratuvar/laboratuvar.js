/* Laboratuvar sayfası: araç listesi ve seçili aracın çizimi.
 * Her araç kendi dosyasındadır ve yüklenince window.LabAraclari[kimlik] = { ciz(el) } kaydını yapar.
 * Dosyalar aşağıdaki listeden sayfa açılınca yüklenir; dosyası olmayan araç "Sırada" görünür.
 * Bu yüzden yeni araç eklemek için bu dosyaya dokunmak gerekmez: listede adı duruyorsa dosyayı eklemek yeter
 * (her araç ayrı PR'da gelirken aynı satırlarda çakışma çıkmasın diye; 1.1.2027). */
(function () {
  'use strict';
  const ARACLAR = [
    { id: 'tesisler', dosya: 'tesisler.js', ad: 'Tesisler ve veriler', alt: 'Araçların kullandığı tesisler; yeni tesis buradan eklenir' },
    { id: 'referans', dosya: 'referans-cizgisi.js', ad: 'Enerji referans çizgisi', alt: 'Havaya göre düzeltilmiş referans ve tasarruf doğrulama (opendsm)' },
    { id: 'iklim', dosya: 'iklim-gostergeleri.js', ad: 'İzmir iklim göstergeleri', alt: 'Derece-gün, sıcak gün, tropik gece eğilimleri (xclim)' },
    { id: 'ghetool', dosya: 'kuyu-boyutlandirma.js', ad: 'Isı pompası kuyu boyutlandırma', alt: 'Toprak kaynaklı ısı pompası sondaj boyu (GHEtool)' },
    { id: 'geophires', dosya: 'jeotermal.js', ad: 'Jeotermal ön fizibilite', alt: 'Jeotermal ısıtmada kuyu, ısı ve birim maliyet (GEOPHIRES-X)' },
    { id: 'reopt', dosya: 'mikro-sebeke.js', ad: 'GES ve batarya boyutlandırma', alt: 'En düşük maliyetli GES + depolama (REopt.jl)' },
    { id: 'tahmin', dosya: 'tahmin.js', ad: 'PTF ve tüketim tahmini', alt: 'Birkaç gün ve ay ileri istatistiksel tahmin (statsforecast)' },
    { id: 'radar', dosya: 'acik-kaynak-radari.js', ad: 'Açık kaynak radarı', alt: 'Enerji ve iklim alanındaki açık kaynak projeler (open-sustainable-technology)' },
  ];
  const kutu = document.getElementById('labAraclar');
  const alan = document.getElementById('labArac');
  let secili = null;

  const kayit = id => (window.LabAraclari || {})[id];

  function yukle(a) {
    if (kayit(a.id)) return Promise.resolve(true);
    return new Promise(coz => {
      const s = document.createElement('script');
      s.src = a.dosya;
      s.onload = () => coz(!!kayit(a.id));
      s.onerror = () => coz(false);
      document.head.appendChild(s);
    });
  }

  function ciz() {
    kutu.innerHTML = ARACLAR.map(a => {
      const etkin = !!kayit(a.id);
      const ic = `<b>${a.ad}</b><span>${a.alt}</span><span class="durum${etkin ? ' aktif' : ''}">${etkin ? 'Çalışıyor' : 'Sırada, henüz yok'}</span>`;
      return etkin
        ? `<button type="button" class="arac${secili === a.id ? ' secili' : ''}" data-arac="${a.id}" aria-pressed="${secili === a.id}">${ic}</button>`
        : `<div class="arac">${ic}</div>`;
    }).join('');
    kutu.querySelectorAll('[data-arac]').forEach(b => b.addEventListener('click', () => ac(b.dataset.arac)));
  }

  function ac(id) {
    secili = id;
    ciz();
    alan.innerHTML = '';
    const arac = kayit(id);
    if (arac) arac.ciz(alan);
    try { history.replaceState(null, '', '#' + id); } catch (e) {}
  }

  ciz();   // dosyalar yüklenirken liste görünsün
  Promise.all(ARACLAR.map(yukle)).then(() => {
    const ilk = (location.hash || '').slice(1);
    ac(kayit(ilk) ? ilk : 'tesisler');
  });
})();
