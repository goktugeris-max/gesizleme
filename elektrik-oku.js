// Elektrik.xlsx ve Analiz Dosyası okuyucu (SheetJS gerekir). collector/elektrik_to_json.py ile ALAN ALAN AYNI hesap.
// Hem araclar/elektrik-yukle.html hem panelin Elektrik sekmesindeki "Excel'den geçici analiz" kullanır.
(function () {
  const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  // ---------- Excel okuma (collector/elektrik_to_json.py ile aynı hesap) ----------
  const sayi = (x) => {
    if (x == null || typeof x === 'boolean') return null;
    if (typeof x === 'number') return isFinite(x) ? x : null;
    const t = String(x).trim().replace(/,/g, '.');
    return t === '' || isNaN(+t) ? null : +t;
  };
  const yuvarla = (x, n = 1) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);
  const yoksa = (v) => v == null || v === 0 || v === '0';
  // Sayfayı A1'den başlayan matrise çevirir (Excel'in boş sütunlarını/satırlarını koruyarak): satır i = Excel satırı i+1
  function matris(ws) {
    const r = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    r.s.r = 0; r.s.c = 0; ws['!ref'] = XLSX.utils.encode_range(r);
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
  }
  function sayfa(wb, ad) {
    if (!wb.Sheets[ad]) throw new Error(`"${ad}" sayfası bulunamadı. Doğru dosyayı (Elektrik.xlsx) seçtiniz mi?`);
    return matris(wb.Sheets[ad]);
  }

  function hamVeri(M) {
    const db = {}, tarife = {}, tedarikci = {}, dbTarife = {}, toplam = {}, aboneler = {};
    const yil12 = (o, k, y) => { o[k] = o[k] || {}; o[k][y] = o[k][y] || new Array(12).fill(0); return o[k][y]; };
    let sayac = 0;
    for (let i = 1; i < M.length; i++) {
      const r = M[i]; if (!r || r[1] == null) continue;
      const yil = sayi(r[2]), ay = sayi(r[3]), kwh = sayi(r[7]);
      if (yil == null || ay == null || kwh == null) continue;
      const y = Math.trunc(yil), a = Math.trunc(ay) - 1;
      const ad = yoksa(r[4]) ? 'Belirtilmemiş' : String(r[4]).trim(), t = yoksa(r[5]) ? 'Belirtilmemiş' : String(r[5]).trim(), s = yoksa(r[6]) ? 'Belirtilmemiş' : String(r[6]).trim();
      yil12(db, ad, y)[a] += kwh; yil12(tarife, t, y)[a] += kwh; yil12(tedarikci, s, y)[a] += kwh;
      dbTarife[ad] = dbTarife[ad] || {}; yil12(dbTarife[ad], t, y)[a] += kwh;
      toplam[y] = toplam[y] || new Array(12).fill(0); toplam[y][a] += kwh;
      (aboneler[y + '|' + (a + 1)] = aboneler[y + '|' + (a + 1)] || new Set()).add(String(r[1]));
      sayac++;
    }
    const aboneSayisi = {};
    Object.entries(aboneler).forEach(([k, kume]) => { const [y, ay] = k.split('|'); aboneSayisi[y] = aboneSayisi[y] || new Array(12).fill(null); aboneSayisi[y][+ay - 1] = kume.size; });
    return { db, tarife, tedarikci, dbTarife, toplam, aboneSayisi, sayac };
  }
  function yillikDurum(M) {
    const sonuc = {};
    for (let c = 1; c <= 8; c++) {
      const y = M[1] && M[1][c]; if (y == null || sayi(y) == null || sayi(y) < 2015 || sayi(y) > 2100) continue;
      sonuc[Math.trunc(sayi(y))] = Array.from({ length: 12 }, (_, a) => sayi((M[a + 2] || [])[c]));
    }
    return sonuc;
  }
  function genelAydinlatma(M) {
    const sonuc = {};
    M.forEach((r, i) => {
      const y = sayi(r && r[0]);
      if (y != null && y >= 2015 && y <= 2100 && r[1]) sonuc[String(Math.trunc(y))] = Array.from({ length: 12 }, (_, a) => (M[i + 2 + a] ? yuvarla(sayi(M[i + 2 + a][1])) : null));
    });
    return sonuc;
  }
  function sonucSayfasi(M) {
    const bloklar = {};
    let r = 1;
    while (r <= M.length) {
      const sat = M[r - 1] || [];
      const yil = sat[1];
      if (sayi(yil) != null && sayi(yil) >= 2015 && sayi(yil) <= 2100 && (sat[2] == null || sat[2] === '') && sat[3]) {
        const blok = { faturali: [], aydinlatma: [], mustecir: [], ges_net: [], fazla: [] };
        for (let a = 0; a < 12; a++) {
          const row = M[r + a] || [];   // Excel satırı r+1+a
          [['faturali', 3], ['aydinlatma', 4], ['mustecir', 5], ['ges_net', 6], ['fazla', 7]].forEach(([k, c]) => blok[k].push(sayi(row[c])));
        }
        bloklar[Math.trunc(sayi(yil))] = blok; r += 13;
      } else r += 1;
    }
    return bloklar;
  }
  function elektrikOku(wb) {
    const { db, tarife, tedarikci, dbTarife, toplam, aboneSayisi, sayac } = hamVeri(sayfa(wb, 'Veri'));
    const ga = genelAydinlatma(sayfa(wb, 'Genel Aydınlatma')), yd = yillikDurum(sayfa(wb, 'Yıllık Durum')), sn = sonucSayfasi(sayfa(wb, 'Sonuç'));
    const notlar = [];
    const yillar = Object.keys(yd).map(Number).sort((a, b) => a - b);
    if (!yillar.length) throw new Error('"Yıllık Durum" sayfasında yıllar bulunamadı.');
    const enSonYil = yillar[yillar.length - 1];
    let sonAy = 0; (yd[enSonYil] || []).forEach((v, i) => { if (v) sonAy = i + 1; });
    const aylik = {};
    yillar.forEach((yil) => {
      const fat = yd[yil], blok = sn[yil] || {};
      const yeni = { faturali: [], aydinlatma_pay: [], mustecir: [], ges_net: [], fazla: [], gercek: [] };
      for (let i = 0; i < 12; i++) {
        const bos = yil === enSonYil && i >= sonAy;
        const al = (k) => (bos ? null : (blok[k] || [])[i] == null ? null : blok[k][i]);
        const f = bos ? null : fat[i], e = al('aydinlatma'), m = al('mustecir'), g = al('ges_net'), h = al('fazla');
        const gercek = f != null && [e, m, g, h].every((v) => v != null) ? f + e - m - h + g : null;
        [['faturali', f], ['aydinlatma_pay', e], ['mustecir', m], ['ges_net', g], ['fazla', h], ['gercek', gercek]].forEach(([k, v]) => yeni[k].push(yuvarla(v)));
        const sf = (blok.faturali || [])[i];
        if (!bos && sf != null && f != null && Math.abs(sf - f) > 1) notlar.push({ yil, ay: AYLAR[i], sonuc_sayfasi: Math.round(sf), yillik_durum: Math.round(f), fark: Math.round(f - sf) });
      }
      aylik[String(yil)] = yeni;
    });
    const kisalt = (s) => Object.fromEntries(Object.keys(s).sort().map((ad) => [ad, Object.fromEntries(Object.keys(s[ad]).map(Number).sort((a, b) => a - b).map((y) => [String(y), s[ad][y].map((v) => yuvarla(v))]))]));
    Object.entries(toplam).forEach(([y, vals]) => vals.forEach((v, i) => {
      const ref = (yd[y] || [])[i];
      if (ref && Math.abs(v - ref) > 1) notlar.push({ yil: +y, ay: AYLAR[i], ham_veri_toplami: Math.round(v), yillik_durum: Math.round(ref), fark: Math.round(ref - v) });
    }));
    return {
      olusturma: new Date().toISOString(), son_donem: { yil: enSonYil, ay: sonAy }, aylik,
      abone_sayisi: Object.fromEntries(Object.keys(aboneSayisi).sort().map((y) => [y, aboneSayisi[y]])),
      db: kisalt(db), tarife: kisalt(tarife), tedarikci: kisalt(tedarikci),
      db_tarife: Object.fromEntries(Object.keys(dbTarife).sort().map((ad) => [ad, kisalt(dbTarife[ad])])),
      genel_aydinlatma: ga, veri_notlari: notlar, _satir: sayac,
    };
  }

  // ---------- Analiz Dosyası: 16 gruplu tutarlı toplamlar (TL sayfası alınmaz) ----------
  const GRUP_AD = { 'DAİRE BAŞKANI (VETERİNER İŞLERİ HALK SAĞLIĞINDAN SORUMLU)': 'VETERİNER İŞLERİ DAİRESİ BAŞKANLIĞI' };
  function analizOku(wb) {
    const cikti = { kaynak: 'Ekip Analiz Dosyası (16 gruplu tutarlı gruplama)', gruplar: {}, yillik: {} };
    wb.SheetNames.forEach((ad) => {
      const m = ad.trim().match(/^Tüketim\s+(\d{4})$/);
      if (m) {
        const M = matris(wb.Sheets[ad]);
        let h = -1, c = -1;
        M.forEach((r, i) => { if (h < 0) (r || []).forEach((v, j) => { if (h < 0 && typeof v === 'string' && /Daire\s+Başkanlığı/i.test(v)) { h = i; c = j; } }); });
        if (h < 0) return;
        const g = {};
        for (let i = h + 1; i < M.length; i++) {
          const r = M[i]; const isim = r && r[c];
          if (!isim || typeof isim !== 'string' || /^TOPLAM/i.test(isim.trim())) continue;
          const aylik = Array.from({ length: 12 }, (_, a) => sayi(r[c + 2 + a]));
          g[GRUP_AD[isim.trim()] || isim.trim()] = { abone: sayi(r[c + 1]), aylik, toplam: aylik.reduce((t, v) => t + (v || 0), 0) };
        }
        cikti.gruplar[m[1]] = g;
      } else if (/^Yıllık Analiz\(/.test(ad.trim())) {
        const M = matris(wb.Sheets[ad]);
        M.forEach((r, i) => {
          const y = sayi(r && r[1]);
          if (y == null || y < 2015 || y > 2100 || typeof (M[i + 1] || [])[2] !== 'string') return;
          const blok = { ga_haric: [], ga_pay: [], mustecir: [], fazla: [], ges_net: [], gercek: [] };
          for (let a = 1; a <= 12; a++) {
            const s = M[i + a] || [];
            [['ga_haric', 3], ['ga_pay', 4], ['mustecir', 7], ['fazla', 9], ['ges_net', 10], ['gercek', 11]].forEach(([k, j]) => blok[k].push(yuvarla(sayi(s[j]))));
          }
          cikti.yillik[String(Math.trunc(y))] = blok;
        });
      }
    });
    if (!Object.keys(cikti.gruplar).length) throw new Error('Analiz Dosyası’nda "Tüketim 2024/2025" sayfaları bulunamadı.');
    return cikti;
  }

  // ---------- Aylık ham dosya (dağıtım şirketinden gelen "<ay>.<Ay>_<yıl>_Tümü.xlsx") ----------
  // Tek sayfa; 3. satır başlık (Birim Adı, DB, Abone No, ..., Tarifesi, Tedarikçi, ..., Toplam Tüketim); üstte ay numarası ve adı.
  // "Toplam Tüketim" = "Aktif kWh" + "Toplam Aktif kWh" (bazı abonelerde okuma iki sütuna bölünür).
  const ASCII = (t) => String(t == null ? '' : t).replace(/İ/g, 'i').replace(/I/g, 'i').replace(/ı/g, 'i').toLowerCase()
    .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/\s+/g, ' ').trim();
  const AY_ASCII = AYLAR.map(ASCII);
  const ayBul = (t) => { const k = ASCII(t); const i = AY_ASCII.findIndex((a) => k === a || k.startsWith(a)); return i < 0 ? null : i + 1; };

  /** Dosya adından yıl/ay ipucu: "10.Ekim_2026_Tümü.xlsx" -> {yil: 2026, ay: 10}. */
  function hamAdIpucu(ad) {
    const t = String(ad || ''), y = t.match(/(20\d\d)/);
    let ay = null; const bas = t.match(/^\s*(\d{1,2})[._\s-]/);
    if (bas && +bas[1] >= 1 && +bas[1] <= 12) ay = +bas[1];
    if (ay == null) { const w = t.split(/[^A-Za-zÇĞİÖŞÜçğıöşü]+/).map(ayBul).find(Boolean); ay = w || null; }
    return { yil: y ? +y[1] : null, ay };
  }

  /** Ham aylık dosyayı okur. ipucu = {yil, ay} (dosya adından / elle); dosyada ay yoksa ipucu kullanılır. */
  function hamAyOku(wb, ipucu) {
    ipucu = ipucu || {};
    const M = matris(wb.Sheets[wb.SheetNames[0]]);
    let h = -1;
    for (let i = 0; i < Math.min(M.length, 15); i++) { const r = (M[i] || []).map(ASCII); if (r.includes('abone no') && (r.includes('toplam tuketim') || r.includes('toplam aktif kwh'))) { h = i; break; } }
    if (h < 0) throw new Error('Bu dosya aylık ham elektrik dosyasına benzemiyor ("Abone No" ve "Toplam Tüketim" başlıkları bulunamadı).');
    const bas = (M[h] || []).map(ASCII), kol = (...ad) => { for (const a of ad) { const j = bas.indexOf(a); if (j >= 0) return j; } return -1; };
    const c = { ab: kol('abone no'), db: kol('db'), tar: kol('tarifesi', 'tarife'), ted: kol('tedarikci'), tt: kol('toplam tuketim'), akt: kol('aktif kwh'), tak: kol('toplam aktif kwh') };
    ['ab', 'db', 'tar', 'ted'].forEach((k) => { if (c[k] < 0) throw new Error('Ham dosyada gerekli sütun yok: ' + { ab: 'Abone No', db: 'DB', tar: 'Tarifesi', ted: 'Tedarikçi' }[k]); });
    if (c.tt < 0 && (c.akt < 0 || c.tak < 0)) throw new Error('Ham dosyada "Toplam Tüketim" (ya da Aktif kWh + Toplam Aktif kWh) sütunu yok.');
    // ay: başlığın üstündeki hücrelerden (sayı 1-12 ve/veya ay adı)
    let ayNo = null, ayAd = null;
    for (let i = 0; i < h; i++) (M[i] || []).forEach((v) => {
      if (v == null || v === '') return;
      const n = sayi(v); if (ayNo == null && n != null && Number.isInteger(n) && n >= 1 && n <= 12) ayNo = n;
      else if (ayAd == null && typeof v === 'string' && ayBul(v)) ayAd = ayBul(v);
    });
    if (ayNo != null && ayAd != null && ayNo !== ayAd) throw new Error(`Dosyada ay numarası (${ayNo}) ile ay adı (${AYLAR[ayAd - 1]}) uyuşmuyor.`);
    const ay = ayNo || ayAd || ipucu.ay;
    if (!ay) throw new Error('Dosyadan ay okunamadı; dosya adını "10.Ekim_2026_Tümü.xlsx" gibi yazın.');
    if (ipucu.ay && ipucu.ay !== ay) throw new Error(`Dosya adındaki ay (${AYLAR[ipucu.ay - 1]}) ile dosyanın içindeki ay (${AYLAR[ay - 1]}) uyuşmuyor.`);
    const satir = []; let sifir = 0, bolunmus = 0, atlanan = 0;
    for (let i = h + 1; i < M.length; i++) {
      const r = M[i]; if (!r || r[c.ab] == null || String(r[c.ab]).trim() === '') continue;
      const akt = c.akt >= 0 ? sayi(r[c.akt]) : null, tak = c.tak >= 0 ? sayi(r[c.tak]) : null;
      const kwh = c.tt >= 0 && sayi(r[c.tt]) != null ? sayi(r[c.tt]) : (akt || 0) + (tak || 0);
      if (kwh == null || isNaN(kwh)) { atlanan++; continue; }
      if (kwh === 0) sifir++; if (akt) bolunmus++;
      satir.push({ abone: String(r[c.ab]).trim(), db: r[c.db], tarife: r[c.tar], tedarikci: r[c.ted], kwh });
    }
    if (!satir.length) throw new Error('Ham dosyada abone satırı bulunamadı.');
    return { yil: ipucu.yil || null, ay, satir, toplam: satir.reduce((t, x) => t + x.kwh, 0), sifir, bolunmus, atlanan };
  }

  /** son_donem'i ve "ön ay" listesini arrays'ten yeniden hesaplar: son_donem = gerçek tüketimi tam olan son ay; ön aylar = yalnız faturalısı olan sonrakiler. */
  function donemHesapla(v) {
    let { yil, ay } = v.son_donem;
    const tam = (y, a) => { const A = v.aylik[String(y)]; return !!A && A.gercek[a - 1] != null; };
    for (;;) { let ny = yil, na = ay + 1; if (na > 12) { na = 1; ny++; } if (tam(ny, na)) { yil = ny; ay = na; } else break; }
    v.son_donem = { yil, ay };
    const on = [];
    Object.keys(v.aylik).map(Number).sort((a, b) => a - b).forEach((y) => {
      const A = v.aylik[String(y)];
      for (let a = 1; a <= 12; a++) if ((y > yil || (y === yil && a > ay)) && A.faturali[a - 1] > 0 && A.gercek[a - 1] == null) on.push({ yil: y, ay: a });
    });
    if (on.length) v.on_aylar = on; else delete v.on_aylar;
    return v;
  }

  /** Ham aylık veriyi yayındaki veriye ekler (aynı ay varsa ÜZERİNE yazar). ek = {mustecir, ges_net, fazla, genel_aydinlatma} (kWh; hepsi verilirse ay "tam" olur). */
  function hamAyEkle(veri, ham, ek) {
    if (!ham.yil) throw new Error('Yıl belli değil.');
    const out = JSON.parse(JSON.stringify(veri)), y = String(ham.yil), i = ham.ay - 1;
    const ad = (v) => (v == null || v === 0 || v === '0' || String(v).trim() === '' ? 'Belirtilmemiş' : String(v).trim());
    const g = { db: {}, tarife: {}, tedarikci: {}, dbTarife: {} }; const aboneler = new Set(); let toplam = 0;
    ham.satir.forEach((r) => {
      const d = ad(r.db), t = ad(r.tarife), s = ad(r.tedarikci);
      g.db[d] = (g.db[d] || 0) + r.kwh; g.tarife[t] = (g.tarife[t] || 0) + r.kwh; g.tedarikci[s] = (g.tedarikci[s] || 0) + r.kwh;
      (g.dbTarife[d] = g.dbTarife[d] || {})[t] = (g.dbTarife[d][t] || 0) + r.kwh;
      aboneler.add(r.abone); toplam += r.kwh;
    });
    const yaz = (hedef, hesap) => {
      Object.keys(hesap).forEach((k) => { hedef[k] = hedef[k] || {}; if (!hedef[k][y]) hedef[k][y] = new Array(12).fill(0); });
      Object.keys(hedef).forEach((k) => { if (hedef[k][y]) hedef[k][y][i] = yuvarla(hesap[k] || 0); });
    };
    yaz(out.db, g.db); yaz(out.tarife, g.tarife); yaz(out.tedarikci, g.tedarikci);
    Object.keys(g.dbTarife).forEach((d) => { out.db_tarife[d] = out.db_tarife[d] || {}; });
    Object.keys(out.db_tarife).forEach((d) => yaz(out.db_tarife[d], g.dbTarife[d] || {}));
    const bos12 = () => new Array(12).fill(null);
    const A = (out.aylik[y] = out.aylik[y] || { faturali: bos12(), aydinlatma_pay: bos12(), mustecir: bos12(), ges_net: bos12(), fazla: bos12(), gercek: bos12() });
    A.faturali[i] = yuvarla(toplam);
    (out.abone_sayisi[y] = out.abone_sayisi[y] || bos12())[i] = aboneler.size;
    out.genel_aydinlatma = out.genel_aydinlatma || {}; out.genel_aydinlatma[y] = out.genel_aydinlatma[y] || bos12();
    if (ek && ['mustecir', 'ges_net', 'fazla', 'genel_aydinlatma'].every((k) => ek[k] != null && isFinite(ek[k]))) {
      A.mustecir[i] = yuvarla(ek.mustecir); A.ges_net[i] = yuvarla(ek.ges_net); A.fazla[i] = yuvarla(ek.fazla);
      out.genel_aydinlatma[y][i] = yuvarla(ek.genel_aydinlatma); A.aydinlatma_pay[i] = yuvarla(ek.genel_aydinlatma * 0.2);
    }
    const f = A.faturali[i], e = A.aydinlatma_pay[i], m = A.mustecir[i], h = A.fazla[i], gs = A.ges_net[i];
    A.gercek[i] = [f, e, m, h, gs].every((v) => v != null) ? yuvarla(f + e - m - h + gs) : null;
    out.veri_notlari = (out.veri_notlari || []).filter((n) => !(n.yil === ham.yil && n.ay === AYLAR[i]));
    out.ham_aylar = Array.from(new Set([...(out.ham_aylar || []), y + '-' + String(ham.ay).padStart(2, '0')])).sort();
    out.olusturma = new Date().toISOString();   // tam zaman damgası: Supabase ile GitHub dosyası arasında yeni olan seçilir (sifreli-veri.js)
    return donemHesapla(out);
  }

  window.ElkOku = { elektrikOku, analizOku, hamAyOku, hamAyEkle, hamAdIpucu, donemHesapla };
})();
