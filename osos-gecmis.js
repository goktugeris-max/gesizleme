/* OSOS verisine aylık geçmiş ve 2025 referansı ekler: FRM.06.03 Enerji Görünümü formu (elektrik ve doğalgaz, yıllara göre aylık)
 * ve EnRÇ 2025 elektrik dosyası (2023–2025 aylık kWh, CDD, b0 + b1·CDD regresyonu, sapma eşiği) okunur.
 *
 * Okuma araclar/osos-yukle.html'de tarayıcıda yapılır; sonuç şifreli OSOS dosyasında "aylik_gecmis" alanında saklanır.
 * Tesisat numarası, sayaç kodu ve aylık değerler depoya YAZILMAZ: formdaki 3 haneli kısa kodlar yayındaki OSOS tesisatlarının
 * numara sonlarıyla eşlenir, AASSM ve Buz satırları ISO tesisi seçimiyle.
 * Referans (EnRÇ dosyasının A yöntemi): tesisatın türü "Regresyon" ve ayın CDD'si varsa b0 + b1·CDD, değilse 2025'in aynı ayı.
 * Saf fonksiyonlar Node'da da çalışır (scripts/osos_gecmis_test.js).
 */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.OsosGecmis = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const REF_YIL = 2025, ESIK_VARSAYILAN = 0.1;
  const iki = (n) => String(n).padStart(2, '0');
  const yuvarla = (x, n) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);
  const sade = (s) => String(s == null ? '' : s).toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
    .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a').replace(/î/g, 'i').replace(/[^a-z0-9]/g, '');
  const AY_AD = { ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12 };
  const ayNo = (t) => AY_AD[sade(t)] || null;
  const metin = (x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');
  function sayi(x) {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    const s = metin(x); if (!s || /^[-–—]$/.test(s)) return null;
    const t = s.replace(/\s/g, ''), n = /,\d{1,3}$/.test(t) ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t.replace(/,/g, ''));
    return isFinite(n) ? n : null;
  }
  const hucre = (M, r, c) => (M[r] && c >= 0 ? M[r][c] : null);

  // satırdaki adlardan ISO tesisi: AASSM, Buz (Aşık Veysel, havuz dahil) ya da yok
  function tesisBul(s) {
    if (/aassm|ahmedadnan|sanatmerkezi/.test(s)) return 'aassm';
    if (/buz|asikveysel|havuz/.test(s)) return 'buz';
    return null;
  }

  /* FRM.06.03: her sayfada "ELEKTRİK" ya da "DOĞALGAZ" hücresi, yanında yıl ve Ocak … Aralık başlıkları olan tablolar.
   * Satır: [etiket] [kod] [ad] [12 ay] [toplam]. Kampüs toplam satırları atlanır. → { elektrik:[{yil,kod,ad,tesis,aylar}], gaz:[…], uyarilar } */
  function formOku(sayfalar) {
    const S = { elektrik: [], gaz: [], uyarilar: [] }, gorulen = new Set();
    for (const { sayfa, M } of [].concat(sayfalar || [])) {
      for (let r = 0; r < (M || []).length; r++) {
        const satir = M[r] || [];
        for (let c = 0; c < satir.length; c++) {
          const tur = { elektrik: 'elektrik', dogalgaz: 'gaz' }[sade(satir[c])];
          const yil = sayi(satir[c + 1]);
          if (!tur || !yil || yil < 2000 || yil > 2100 || ayNo(satir[c + 2]) !== 1 || ayNo(satir[c + 13]) !== 12) continue;
          const anahtar = `${tur}-${yil}`;
          if (gorulen.has(anahtar)) { S.uyarilar.push(`${sayfa}: ${yil} ${tur === 'gaz' ? 'doğalgaz' : 'elektrik'} tablosu ikinci kez bulundu, ilki alındı.`); continue; }
          gorulen.add(anahtar);
          let bosSatir = 0, bolum = null;
          for (let i = r + 1; i < M.length && bosSatir < 3; i++) {
            const kodH = hucre(M, i, c), adH = hucre(M, i, c + 1), etH = hucre(M, i, c - 1);
            if (['elektrik', 'dogalgaz', 'motorin'].includes(sade(kodH))) break;
            const aylar = Array.from({ length: 12 }, (_, k) => sayi(hucre(M, i, c + 2 + k)));
            if (!aylar.some((x) => x != null)) { bosSatir++; continue; }
            bosSatir = 0;
            const kodSay = sayi(kodH), kodMetin = metin(kodH), ad = metin(adH) || (kodSay == null ? kodMetin : '') || metin(etH);
            const butun = sade([kodSay == null ? kodMetin : '', metin(adH), metin(etH)].join(' '));
            let kod = '';
            if (kodSay != null && Number.isInteger(kodSay)) kod = String(kodSay);
            else if (/\d{3,}/.test(kodMetin)) kod = kodMetin.replace(/\s+/g, '');
            let tesis = tesisBul(butun);
            if (!kod && !tesis && /^bucasos|^bsyk/.test(sade(ad))) continue;   // kampüs toplamı
            if (tesis) bolum = tesis; else if (kod) { tesis = 'buca'; bolum = null; } else tesis = bolum;   // "Havuz" gibi adsız tesis satırı bir üstteki tesise ait
            if (!tesis) { S.uyarilar.push(`${sayfa}: ${yil} satırı "${ad}" bir tesise eşlenemedi, alınmadı.`); continue; }
            S[tur].push({ yil, kod, ad, tesis, aylar });
          }
        }
      }
    }
    if (!S.elektrik.length && !S.gaz.length) S.uyarilar.push('Formda elektrik ya da doğalgaz tablosu bulunamadı. FRM.06.03 Enerji Görünümü dosyası mı?');
    return S;
  }

  /* EnRÇ 2025 dosyası: Veri_YYYY ve Takip_YYYY sayfalarında "Tesisat no →" satırı, ad satırı, 12 ay (CDD 2. sütun); Model sayfası; Oku'da sapma eşiği.
   * → { seriler:{no:{ad, yillar}}, cdd:{'YYYY-AA':x}, model:{no:{tur,b0,b1,r2}}, esik, uyarilar } */
  function enrcOku(sayfalar) {
    const S = { seriler: {}, cdd: {}, model: {}, esik: null, uyarilar: [] }, adNo = {};
    const sf = [].concat(sayfalar || []);
    for (const { sayfa, M } of sf) {
      const m = /^(veri|takip)(\d{4})$/.exec(sade(sayfa)); if (!m) continue;
      const yil = +m[2], takip = m[1] === 'takip';
      const r0 = (M || []).findIndex((s) => s && sade(s[0]).startsWith('tesisatno'));
      if (r0 < 0) { S.uyarilar.push(`${sayfa}: "Tesisat no" satırı bulunamadı.`); continue; }
      const noSatir = M[r0], adSatir = M[r0 + 1] || [];
      for (let i = r0 + 2; i < M.length; i++) {
        const ay = ayNo(hucre(M, i, 0)); if (!ay) continue;
        const cdd = sayi(hucre(M, i, 1)); if (cdd != null) S.cdd[`${yil}-${iki(ay)}`] = cdd;
        if (takip) continue;   // 2026 tüketimi panelde ARİL'den gelir
        for (let c = 3; c < noSatir.length; c++) {
          const no = String(noSatir[c] == null ? '' : noSatir[c]).replace(/\s/g, ''); if (!/^\d{5,}$/.test(no)) continue;
          const ad = metin(adSatir[c]); if (ad) adNo[sade(ad)] = no;
          const T = S.seriler[no] = S.seriler[no] || { ad, yillar: {} };
          if (ad) T.ad = ad;
          const dizi = T.yillar[yil] = T.yillar[yil] || new Array(12).fill(null);
          dizi[ay - 1] = sayi(hucre(M, i, c));
        }
      }
    }
    for (const { sayfa, M } of sf) {
      const s = sade(sayfa);
      if (s === 'model') {
        const r0 = (M || []).findIndex((x) => x && sade(x[0]) === 'tesisat');
        for (let i = r0 + 1; r0 >= 0 && i < M.length; i++) {
          const no = adNo[sade(hucre(M, i, 0))]; if (!no) continue;
          const turH = sade(hucre(M, i, 5));
          S.model[no] = { tur: turH.startsWith('regresyon') ? 'regresyon' : turH.includes('ayniay') ? 'ayni_ay' : 'yok', b0: sayi(hucre(M, i, 2)), b1: sayi(hucre(M, i, 3)), r2: yuvarla(sayi(hucre(M, i, 4)), 3) };
        }
      } else if (s === 'oku') {
        for (const x of M || []) if (x && sade(x[0]).startsWith('maksimumsapma')) { const e = sayi(x[1]); if (e != null && e > 0 && e < 1) S.esik = e; }
      }
    }
    if (!Object.keys(S.seriler).length) S.uyarilar.push('EnRÇ dosyasında Veri_YYYY sayfası bulunamadı. EnRÇ 2025 elektrik dosyası mı?');
    return S;
  }

  /* Form ve EnRÇ okumalarını yayındaki OSOS tesisatlarıyla birleştirir → şifreli dosyadaki "aylik_gecmis".
   * Elektrikte bir yıl EnRÇ dosyasında varsa o kullanılır (ISO dosyalarıyla uzlaştırılmış), yoksa formdaki değer. */
  function hazirla(form, enrc, tesisatlar, simdi) {
    const T0 = tesisatlar || {}, uyarilar = [].concat(form ? form.uyarilar : [], enrc ? enrc.uyarilar : []);
    const G = { v: 1, olusturma: simdi || new Date().toISOString(), ref_yil: REF_YIL, esik: (enrc && enrc.esik) || ESIK_VARSAYILAN,
      kaynak: { form: !!form, enrc: !!enrc }, seriler: {}, cdd: Object.assign({}, enrc ? enrc.cdd : {}), gaz: {}, uyarilar };
    const bilinen = [...new Set([...Object.keys(T0), ...Object.keys(enrc ? enrc.seriler : {})])];
    const tesisNo = (t) => {   // ISO tesisi seçili tek tesisat (AASSM, Buz)
      const a = Object.keys(T0).filter((no) => T0[no].iso_tesis === t);
      if (a.length === 1) return a[0];
      const b = Object.entries(enrc ? enrc.seriler : {}).filter(([, s]) => tesisBul(sade(s.ad)) === t).map(([no]) => no);
      return b.length === 1 ? b[0] : null;
    };
    const tesisTahmin = (no, yedek) => (T0[no] && T0[no].iso_tesis) || yedek || (enrc && enrc.seriler[no] ? tesisBul(sade(enrc.seriler[no].ad)) || 'buca' : null);
    const seri = (no) => (G.seriler[no] = G.seriler[no] || { ad: '', tesis: null, yillar: {}, kaynak: {} });
    if (enrc) for (const [no, s] of Object.entries(enrc.seriler)) {
      const X = seri(no); X.ad = s.ad; X.tesis = tesisTahmin(no);
      for (const [y, dizi] of Object.entries(s.yillar)) if (dizi.some((x) => x != null)) { X.yillar[y] = dizi.map((x) => yuvarla(x, 2)); X.kaynak[y] = 'enrc'; }
      if (enrc.model[no]) X.ref = enrc.model[no];
    }
    if (form) {
      const eslenmeyen = new Set(), fark = {};
      for (const e of form.elektrik) {
        let no = null;
        const uzun = (e.kod.match(/\d{5,}/g) || []);
        if (uzun.length) no = uzun[uzun.length - 1];
        else if (/^\d{1,4}$/.test(e.kod)) { const a = bilinen.filter((n) => n.endsWith(e.kod)); if (a.length === 1) no = a[0]; }
        else if (!e.kod && (e.tesis === 'aassm' || e.tesis === 'buz')) no = tesisNo(e.tesis);
        if (!no) { eslenmeyen.add(`${e.ad}${e.kod ? ' (kod ' + e.kod + ')' : ''}`); continue; }
        const X = seri(no);
        if (!X.ad) X.ad = (T0[no] && T0[no].etiket) || e.ad;
        if (!X.tesis) X.tesis = tesisTahmin(no, e.tesis);
        if (X.kaynak[e.yil] === 'enrc') { const f = toplam(e.aylar), d = toplam(X.yillar[e.yil]); if (f && d) (fark[no] = fark[no] || []).push(f / d - 1); continue; }
        X.yillar[e.yil] = e.aylar.map((x) => yuvarla(x, 2)); X.kaynak[e.yil] = 'form';
        if (/\D/.test(e.kod)) uyarilar.push(`${e.yil} formunda "${e.ad}" satırı birden çok sayacın toplamı; ${X.ad || no} serisine yazıldı.`);
      }
      // formdan gelen yılı olan seride, EnRÇ ile ortak yıllarda yıllık fark %5'ten büyükse formdaki yıl da aynı farkı taşıyabilir
      for (const [no, f] of Object.entries(fark)) {
        const X = G.seriler[no], bas = f.filter((x) => Math.abs(x) > 0.05);
        if (!bas.length || !Object.values(X.kaynak).includes('form')) continue;
        const m = bas.map((x) => Math.round(Math.abs(x) * 100)), a = Math.min(...m), b = Math.max(...m), yon = bas.every((x) => x < 0) ? 'düşük' : bas.every((x) => x > 0) ? 'yüksek' : 'farklı';
        uyarilar.push(`${X.ad}: formdaki yıllık değer EnRÇ dosyasından ${a === b ? '%' + a : '%' + a + '–' + b} ${yon}; yalnız formda olan ${Object.keys(X.kaynak).filter((y) => X.kaynak[y] === 'form').join(', ')} değeri de aynı farkı taşıyor olabilir.`);
      }
      for (const a of eslenmeyen) uyarilar.push(`Form elektrik satırı "${a}" yayındaki bir tesisata eşlenemedi, alınmadı. Önce o tesisatın ARİL verisini yükleyin ya da EnRÇ dosyasını da seçin.`);
      for (const g of form.gaz) {
        const anahtar = g.kod || (/havuz/.test(sade(g.ad)) ? 'havuz' : 'ana');   // kodsuz satır tesisin ana sayacı (AASSM, Buz pisti); havuz ayrı
        const D = (G.gaz[g.tesis] = G.gaz[g.tesis] || {});
        const X = (D[anahtar] = D[anahtar] || { ad: g.ad, yillar: {} });
        if (!X.yil || g.yil >= X.yil) { X.ad = g.ad; X.yil = g.yil; }   // ad en yeni yılın formundan
        X.yillar[g.yil] = g.aylar.map((x) => yuvarla(x, 2));
      }
      for (const D of Object.values(G.gaz)) for (const X of Object.values(D)) delete X.yil;
    }
    for (const [no, X] of Object.entries(G.seriler)) {
      if (T0[no] && T0[no].etiket) X.ad = T0[no].etiket;
      if (!X.ref) X.ref = X.yillar[REF_YIL] ? { tur: 'ayni_ay' } : { tur: 'yok' };
      if (!X.tesis) X.tesis = 'buca';
    }
    return G;
  }

  // ---------- panel hesapları ----------
  const ayGun = (y, a) => new Date(Date.UTC(y, a, 0)).getUTCDate();
  // ARİL günlük → aylar: { 'YYYY-AA': { kwh, gun, tam } } (tam: ayın bütün günleri var)
  function arilAylar(gunluk) {
    const A = {};
    for (const [g, x] of Object.entries(gunluk || {})) { const k = g.slice(0, 7), a = (A[k] = A[k] || { kwh: 0, gun: 0 }); a.kwh += x || 0; a.gun++; }
    for (const [k, a] of Object.entries(A)) { a.kwh = yuvarla(a.kwh, 1); a.tam = a.gun >= ayGun(+k.slice(0, 4), +k.slice(5)); }
    return A;
  }
  // bir tesisatın bir aydaki referansı → { kwh, tur } ya da null
  function referans(G, no, yil, ay) {
    const X = G && G.seriler && G.seriler[no]; if (!X) return null;
    const r = X.ref || {}, cdd = G.cdd ? G.cdd[`${yil}-${iki(ay)}`] : null;
    if (r.tur === 'regresyon' && cdd != null && r.b0 != null && r.b1 != null) return { kwh: yuvarla(r.b0 + r.b1 * cdd, 0), tur: 'regresyon', cdd };
    const taban = X.yillar && X.yillar[G.ref_yil || REF_YIL];
    if (taban && taban[ay - 1] != null) return { kwh: taban[ay - 1], tur: 'ayni_ay' };
    return null;
  }
  /* Tam ARİL aylarında referansa göre sapma. uyeler: [{ no, gunluk }] (toplam görünümünde birden çok tesisat).
   * Referansı olmayan tesisat toplama girmez ve "disarida" listesinde döner. */
  function sapmalar(G, uyeler) {
    const esik = (G && G.esik) || ESIK_VARSAYILAN, refYil = (G && G.ref_yil) || REF_YIL;
    const A = uyeler.map((u) => ({ no: u.no, A: arilAylar(u.gunluk) }));
    const aylar = [...new Set(A.flatMap((x) => Object.keys(x.A)))].sort().filter((k) => +k.slice(0, 4) > refYil);
    const disarida = new Set(), satirlar = [];
    for (const k of aylar) {
      const y = +k.slice(0, 4), a = +k.slice(5);
      if (!A.every((x) => x.A[k] && x.A[k].tam)) { satirlar.push({ ay: k, tam: false }); continue; }
      let ref = 0, gercek = 0, turler = new Set(), sayac = 0;
      for (const x of A) {
        const r = referans(G, x.no, y, a);
        if (!r) { disarida.add(x.no); continue; }
        ref += r.kwh; gercek += x.A[k].kwh; turler.add(r.tur); sayac++;
      }
      if (!sayac) { satirlar.push({ ay: k, tam: true, ref: null }); continue; }
      const sapma = gercek - ref, oran = ref ? sapma / ref : null;
      satirlar.push({ ay: k, tam: true, ref: yuvarla(ref, 0), gercek: yuvarla(gercek, 0), sapma: yuvarla(sapma, 0), oran, tur: turler.size > 1 ? 'karisik' : [...turler][0],
        gerekce: oran != null && Math.abs(oran) > esik });
    }
    return { satirlar, disarida: [...disarida], esik };
  }
  // tesisatların bir yıldaki aylık toplamı; yılın 12 ayı dolu olmayan tesisat toplama girmez → { aylar, dahil, disarida }
  function yilToplam(G, nolar, yil) {
    const aylar = new Array(12).fill(null), dahil = [], disarida = [];
    for (const no of nolar) {
      const d = G.seriler[no] && G.seriler[no].yillar[yil];
      if (!d || d.some((x) => x == null)) { if (d && d.some((x) => x != null)) disarida.push(no); continue; }
      dahil.push(no); d.forEach((x, i) => { aylar[i] = (aylar[i] || 0) + x; });
    }
    return { aylar: dahil.length ? aylar.map((x) => yuvarla(x, 0)) : aylar, dahil, disarida };
  }
  function gazToplam(sayaclar, yil) {
    const aylar = new Array(12).fill(null);
    for (const X of sayaclar) (X.yillar[yil] || []).forEach((x, i) => { if (x != null) aylar[i] = (aylar[i] || 0) + x; });
    return aylar.map((x) => yuvarla(x, 0));
  }
  const yillar = (G) => [...new Set(Object.values(G.seriler || {}).flatMap((X) => Object.keys(X.yillar)))].map(Number).sort();
  const toplam = (d) => (d && d.some((x) => x != null) ? d.reduce((t, x) => t + (x || 0), 0) : null);

  return { REF_YIL, ESIK_VARSAYILAN, sade, sayi, formOku, enrcOku, hazirla, arilAylar, referans, sapmalar, yilToplam, gazToplam, yillar, toplam };
});
