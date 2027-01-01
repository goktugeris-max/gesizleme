/* Laboratuvar sayfası: araç listesi ve seçili aracın çizimi.
 * Yeni araç = ARACLAR'a satır + aynı kimlikle window.LabAraclari[kimlik] = { ciz(el) } tanımlayan bir dosya. */
(function () {
  'use strict';
  const ARACLAR = [
    { id: 'referans', ad: 'Enerji referans çizgisi', alt: 'Havaya göre düzeltilmiş referans ve tasarruf doğrulama (opendsm)', durum: 'aktif' },
    { id: 'ghetool', ad: 'Isı pompası kuyu boyutlandırma', alt: 'Toprak kaynaklı ısı pompası sondaj alanı (GHEtool)', durum: 'sirada' },
    { id: 'reopt', ad: 'Mikro şebeke fizibilitesi', alt: 'GES + depolama boyut ve maliyet iyileştirme (REopt.jl)', durum: 'sirada' },
    { id: 'geophires', ad: 'Jeotermal kaynak ekonomisi', alt: 'Jeotermal ısı/elektrik üretim maliyeti (GEOPHIRES-X)', durum: 'sirada' },
    { id: 'iklim', ad: 'Kent karbon envanteri ve iklim göstergeleri', alt: 'GPC envanteri ve iklim indisleri (CityCatalyst, xclim)', durum: 'sirada' },
  ];
  const kutu = document.getElementById('labAraclar');
  const alan = document.getElementById('labArac');
  let secili = null;

  function ciz() {
    kutu.innerHTML = ARACLAR.map(a => {
      const etkin = a.durum === 'aktif';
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
    const arac = (window.LabAraclari || {})[id];
    alan.innerHTML = '';
    if (arac) arac.ciz(alan);
    try { history.replaceState(null, '', '#' + id); } catch (e) {}
  }

  ciz();
  const ilk = (location.hash || '').slice(1);
  ac(ARACLAR.some(a => a.id === ilk && a.durum === 'aktif') ? ilk : 'referans');
})();
