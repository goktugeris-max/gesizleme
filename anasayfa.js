/* Ana sayfa (Özet) vitrini (19.12.2026, kullanıcı isteği: "daha şık, teknik açıdan güçlü, yapımızı iyi gösteren bir ana sayfa").
 * Bu dosya Özet sekmesinde üç şeyi çizer; modül kartlarının içini modüller kendisi doldurur (Dash.ozetKaydet):
 *   1) #ozetDamga  — üst bilgide veri tazeliği (son canlı veri, son GES ayı)
 *   2) #ozetGirisKap — Özet'ten tek seferde yönetici girişi (Elektrik/ISO/iştirak parolası, oturumda 'elp'); doğru parola
 *      oturuma yazılır ve sayfa yenilenir, böylece tüm şifreli modüller kartlarını doldurur. Parola hiçbir yere gönderilmez:
 *      doğrulama Elektrik şifreli dosyasını tarayıcıda açarak yapılır (SifreliVeri).
 *   3) #ozetYapi — "Sistem yapısı": veri kaynakları (tazelik ve durum), toplama/şifreleme/yayın katmanı, panel modülleri.
 * Kaynak ve iş listeleri aşağıda elle tutulur: yeni veri kaynağı, zamanlanmış iş (.github/workflows) ya da modül eklenince
 * KAYNAKLAR / ISLER / MODULLER güncellenir. Yeni veri çekmez; yalnız sayfanın zaten yüklediği verilere ve hava.json'un
 * guncelleme alanına bakar.
 */
(function () {
  'use strict';
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const parolaVar = () => { try { return !!sessionStorage.getItem('elp'); } catch (e) { return false; } };
  const RENK = { iyi: '#10b981', hata: '#ef4444', bekle: '#f59e0b', notr: '#94a3b8' };
  const nokta = (r) => `<span class="inline-block w-2 h-2 rounded-full shrink-0 mt-1.5" style="background:${r}"></span>`;
  const donem = (sd) => (sd && sd.ay ? `${AY[sd.ay - 1]} ${sd.yil}` : null);
  const gun = (t) => { const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}.${m[2]}.${m[1]}` : null; };
  function zaman(iso) {
    const d = new Date(iso); if (!iso || isNaN(d)) return null;
    const saat = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `bugün ${saat}` : `${d.toLocaleDateString('tr-TR')} ${saat}`;
  }

  // hava.json yalnız Verim Analizi açılınca yüklenir; tazelik için bir kez okunur (18 KB)
  let hava = null, havaIstendi = false;
  function havaYukle() {
    if (havaIstendi) return; havaIstendi = true;
    fetch('data/hava.json').then((r) => (r.ok ? r.json() : null)).then((d) => { hava = d && d.guncelleme ? d.guncelleme : null; ciz(); }).catch(() => {});
  }

  const canliKaynak = (ad) => { const k = window.CANLI && CANLI.kaynaklar && CANLI.kaynaklar[ad]; return k || null; };
  function canliDurum(ad) {
    const k = canliKaynak(ad);
    if (!k) return { renk: RENK.notr, sag: 'veri yok' };
    if (k.ok === false) return { renk: RENK.hata, sag: 'son toplamada hata' };
    const t = zaman(k.gunluk ? k.zaman : window.CANLI.guncelleme);
    return { renk: RENK.iyi, sag: `${k.adet != null ? k.adet + ' santral' : 'çalışıyor'}${t ? '<br>' + t : ''}` };
  }
  const sabit = (sag) => () => ({ renk: RENK.notr, sag });
  const sifreliD = () => ({ renk: parolaVar() ? RENK.iyi : RENK.notr, sag: `<span class="inline-flex items-center gap-1"><i data-lucide="${parolaVar() ? 'lock-open' : 'lock'}" class="w-3 h-3"></i>şifreli</span>` });

  // Veri kaynakları: grup → satırlar. tur: kısa açıklama + sıklık; durum(): nokta rengi ve sağdaki tazelik metni.
  const KAYNAKLAR = [
    { grup: 'Saha ve sayaç', satir: [
      { ad: 'SMA ennexOS', tur: 'İnverter portalı, gündüz saatlik', oto: true, durum: () => canliDurum('SMA') },
      { ad: 'GoodWe SEMS', tur: 'İnverter portalı, gündüz saatlik', oto: true, durum: () => canliDurum('GoodWe') },
      { ad: 'Huawei FusionSolar', tur: 'İnverter portalı, günde bir', durum: () => canliDurum('Huawei') },
      { ad: 'GDZ Elektrik ARİL OSOS', tur: 'Sayaç, saatlik tüketim, elle yükleme', sifreli: true, durum: sifreliD },
    ] },
    { grup: 'Açık veri servisleri', satir: [
      { ad: 'EPİAŞ piyasa takas fiyatı', tur: 'Gün öncesi piyasası, her gün', oto: true,
        durum: () => { const g = window.Ptf && Ptf.guncelleme ? gun(Ptf.guncelleme()) : null; return { renk: g ? RENK.iyi : RENK.notr, sag: g || 'yükleniyor' }; } },
      { ad: 'EPİAŞ İzmir il tüketimi', tur: 'Abone grubu bazında, her hafta', oto: true,
        durum: () => { const d = window.Izmir && Izmir.sonDonem ? donem(Izmir.sonDonem()) : null; return { renk: d ? RENK.iyi : RENK.notr, sag: d ? `son dönem<br>${d}` : 'yükleniyor' }; } },
      { ad: 'Open-Meteo', tur: 'Işınım ve sıcaklık, ayda bir', oto: true, durum: () => { const g = gun(hava); return { renk: g ? RENK.iyi : RENK.notr, sag: g || '—' }; } },
      { ad: 'İzBB Açık Veri Portalı', tur: 'İlçe sınırları, CC BY 4.0', durum: sabit('sabit katman') },
    ] },
    { grup: 'Kurum kayıtları', satir: [
      { ad: 'GES aylık üretim', tur: 'Excel ve Veri Girişi',
        durum: () => { const p = window.Dash && Dash.perf && Dash.perf(), d = p && donem(p.son_donem); return { renk: d ? RENK.iyi : RENK.notr, sag: d ? `son ay<br>${d}` : 'yükleniyor' }; } },
      { ad: 'Elektrik faturaları', tur: 'Dağıtım şirketi aylık dosyası', sifreli: true, durum: sifreliD },
      { ad: 'Doğalgaz tüketimi', tur: 'Abone bazında, aylık', durum: sabit('aylık') },
      { ad: 'ISO 50001 EnYS kayıtları', tur: 'AASSM, Buz Sporları, Buca SYK', sifreli: true, durum: sifreliD },
      { ad: 'İştirak teknik incelemeleri', tur: 'Enerji Verimliliği Misyon Ekibi', sifreli: true, durum: sifreliD },
      { ad: 'Su ve enerji kaynakları raporu', tur: 'Kurumsal rapor, altı aylık', durum: sabit('altı aylık') },
    ] },
  ];
  // Toplama, şifreleme, saklama ve yayın katmanı
  const ISLER = [
    { ikon: 'timer', ad: 'Zamanlanmış işler (GitHub Actions)', metin: 'GES veri çekme gündüz saatlik, piyasa fiyatı her gün 14.10, il tüketimi her pazartesi, hava verisi ayda bir. Android ve Windows paketleri istendiğinde üretilir.' },
    { ikon: 'terminal', ad: 'Toplayıcılar', metin: 'Python betikleri portal ve servis verisini data/ klasörüne JSON olarak yazar. Bir portal hata verirse o portalın son sağlam verisi korunur.' },
    { ikon: 'shield-check', ad: 'Şifreleme', metin: 'Hassas veri AES-GCM 256 bit ile şifrelenir, anahtar paroladan PBKDF2 ile türetilir. Parola sunucuya gitmez; çözme tarayıcıda yapılır.' },
    { ikon: 'database', ad: 'Supabase', metin: 'Veri Girişi ve ortak eylem takibi. Rol tabanlı satır yetkisi ve değişiklik geçmişi; şifreli dosyalar burada da yayınlanabilir.' },
    { ikon: 'globe', ad: 'Yayın', metin: 'Sunucusuz statik site (GitHub Pages). Her onaylı değişiklik birkaç dakikada yayına çıkar; Android ve Windows uygulaması aynı siteyi açar.' },
  ];
  const ZAMANLANMIS = 4;   // .github/workflows içinde cron'lu iş: veri-cek, ptf-cek, epias-il-cek, hava-cek
  const MODULLER = [
    { ad: 'Güneş enerjisi', href: '#genel', ikon: 'sun' },
    { ad: 'Elektrik', href: '#elektrik', ikon: 'plug-zap', kilit: 'elektrik' },
    { ad: 'Doğalgaz', href: '#dogalgaz', ikon: 'flame' },
    { ad: 'Su ve akaryakıt', href: '#kaynak', ikon: 'droplets' },
    { ad: 'ISO 50001', href: '#iso', ikon: 'award', kilit: 'iso' },
    { ad: 'İştirak incelemeleri', href: '#inceleme', ikon: 'factory', kilit: 'inceleme' },
    { ad: 'Karbon ve iklim', href: '#karbon', ikon: 'leaf' },
  ];

  // Giriş cümlesi: paneli tanıtır, sayıları veriden alır (sayıdan sonra ek yok)
  function girisCumleCiz() {
    const el = document.getElementById('ozetCumle'); if (!el) return;
    const p = window.Dash && Dash.perf && Dash.perf(), I = window.IstInceleme, D = I && I.veri ? I.veri() : null;
    const ges = p ? `${p.santraller.length} çatı güneş santrali` : 'çatı güneş santralleri';
    const ist = D ? `iştirak şirketlerinin incelenen ${D.tesisler.filter((t) => !planMi(t)).length} tesisi` : 'iştirak tesislerindeki enerji incelemeleri';
    el.textContent = `Belediyenin elektrik, doğalgaz, su ve akaryakıt tüketimi, ${ges}, ISO 50001 kapsamındaki 3 tesis ve ${ist} bu panelde tek yerden izlenir. `
      + 'Canlı üretim saatlik, piyasa verisi her gün, tüketim kayıtları her ay güncellenir.';
  }

  function damgaCiz() {
    const el = document.getElementById('ozetDamga'); if (!el) return;
    const p = window.Dash && Dash.perf && Dash.perf(), t = window.CANLI && zaman(CANLI.guncelleme), d = p && donem(p.son_donem);
    el.innerHTML = [t ? `<span>Son canlı veri: <b class="font-semibold text-slate-300">${esc(t)}</b></span>` : '',
      d ? `<span>GES aylık verisi: <b class="font-semibold text-slate-300">${esc(d)}</b></span>` : ''].join('');
  }

  // ---------- Özet'ten yönetici girişi ----------
  let girisAcik = false, girisHata = '';
  function girisCiz() {
    const el = document.getElementById('ozetGirisKap'); if (!el) return;
    if (parolaVar()) { el.innerHTML = '<span class="text-[11px] text-slate-500 inline-flex items-center gap-1.5 px-1"><i data-lucide="lock-open" class="w-3.5 h-3.5"></i>Şifreli modüller açık</span>'; }
    else if (!girisAcik) {
      el.innerHTML = '<button type="button" onclick="AnaSayfa.girisAc()" class="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-700 text-slate-300 hover:text-white flex items-center gap-1.5"><i data-lucide="lock" class="w-3.5 h-3.5"></i> Yönetici girişi</button>';
    } else {
      // Özet her veri yüklemesinde yeniden çizilir; açık form aynı hatayla zaten duruyorsa dokunma (yazılan parola silinmesin)
      const acikForm = document.getElementById('ozetGiris');
      if (acikForm && el.contains(acikForm) && acikForm.dataset.hata === girisHata) return;
      el.innerHTML = `<form id="ozetGiris" class="flex flex-wrap items-center gap-2">
        <input id="ozetParola" type="password" autocomplete="current-password" aria-label="Yönetici parolası" placeholder="Parola" class="bg-slate-900 border border-slate-600 rounded-lg px-2.5 py-1.5 text-xs w-40" />
        <button class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-900">Aç</button>
        <button type="button" onclick="AnaSayfa.girisKapat()" class="px-2 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white">Vazgeç</button>
        <span class="w-full text-[11px] ${girisHata ? 'text-rose-400' : 'text-slate-500'}">${esc(girisHata || 'Elektrik, ISO 50001 ve iştirak verileri aynı parolayla açılır; sayfa yenilenir.')}</span></form>`;
      const f = document.getElementById('ozetGiris'), inp = document.getElementById('ozetParola');
      f.dataset.hata = girisHata;
      if (inp) inp.focus();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const p = inp.value; if (!p) return;
        girisHata = 'Denetleniyor…'; const not = f.querySelector('span'); if (not) { not.textContent = girisHata; not.className = 'w-full text-[11px] text-slate-500'; }
        try {
          if (!window.SifreliVeri) throw new Error('okuyucu yok');
          await SifreliVeri.coz('elektrik', 'data/elektrik.enc.json', p);
          try { sessionStorage.setItem('elp', p); } catch (e) { /* özel pencere */ }
          if (window.VeriDB && VeriDB.tekGiris) { try { await VeriDB.tekGiris(p); } catch (e) { /* tek giriş isteğe bağlı */ } }
          location.reload();
        } catch (e) { girisHata = 'Parola yanlış ya da şifreli veri açılamadı.'; girisCiz(); }
      };
    }
    if (window.lucide) lucide.createIcons();
  }

  // ---------- Sistem yapısı ----------
  function yapiCiz() {
    const el = document.getElementById('ozetYapi'); if (!el) return;
    havaYukle();
    const tum = KAYNAKLAR.flatMap((g) => g.satir), p = window.Dash && Dash.perf && Dash.perf();
    const canliSay = window.CANLI && Array.isArray(CANLI.santraller) ? CANLI.santraller.length : null;
    const hucre = (baslik, deger, alt) => `<div class="glass-card p-4"><div class="text-xs text-slate-400 font-medium">${baslik}</div><div class="text-2xl font-semibold text-white mt-1.5 leading-none tabular-nums">${deger}</div><div class="text-[11px] text-slate-500 mt-2">${alt}</div></div>`;
    const sayac = [
      hucre('Veri kaynağı', tum.length, `${tum.filter((k) => k.oto).length} tanesi otomatik çekiliyor`),
      hucre('Zamanlanmış iş', ZAMANLANMIS, 'Saatlik, günlük, haftalık ve aylık'),
      hucre('İzlenen santral', p ? p.santraller.length : '—', canliSay != null ? `Canlı izlenen ${canliSay}` : 'Canlı veri yükleniyor'),
      hucre('Şifreli veri seti', tum.filter((k) => k.sifreli).length, 'Parola olmadan açılmaz'),
    ].join('');

    const baslik = (no, ad) => `<div class="flex items-center gap-2 text-sm font-semibold text-white"><span class="yapi-no">${no}</span>${ad}</div>`;
    const kaynakHtml = KAYNAKLAR.map((g) => `<div class="mt-4"><div class="text-[11px] text-slate-500 mb-1">${g.grup}</div>
      ${g.satir.map((k) => { const d = k.durum(); return `<div class="yapi-satir">${nokta(d.renk)}<div class="min-w-0 flex-1"><div class="text-xs font-semibold text-slate-100">${esc(k.ad)}</div><div class="text-[11px] text-slate-500">${esc(k.tur)}</div></div><div class="text-[11px] text-slate-400 text-right whitespace-nowrap leading-snug">${d.sag}</div></div>`; }).join('')}</div>`).join('');
    const isHtml = ISLER.map((x) => `<div class="yapi-satir"><i data-lucide="${x.ikon}" class="w-4 h-4 text-slate-400 shrink-0 mt-0.5"></i><div class="min-w-0"><div class="text-xs font-semibold text-slate-100">${x.ad}</div><div class="text-[11px] text-slate-400 mt-0.5 leading-relaxed">${x.metin}</div></div></div>`).join('');
    const modHtml = MODULLER.map((m) => {
      const acik = !m.kilit || (window.Dash && Dash.modulAcik && Dash.modulAcik(m.kilit));
      return `<a href="${m.href}" class="yapi-satir yapi-baglanti"><i data-lucide="${m.ikon}" class="w-4 h-4 text-slate-400 shrink-0 mt-0.5"></i><div class="min-w-0 flex-1 text-xs font-semibold text-slate-100">${m.ad}</div><span class="text-[11px] ${acik ? 'text-slate-500' : 'text-slate-400'} inline-flex items-center gap-1 whitespace-nowrap">${m.kilit ? `<i data-lucide="${acik ? 'lock-open' : 'lock'}" class="w-3 h-3"></i>${acik ? 'açık' : 'giriş gerekir'}` : 'açık'}</span></a>`;
    }).join('');

    el.innerHTML = `<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 class="text-lg font-semibold text-white flex items-center gap-2"><i data-lucide="network" class="w-4 h-4 text-slate-400"></i>Sistem yapısı</h3>
        <span class="text-[11px] text-slate-500">Veri kaynaktan ekrana nasıl geliyor; noktalar kaynağın şu anki durumunu gösterir.</span></div>
      <div class="olcum-seridi grid grid-cols-2 lg:grid-cols-4">${sayac}</div>
      <div class="glass-card yapi-akis grid grid-cols-1 lg:grid-cols-3">
        <div class="yapi-sutun">${baslik(1, 'Veri kaynakları')}${kaynakHtml}</div>
        <div class="yapi-sutun">${baslik(2, 'Toplama, şifreleme ve yayın')}<div class="mt-4">${isHtml}</div></div>
        <div class="yapi-sutun">${baslik(3, 'Panel modülleri')}<div class="mt-4">${modHtml}</div>
          <p class="text-[11px] text-slate-500 mt-4 leading-relaxed">Her modül kendi verisini tarayıcıda hesaplar; elle girilmiş özet rakam yoktur. Şifreli modüller yönetici parolasıyla açılır.</p></div>
      </div>
      <div class="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">${[['iyi', 'Güncel ya da açık'], ['hata', 'Son toplamada hata'], ['notr', 'Bekleniyor, sabit ya da kilitli']].map(([k, t]) => `<span class="inline-flex items-center gap-1.5"><span class="inline-block w-2 h-2 rounded-full" style="background:${RENK[k]}"></span>${t}</span>`).join('')}</div>`;
  }

  // ---------- İştirak incelemeleri özeti (Özet kutusu + dikkat listesi) ----------
  // Veri ve saf hesaplar istirak-inceleme.js'ten (IstInceleme.veri/ozet). Yapılan ve PLANLANAN incelemeler ayrı sayılır;
  // planlananlar önlem toplamlarına girmez. Planlanan sayılan: tesiste durum / inceleme_durumu "planlanan" (büyük-küçük harf
  // fark etmez) ya da planlanan: true; ek noktalarda (noktalar[]) tur ya da durum "planlanan".
  const planMi = (x) => !!x && (x.planlanan === true || [x.durum, x.inceleme_durumu, x.tur].some((v) => /^planlan/i.test(String(v || '').trim())));
  function inceleme() {
    const I = window.IstInceleme;
    if (!window.Dash || !Dash.ozetKaydet || !I || !I.veri) return;
    const D = I.veri();
    if (!D) {
      if (I.yuklemeDurumu && I.yuklemeDurumu() === 'yok') Dash.ozetKaydet('inceleme', { kart: '<p class="text-xs text-slate-500 mt-1">İnceleme verisi henüz yayında değil.</p>', uyarilar: [] });
      return;   // parola yoksa kutudaki "Yönetici girişi gerekir" yazısı kalır
    }
    const yapilan = D.tesisler.filter((t) => !planMi(t));
    const plan = D.tesisler.filter(planMi).concat((D.noktalar || []).filter(planMi));
    const oz = I.ozet(Object.assign({}, D, { tesisler: yapilan }), I.takipVeri(), 'hepsi'), t = oz.top, sirketSay = oz.sirketler.filter((x) => x.tesis).length;
    const acik = oz.tesisler.flatMap(({ t: x, o }) => o.acikYuksek.map((on) => ({ x, on })));
    const acikRenk = acik.length ? 'text-amber-300' : 'text-emerald-400';
    Dash.ozetKaydet('inceleme', {
      kutu: { deger: String(t.tesis), birim: 'tesis incelendi', alt: `${sirketSay} iştirak şirketi, ${t.onlem} önlem önerildi. Açık yüksek öncelikli önlem <b class="${acikRenk}">${acik.length}</b>${plan.length ? `; planlanan inceleme ${plan.length}` : ''}${I.geciciMi && I.geciciMi() ? ' (dosyadan açıldı)' : ''}` },
      uyarilar: acik.slice(0, 3).map(({ x, on }) => ({ modul: 'İştirak incelemeleri', etiket: 'Yüksek öncelikli önlem', metin: `${x.kisa || x.ad}: ${on.metin}`, renk: 'text-amber-300', href: '#inceleme', puan: 22 })),
    });
  }

  let bekleyen = null;
  function ciz() {   // modüller sık çağırır; tek kareye toplanır
    if (bekleyen) return;
    bekleyen = setTimeout(() => {
      bekleyen = null;
      girisCumleCiz(); damgaCiz(); yapiCiz();
      if (window.lucide) lucide.createIcons();
    }, 30);
  }

  window.AnaSayfa = {
    ciz, inceleme,
    girisAc() { girisAcik = true; girisHata = ''; girisCiz(); },
    girisKapat() { girisAcik = false; girisHata = ''; girisCiz(); },
  };
  // "Ayrıntılar" kapalıyken çizilen grafikler (İzmir, PTF) sıfır boyutta kalır; açılınca yeniden boyutlanır
  const ayr = document.getElementById('ozetAyrintilar');
  if (ayr) ayr.addEventListener('toggle', () => { if (ayr.open && window.Chart && Chart.instances) Object.values(Chart.instances).forEach((g) => { try { g.resize(); } catch (e) { /* gizli grafik */ } }); });
  girisCiz();
  ciz();
  inceleme();
})();
