/* ISO 50001 → tesis → "Saatlik tüketim" alt sekmesi: ARİL OSOS verisinden tesisat bazında günlük ve saatlik elektrik tüketimi, yük göstergeleri ve EnPG ön modeli.
 *
 * Veri: data/osos.enc.json ya da Supabase sifreli_veri 'osos' (araclar/osos-yukle.html üretir; osos-oku.js biçimi). Parola ISO/Elektrik ile ortaktır (oturumdaki 'elp').
 * Hangi tesisatın hangi ISO tesisine ait olduğu ve paneldeki adı şifreli dosyadaki etiketten gelir (osos-yukle → "Panel etiketleri"); tesisat numarası depoda YOKTUR.
 * Hava: Open-Meteo arşivi (anahtarsız, CC BY 4.0), İzmir için günlük ortalama sıcaklık; tarayıcıda alınır, oturum boyunca saklanır.
 * EnPG ön modeli (günlük kWh): adaylar CDD (taban 18 °C), HDD (taban 15 °C) ve iş günü; tüm değişkenlerin |t| > 2 olduğu, derece-gün katsayısı pozitif modeller
 * arasında ayarlı R² en yüksek olan seçilir; hiçbiri geçmezse günlük ortalama. Tüketimde belirgin bir rejim değişimi (ör. buz sezonu) varsa "sezon" değişkenli model
 * (sezona göre ayrı CDD eğimi) ayarlı R²'yi en az 0,15 artırdığında seçilir. Model aynı dönemin verisiyle kurulur: resmî EnB/EnRÇ değildir, referans dönemi ayrıca belirlenir.
 * Saf hesap fonksiyonları Node'da da çalışır (scripts/osos_panel_test.js).
 */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.OsosPanel = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const KONUM = { lat: 38.39, lon: 27.17 };   // İzmir merkez (Buca, Konak, Bayraklı tesisleri için ortak)
  const TABAN = { cdd: 18, hdd: 15 };
  const GECE = [1, 2, 3, 4];
  const MESAI = { bas: 8, son: 18 };   // mesai saatleri 08:00–18:00 (saat 8–17 dilimleri); geri kalan 14 saat mesai dışı   // gece tabanı: 01:00–05:00 saatlerinin ortalama gücü
  const ESIK = { t: 2, sezonArtis: 0.15, sezonEnAz: 14, iyiR2: 0.75, iyiCv: 0.2 };
  // Resmî tatiller (iş günü sayılmaz). Dini bayramlar her yıl değişir: yeni yıl için buraya eklenmeli.
  const SABIT_TATIL = ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'];
  const DINI_TATIL = ['2025-03-30', '2025-03-31', '2025-04-01', '2025-06-06', '2025-06-07', '2025-06-08', '2025-06-09',
    '2026-03-20', '2026-03-21', '2026-03-22', '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30'];
  const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

  // ---------- saf hesap ----------
  const tatilMi = (g) => SABIT_TATIL.includes(g.slice(5)) || DINI_TATIL.includes(g);
  const haftaGunu = (g) => new Date(g + 'T12:00:00Z').getUTCDay();   // 0 pazar … 6 cumartesi
  const isGunu = (g) => { const d = haftaGunu(g); return d >= 1 && d <= 5 && !tatilMi(g); };
  const ort = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);

  // tesisatların günlük ve saatlik dizilerini gün gün toplar (tesis toplamı); saatlikte yalnız tüm tesisatların verisi olan günler
  function toplamTesisat(liste) {
    const gunluk = {}, saatlik = {};
    for (const T of liste) for (const [g, x] of Object.entries(T.gunluk || {})) gunluk[g] = (gunluk[g] || 0) + (x || 0);
    const ortakGun = Object.keys(liste[0] && liste[0].saatlik ? liste[0].saatlik : {}).filter((g) => liste.every((T) => T.saatlik && T.saatlik[g]));
    for (const g of ortakGun) saatlik[g] = Array.from({ length: 24 }, (_, h) => liste.reduce((t, T) => t + (T.saatlik[g][h] || 0), 0));
    for (const g of Object.keys(gunluk)) if (!liste.every((T) => T.gunluk && T.gunluk[g] != null)) delete gunluk[g];   // eksik tesisatlı gün toplamı yanıltır
    return { gunluk, saatlik };
  }

  // saatlik dizilerden yük göstergeleri
  function yukGostergesi(T) {
    const gunler = Object.keys(T.saatlik || {}).sort().filter((g) => T.saatlik[g].every((x) => x != null));
    if (!gunler.length) return null;
    const hepsi = gunler.flatMap((g) => T.saatlik[g]), gece = gunler.flatMap((g) => GECE.map((h) => T.saatlik[g][h]));
    const profil = (sec) => { const gs = gunler.filter(sec); return gs.length ? Array.from({ length: 24 }, (_, h) => ort(gs.map((g) => T.saatlik[g][h]))) : null; };
    const isP = profil(isGunu), tatilP = profil((g) => !isGunu(g));
    const gunToplam = (sec) => ort(gunler.filter(sec).map((g) => T.saatlik[g].reduce((t, x) => t + x, 0)));
    let enY = -Infinity, enYZaman = null;
    for (const g of gunler) T.saatlik[g].forEach((x, h) => { if (x > enY) { enY = x; enYZaman = { gun: g, saat: h }; } });
    const ortalama = ort(hepsi), taban = ort(gece), isG = gunToplam(isGunu), tatG = gunToplam((g) => !isGunu(g));
    return {
      ilk: gunler[0], son: gunler[gunler.length - 1], gun: gunler.length, ortalamaKw: ortalama, geceKw: taban, enYuksekKw: enY, enYuksekZaman: enYZaman,
      yukFaktoru: enY > 0 ? ortalama / enY : null, tabanOrani: ortalama ? taban / ortalama : null,
      isGunuKwh: isG, tatilKwh: tatG, tatilOrani: isG && tatG != null ? tatG / isG : null,
      tepeSaat: isP ? isP.indexOf(Math.max(...isP)) : null, profilIs: isP, profilTatil: tatilP,
      sifirSaat: hepsi.filter((x) => x === 0).length,
    };
  }

  // en küçük kareler; X satırları sabit terim içerir. Dönüş: b, t, r2, r2Ayarli, cv (CV(RMSE)), tahmin
  function ols(X, y) {
    const n = y.length, k = X[0].length;
    if (n <= k + 1) return null;
    const A = Array.from({ length: k }, (_, a) => Array.from({ length: 2 * k }, (_, b) => (b === k + a ? 1 : 0)));
    const Xy = new Array(k).fill(0);
    X.forEach((r, i) => { for (let a = 0; a < k; a++) { Xy[a] += r[a] * y[i]; for (let b = 0; b < k; b++) A[a][b] += r[a] * r[b]; } });
    for (let c = 0; c < k; c++) {   // Gauss-Jordan: (X'X)⁻¹
      let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-9) return null;
      [A[c], A[p]] = [A[p], A[c]];
      const d = A[c][c]; for (let j = 0; j < 2 * k; j++) A[c][j] /= d;
      for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c]; if (f) for (let j = 0; j < 2 * k; j++) A[r][j] -= f * A[c][j]; }
    }
    const inv = A.map((r) => r.slice(k)), b = inv.map((r) => r.reduce((t, v, j) => t + v * Xy[j], 0));
    const tahmin = X.map((r) => r.reduce((t, v, j) => t + v * b[j], 0)), my = ort(y);
    const sse = y.reduce((t, v, i) => t + (v - tahmin[i]) ** 2, 0), sst = y.reduce((t, v) => t + (v - my) ** 2, 0);
    const s2 = sse / (n - k), t = b.map((v, j) => (inv[j][j] > 0 && s2 > 0 ? v / Math.sqrt(s2 * inv[j][j]) : Infinity));
    const r2 = sst ? 1 - sse / sst : 0;
    return { b, t, r2, r2Ayarli: 1 - (1 - r2) * (n - 1) / (n - k), cv: my ? Math.sqrt(s2) / my : null, tahmin, n };
  }

  // günlük kWh + sıcaklık → EnPG ön modeli
  function modelSec(gunluk, sicaklik) {
    const gunler = Object.keys(gunluk).sort().filter((g) => gunluk[g] != null && sicaklik[g] != null);
    const y = gunler.map((g) => gunluk[g]);
    if (gunler.length < 21) return { model: 'yetersiz', gunler, n: gunler.length };
    const v = { CDD: gunler.map((g) => Math.max(sicaklik[g] - TABAN.cdd, 0)), HDD: gunler.map((g) => Math.max(TABAN.hdd - sicaklik[g], 0)), 'İş': gunler.map((g) => (isGunu(g) ? 1 : 0)) };
    const gecerli = (m, adlar) => m && adlar.every((a, j) => Math.abs(m.t[j + 1]) > ESIK.t && (!/DD/.test(a) || m.b[j + 1] > 0));
    let en = null;
    for (const adlar of [['CDD', 'İş'], ['HDD', 'İş'], ['CDD', 'HDD', 'İş'], ['CDD'], ['HDD'], ['İş']]) {
      if (adlar.some((a) => !v[a].some((x) => x))) continue;
      const m = ols(gunler.map((_, i) => [1, ...adlar.map((a) => v[a][i])]), y);
      if (gecerli(m, adlar) && (!en || m.r2Ayarli > en.r2Ayarli)) en = Object.assign(m, { degisken: adlar });
    }
    // rejim değişimi (sezon): en iyi kırılma günü aranır; modelde sezon, sezon içi ve dışı CDD eğimi ve iş günü
    let sezon = null;
    for (let i = ESIK.sezonEnAz; i <= gunler.length - ESIK.sezonEnAz; i++) {
      const S = gunler.map((_, j) => (j >= i ? 1 : 0)), adlar = ['Sezon', 'CDD × sezon', 'CDD × sezon dışı', 'İş'];
      const m = ols(gunler.map((_, j) => [1, S[j], v.CDD[j] * S[j], v.CDD[j] * (1 - S[j]), v['İş'][j]]), y);
      if (m && m.t.slice(1).every((x) => Math.abs(x) > ESIK.t) && m.b[2] > 0 && m.b[3] > 0 && (!sezon || m.r2Ayarli > sezon.r2Ayarli)) sezon = Object.assign(m, { degisken: adlar, sezonBas: gunler[i] });
    }
    if (sezon && sezon.r2Ayarli >= (en ? en.r2Ayarli : 0) + ESIK.sezonArtis) en = sezon;
    if (!en) {
      const m = ols(gunler.map(() => [1]), y);
      en = Object.assign(m || { b: [ort(y)], t: [Infinity], r2: 0, r2Ayarli: 0, cv: null, tahmin: y.map(() => ort(y)), n: y.length }, { degisken: [] });
    }
    en.model = en.degisken.length ? (en.sezonBas ? 'sezon' : 'regresyon') : 'ortalama';
    en.gunler = gunler; en.gercek = y;
    en.guven = en.model === 'ortalama' ? (en.cv != null && en.cv < ESIK.iyiCv ? 'ortalama yeterli' : 'model yok')
      : en.r2Ayarli >= ESIK.iyiR2 && en.cv < ESIK.iyiCv ? 'iyi' : en.cv < ESIK.iyiCv || en.r2Ayarli >= ESIK.iyiR2 ? 'orta' : 'zayıf';
    return en;
  }

  // en iyi alt küme: tüm katsayılar |t| > eşik, derece-gün/saat katsayıları pozitif, ayarlı R² en yüksek; hiçbiri geçmezse ortalama
  function enIyiAltKume(n, y, v, adaylar) {
    const gecerli = (m, adlar) => m && adlar.every((a, j) => Math.abs(m.t[j + 1]) > ESIK.t && (!/D[DH]/.test(a) || m.b[j + 1] > 0));
    let en = null;
    for (const adlar of adaylar) {
      if (adlar.some((a) => !v[a] || !v[a].some((x) => x))) continue;
      const m = ols(Array.from({ length: n }, (_, i) => [1, ...adlar.map((a) => v[a][i])]), y);
      if (gecerli(m, adlar) && (!en || m.r2Ayarli > en.r2Ayarli)) en = Object.assign(m, { degisken: adlar });
    }
    if (!en) { const m = ols(Array.from({ length: n }, () => [1]), y); en = Object.assign(m || { b: [ort(y)], t: [Infinity], r2: 0, r2Ayarli: 0, cv: null, tahmin: y.map(() => ort(y)), n }, { degisken: [] }); }
    return en;
  }
  const altKumeler = (adlar) => adlar.reduce((A, a) => A.concat(A.map((k) => [...k, a])), [[]]).filter((k) => k.length);
  const guvenOf = (r2a, cv) => (r2a >= ESIK.iyiR2 && cv < ESIK.iyiCv ? 'iyi' : cv < ESIK.iyiCv || r2a >= ESIK.iyiR2 ? 'orta' : 'zayıf');

  // Mesai ayrımlı model: saatlik tüketim mesai (08–18) ve mesai dışı diye iki parçaya ayrılır; her parça kendi saatlerinin derece-saatiyle
  // (saatlik sıcaklık; CDH taban 18 °C, HDH taban 15 °C, °C·saat) ve iş günüyle ayrı modellenir, günlük tahmin iki parçanın toplamıdır.
  // saatlik: { gün: [24 kWh] }, sicaklikSaat: { gün: [24 °C] }, secenek.sezonBas: varsa sezon kukla değişkeni de aday olur.
  function mesaiModeli(saatlik, sicaklikSaat, secenek) {
    const sezonBas = secenek && secenek.sezonBas;
    const tam = (a) => Array.isArray(a) && a.length === 24 && a.every((x) => x != null && isFinite(x));
    const gunler = Object.keys(saatlik || {}).sort().filter((g) => tam(saatlik[g]) && sicaklikSaat && tam(sicaklikSaat[g]));
    if (gunler.length < 21) return { model: 'yetersiz', gunler, n: gunler.length };
    const mesaiMi = (h) => h >= MESAI.bas && h < MESAI.son;
    const parca = (ic) => {
      const sec = (g) => Array.from({ length: 24 }, (_, h) => h).filter((h) => mesaiMi(h) === ic);
      const y = gunler.map((g) => sec(g).reduce((t, h) => t + saatlik[g][h], 0));
      const v = { CDH: gunler.map((g) => sec(g).reduce((t, h) => t + Math.max(sicaklikSaat[g][h] - TABAN.cdd, 0), 0)),
        HDH: gunler.map((g) => sec(g).reduce((t, h) => t + Math.max(TABAN.hdd - sicaklikSaat[g][h], 0), 0)),
        'İş': gunler.map((g) => (isGunu(g) ? 1 : 0)), Sezon: gunler.map((g) => (sezonBas && g >= sezonBas ? 1 : 0)) };
      const m = enIyiAltKume(gunler.length, y, v, altKumeler(sezonBas ? ['CDH', 'HDH', 'İş', 'Sezon'] : ['CDH', 'HDH', 'İş']));
      return Object.assign(m, { gercek: y, degerler: v, saat: ic ? `${String(MESAI.bas).padStart(2, '0')}–${String(MESAI.son).padStart(2, '0')}` : 'diğer 14 saat' });
    };
    const mesai = parca(true), disi = parca(false);
    const gercek = gunler.map((g) => saatlik[g].reduce((t, x) => t + x, 0)), tahmin = gunler.map((_, i) => mesai.tahmin[i] + disi.tahmin[i]);
    const n = gunler.length, k = mesai.b.length + disi.b.length, my = ort(gercek);
    const sse = gercek.reduce((t, x, i) => t + (x - tahmin[i]) ** 2, 0), sst = gercek.reduce((t, x) => t + (x - my) ** 2, 0);
    const r2 = sst ? 1 - sse / sst : 0, r2Ayarli = n > k ? 1 - (1 - r2) * (n - 1) / (n - k) : null, cv = my && n > k ? Math.sqrt(sse / (n - k)) / my : null;
    return { model: 'mesai', mesai, disi, gunler, gercek, tahmin, n, k, r2, r2Ayarli, cv, guven: guvenOf(r2Ayarli, cv), sezonBas: sezonBas || null };
  }

  function aylik(gunluk) { const A = {}; for (const [g, x] of Object.entries(gunluk || {})) A[g.slice(0, 7)] = (A[g.slice(0, 7)] || 0) + (x || 0); return A; }

  const tr = (n, d) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }));
  function denklem(m) {
    if (m.model === 'ortalama') return `E = ${tr(m.b[0])}`;
    const terim = (ad, b) => `${b < 0 ? '−' : '+'} ${tr(Math.abs(b), Math.abs(b) < 100 ? 1 : 0)}·${ad === 'İş' ? 'İş günü' : ad}`;
    return `E = ${tr(m.b[0])} ${m.degisken.map((a, j) => terim(a, m.b[j + 1])).join(' ')}`;
  }

  // ---------- Excel çıktısı (saf; tablo satırları üretir, dosyayı tarayıcı yazar) ----------
  const GUN_AD = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const gunTuru = (g) => (isGunu(g) ? 'iş günü' : tatilMi(g) ? 'resmî tatil' : 'hafta sonu');
  const DEGISKEN = ['CDD', 'HDD', 'CDH', 'HDH', 'İş', 'Sezon', 'CDD × sezon', 'CDD × sezon dışı'];
  const MODEL_AD = { regresyon: 'regresyon', sezon: 'sezon değişkenli regresyon', ortalama: 'günlük ortalama', yetersiz: 'kurulmadı (veri az)' };
  const yuv = (x, d) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
  // bir günün model değişkeni değeri (modelSec ile aynı tanım)
  function degiskenDegeri(ad, g, t, m) {
    const cdd = t == null ? null : Math.max(t - TABAN.cdd, 0), s = m && m.sezonBas && g >= m.sezonBas ? 1 : 0;
    if (ad === 'CDD') return cdd;
    if (ad === 'HDD') return t == null ? null : Math.max(TABAN.hdd - t, 0);
    if (ad === 'İş') return isGunu(g) ? 1 : 0;
    if (ad === 'Sezon') return s;
    if (ad === 'CDD × sezon') return cdd == null ? null : cdd * s;
    if (ad === 'CDD × sezon dışı') return cdd == null ? null : cdd * (1 - s);
    return null;
  }
  // girdi: { tesis, secim, secenekler: [{ ad, T, m }], hava: { gün: °C }, olusturma: 'YYYY-AA-GG' }; secim seceneklerden birinin adı
  // çıktı: [{ ad: sayfa adı, satirlar: [[...], ...] }]; tesisat numarası yazılmaz, yalnız panel etiketi
  function excelTablolari(o) {
    const hava = o.hava || {}, sec = o.secenekler.find((x) => x.ad === o.secim) || o.secenekler[0];
    const ozetBaslik = ['Seçenek', 'İlk gün', 'Son gün', 'Modeldeki gün', 'Model türü', 'Güven', 'Denklem (kWh/gün)', 'R²', 'Ayarlı R²', 'CV(RMSE) %', 'Sezon başlangıcı', 'Sabit', 'Sabit t',
      ...DEGISKEN.flatMap((a) => [a === 'İş' ? 'İş günü' : a, (a === 'İş' ? 'İş günü' : a) + ' t'])];
    const katsayi = (m) => [yuv(m.b[0], 3), yuv(m.t[0], 2), ...DEGISKEN.flatMap((a) => { const j = m.degisken.indexOf(a); return j < 0 ? [null, null] : [yuv(m.b[j + 1], 3), yuv(m.t[j + 1], 2)]; })];
    const parcaSatir = (ad, ms, p, tur) => { const pm = Object.assign({}, p, { model: p.degisken.length ? 'regresyon' : 'ortalama' });
      return [ad, ms.gunler[0], ms.gunler[ms.gunler.length - 1], ms.n, tur, null, denklem(pm) + ' (kWh/parça)', yuv(p.r2, 4), p.degisken.length ? yuv(p.r2Ayarli, 4) : null, p.cv == null ? null : yuv(p.cv * 100, 1), ms.sezonBas, ...katsayi(p)]; };
    const ozet = [ozetBaslik, ...o.secenekler.flatMap(({ ad, T, m, ms }) => {
      const gs = Object.keys(T.gunluk || {}).sort(), satirlar = [];
      if (!m || m.model === 'yetersiz') satirlar.push([ad, gs[0] || null, gs[gs.length - 1] || null, m ? m.n : 0, MODEL_AD.yetersiz]);
      else satirlar.push([ad, m.gunler[0], m.gunler[m.gunler.length - 1], m.n, MODEL_AD[m.model], m.guven, denklem(m), yuv(m.r2, 4), m.model === 'ortalama' ? null : yuv(m.r2Ayarli, 4),
        m.cv == null ? null : yuv(m.cv * 100, 1), m.sezonBas || null, ...katsayi(m)]);
      if (ms && ms.model === 'mesai') satirlar.push(
        [ad, ms.gunler[0], ms.gunler[ms.gunler.length - 1], ms.n, 'mesai ayrımlı (iki parça toplamı)', ms.guven, 'mesai + mesai dışı', yuv(ms.r2, 4), yuv(ms.r2Ayarli, 4), ms.cv == null ? null : yuv(ms.cv * 100, 1), ms.sezonBas],
        parcaSatir(ad, ms, ms.mesai, `mesai parçası (${ms.mesai.saat})`), parcaSatir(ad, ms, ms.disi, 'mesai dışı parçası'));
      return satirlar;
    })];
    const m = sec.m && sec.m.tahmin ? sec.m : null, tahmin = {};
    if (m) m.gunler.forEach((g, i) => { tahmin[g] = m.tahmin[i]; });
    const degiskenler = m ? m.degisken : [];
    const gunluk = [['Tarih', 'Gün', 'Gün türü', 'Ortalama sıcaklık °C', `CDD (taban ${TABAN.cdd} °C)`, `HDD (taban ${TABAN.hdd} °C)`, 'İş günü (1/0)',
      ...degiskenler.filter((a) => !['CDD', 'HDD', 'İş'].includes(a)), 'Gerçekleşen kWh', 'Model kWh', 'Fark kWh (gerçek − model)', 'Fark %',
      ...(sec.ms ? ['Mesai kWh', 'Mesai dışı kWh', 'CDH mesai °C·saat', 'CDH mesai dışı °C·saat', 'HDH mesai °C·saat', 'HDH mesai dışı °C·saat', 'Mesai ayrımlı model kWh', 'Fark kWh (mesai ayrımlı)'] : [])]];
    const msIdx = {}; if (sec.ms) sec.ms.gunler.forEach((g, i) => { msIdx[g] = i; });
    for (const g of Object.keys(sec.T.gunluk || {}).sort()) {
      const t = hava[g], y = sec.T.gunluk[g], e = tahmin[g];
      gunluk.push([g, GUN_AD[haftaGunu(g)], gunTuru(g), yuv(t, 1), yuv(degiskenDegeri('CDD', g, t), 2), yuv(degiskenDegeri('HDD', g, t), 2), isGunu(g) ? 1 : 0,
        ...degiskenler.filter((a) => !['CDD', 'HDD', 'İş'].includes(a)).map((a) => yuv(degiskenDegeri(a, g, t, m), 2)),
        yuv(y, 1), e == null ? null : yuv(e, 1), e == null ? null : yuv(y - e, 1), e == null || !e ? null : yuv((y - e) / e * 100, 1),
        ...(sec.ms ? (msIdx[g] == null ? new Array(8).fill(null) : ((i, M) => [yuv(M.mesai.gercek[i], 1), yuv(M.disi.gercek[i], 1), yuv(M.mesai.degerler.CDH[i], 1), yuv(M.disi.degerler.CDH[i], 1),
          yuv(M.mesai.degerler.HDH[i], 1), yuv(M.disi.degerler.HDH[i], 1), yuv(M.tahmin[i], 1), yuv(M.gercek[i] - M.tahmin[i], 1)])(msIdx[g], sec.ms)) : [])]);
    }
    const saatlik = [['Tarih', 'Saat', 'Gün', 'Gün türü', 'kWh']];
    for (const g of Object.keys(sec.T.saatlik || {}).sort()) sec.T.saatlik[g].forEach((x, h) => saatlik.push([g, `${String(h).padStart(2, '0')}:00`, GUN_AD[haftaGunu(g)], gunTuru(g), yuv(x, 3)]));
    const y = yukGostergesi(sec.T), yukT = [['Gösterge', 'Değer', 'Birim']];
    if (y) {
      yukT.push(['Saatlik veri dönemi', `${y.ilk} – ${y.son}`, `${y.gun} gün`], ['Ortalama güç', yuv(y.ortalamaKw, 2), 'kW'], ['Gece tabanı (01:00–05:00)', yuv(y.geceKw, 2), 'kW'],
        ['Gece tabanının ortalamaya oranı', yuv(y.tabanOrani, 3), 'oran'], ['En yüksek saatlik tüketim', yuv(y.enYuksekKw, 2), 'kW'],
        ['En yüksek saat', y.enYuksekZaman ? `${y.enYuksekZaman.gun} ${String(y.enYuksekZaman.saat).padStart(2, '0')}:00` : null, ''], ['Yük faktörü', yuv(y.yukFaktoru, 3), 'oran'],
        ['İş günü ortalama tüketimi', yuv(y.isGunuKwh, 1), 'kWh/gün'], ['Hafta sonu / tatil ortalama tüketimi', yuv(y.tatilKwh, 1), 'kWh/gün'], ['Tatil / iş günü oranı', yuv(y.tatilOrani, 3), 'oran'],
        ['İş günü tepe saati', y.tepeSaat == null ? null : `${String(y.tepeSaat).padStart(2, '0')}:00`, ''], ['Sıfır okunan saat', y.sifirSaat, 'adet'],
        [], ['Saat', 'İş günü ortalaması kWh', 'Hafta sonu / tatil ortalaması kWh'],
        ...Array.from({ length: 24 }, (_, h) => [`${String(h).padStart(2, '0')}:00`, y.profilIs ? yuv(y.profilIs[h], 2) : null, y.profilTatil ? yuv(y.profilTatil[h], 2) : null]));
    } else yukT.push(['Saatlik veri yok', null, '']);
    const aciklama = [['OSOS saatlik tüketim ve EnPG ön modeli'], [],
      ['Tesis', o.tesis], ['Ayrıntılı sayfalardaki seçenek', sec.ad], ['Oluşturma tarihi', o.olusturma || null], [],
      ['Veri', 'GDZ ARİL saatlik tüketim (OSOS, şebekeden çekiş). Çatı GES\'inin tesiste tüketilen kısmı görünmez. Bilgi amaçlıdır, tahakkuka esas değildir.'],
      ['Hava', 'Open-Meteo arşivi (CC BY 4.0), İzmir günlük ortalama sıcaklık.'],
      ['Model', `Günlük kWh için en küçük kareler. Adaylar CDD (taban ${TABAN.cdd} °C), HDD (taban ${TABAN.hdd} °C) ve iş günü; gerekirse sezon değişkeni. Tüm katsayıların |t| > ${ESIK.t} olması gerekir.`],
      ['Mesai ayrımlı model', `Saatlik tüketim mesai (${String(MESAI.bas).padStart(2, '0')}:00–${String(MESAI.son).padStart(2, '0')}:00) ve mesai dışı diye ikiye ayrılır; her parça kendi saatlerinin derece-saatiyle (saatlik sıcaklık, CDH taban ${TABAN.cdd} °C, HDH taban ${TABAN.hdd} °C) ve iş günüyle ayrı modellenir, günlük tahmin iki parçanın toplamıdır. Yalnız saatlik verisi ve saatlik sıcaklığı tam olan günler girer.`],
      ['Güven', `İyi: ayarlı R² ≥ ${ESIK.iyiR2} ve CV(RMSE) < %${ESIK.iyiCv * 100}; biri sağlanıyorsa orta.`],
      ['Sınır', 'Ön modeldir: aynı dönemin verisiyle kurulur, gerçek ile model farkı burada sapma değildir. Resmî enerji referans çizgisi (EnRÇ) ve referans dönemi ayrıca belirlenmelidir.'],
      [], ['Sayfalar', 'Model özeti: tüm seçeneklerin modeli. Günlük veri, Saatlik veri ve Yük göstergeleri: yalnız yukarıdaki seçenek.']];
    return [{ ad: 'Açıklama', satirlar: aciklama }, { ad: 'Model özeti', satirlar: ozet }, { ad: 'Günlük veri', satirlar: gunluk },
      { ad: 'Yük göstergeleri', satirlar: yukT }, { ad: 'Saatlik veri', satirlar: saatlik }];
  }

  const hesap = { tatilMi, isGunu, toplamTesisat, yukGostergesi, ols, modelSec, mesaiModeli, aylik, excelTablolari, TABAN, KONUM, MESAI };
  if (typeof document === 'undefined') return hesap;

  // ---------- tarayıcı: veri ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yuzde = (n) => (n == null || !isFinite(n) ? '—' : '%' + tr(n * 100, 0));
  const tarih = (g) => (g ? `${+g.slice(8)} ${AY[+g.slice(5, 7) - 1]} ${g.slice(0, 4)}` : '—');
  const parola = () => { try { return sessionStorage.getItem('elp'); } catch (e) { return null; } };
  const grafik = {};
  let V = null, HAVA = null, durum = 'bos', hata = '', st = { tesis: null, secim: null, hafta: 0 };

  let yukleme = null;
  function veriYukle() { if (durum === 'hazir') return Promise.resolve(); if (!yukleme) yukleme = veriAc().finally(() => { yukleme = null; }); return yukleme; }
  async function veriAc() {
    const p = parola();
    if (!p) { durum = 'parola'; return; }
    if (!window.SifreliVeri) { durum = 'hata'; hata = 'Şifre çözücü (sifreli-veri.js) yüklenmedi.'; return; }
    durum = 'yukleniyor';
    try {
      if (!(await SifreliVeri.var('osos', 'data/osos.enc.json'))) { durum = 'yok'; return; }
      V = await SifreliVeri.coz('osos', 'data/osos.enc.json', p);
      durum = 'hazir';
    } catch (e) { durum = 'hata'; hata = 'OSOS verisi bu parolayla açılamadı. Yükleme aracında aynı parola kullanılmalı.'; }
  }

  async function havaGetir(bas, son) {
    const anahtar = `osos_hava_${bas}_${son}`;
    try { const k = sessionStorage.getItem(anahtar); if (k) return JSON.parse(k); } catch (e) { /* depolama yok */ }
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${KONUM.lat}&longitude=${KONUM.lon}&start_date=${bas}&end_date=${son}&daily=temperature_2m_mean&timezone=Europe%2FIstanbul`;
    const r = await fetch(u); if (!r.ok) throw new Error('hava verisi alınamadı (' + r.status + ')');
    const j = await r.json(), S = {};
    (j.daily && j.daily.time || []).forEach((g, i) => { const t = j.daily.temperature_2m_mean[i]; if (t != null) S[g] = t; });
    try { sessionStorage.setItem(anahtar, JSON.stringify(S)); } catch (e) { /* depolama yok */ }
    return S;
  }

  // saatlik sıcaklık (Open-Meteo arşivi, yerel saat; Türkiye'de yaz saati yok, her gün 24 değer)
  async function havaSaatGetir(bas, son) {
    const anahtar = `osos_havaS_${bas}_${son}`;
    try { const k = sessionStorage.getItem(anahtar); if (k) return JSON.parse(k); } catch (e) { /* depolama yok */ }
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${KONUM.lat}&longitude=${KONUM.lon}&start_date=${bas}&end_date=${son}&hourly=temperature_2m&timezone=Europe%2FIstanbul`;
    const r = await fetch(u); if (!r.ok) throw new Error('saatlik hava verisi alınamadı (' + r.status + ')');
    const j = await r.json(), S = {};
    (j.hourly && j.hourly.time || []).forEach((z, i) => { const g = z.slice(0, 10), h = +z.slice(11, 13), t = j.hourly.temperature_2m[i]; (S[g] = S[g] || new Array(24).fill(null))[h] = t; });
    for (const g of Object.keys(S)) if (S[g].some((x) => x == null)) delete S[g];
    try { sessionStorage.setItem(anahtar, JSON.stringify(S)); } catch (e) { /* depolama yok ya da dolu */ }
    return S;
  }

  // dış betik (cdnjs) bir kez yüklenir
  const betikler = {};
  function betik(src) {
    if (!betikler[src]) betikler[src] = new Promise((ok, hata) => {
      const s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = () => { delete betikler[src]; hata(new Error('betik yüklenemedi: ' + src)); }; document.head.appendChild(s);
    });
    return betikler[src];
  }
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
  // Yakınlaştırma: chartjs-plugin-zoom (kendini Chart'a kaydeder; ayarı olmayan grafikleri etkilemez) ve dokunmatik için hammer.js.
  // Yüklenemezse grafikler yakınlaştırmasız çalışır.
  let zoomVar = false;
  function zoomYukle() {
    if (zoomVar || (window.Chart && Chart.registry.plugins.get('zoom'))) return Promise.resolve((zoomVar = true));
    return betik(CDN + 'hammer.js/2.0.8/hammer.min.js').catch(() => null)
      .then(() => betik(CDN + 'chartjs-plugin-zoom/2.0.1/chartjs-plugin-zoom.min.js'))
      .then(() => (zoomVar = !!(window.Chart && Chart.registry.plugins.get('zoom'))), () => false);
  }
  // en az kaç x birimi görünür kalsın (gün grafiğinde gün, saatlik grafikte saat)
  function zoomAyar(enAz) {
    if (!zoomVar) return {};
    const R = renk();
    return { zoom: { limits: { x: { min: 'original', max: 'original', minRange: enAz } },
      pan: { enabled: !!window.Hammer, mode: 'x', modifierKey: 'shift' },
      zoom: { mode: 'x', drag: { enabled: true, backgroundColor: 'rgba(148,163,184,.18)', borderColor: R.cizgi, borderWidth: 1 },
        pinch: { enabled: !!window.Hammer }, wheel: { enabled: true, modifierKey: 'ctrl' } } } };
  }
  function zoomDugmeleri() {
    document.querySelectorAll('[data-osos-sifirla]').forEach((b) => {
      b.classList.toggle('hidden', !zoomVar);
      b.onclick = () => { const g = grafik[b.dataset.ososSifirla]; if (g && g.resetZoom) g.resetZoom(); };
    });
    const ip = document.getElementById('ososZoomIpucu'); if (ip) ip.classList.toggle('hidden', !zoomVar);
  }

  // ---------- görünüm ----------
  const TESIS_AD = { aassm: 'AASSM', buz: 'Buz Sporları', buca: 'Buca SYK' };
  const guvenRenk = { iyi: '#1f9d6b', orta: '#d9962b', 'zayıf': '#d64545', 'ortalama yeterli': '#1f9d6b', 'model yok': '#94a3b8', yetersiz: '#94a3b8' };
  const kart = (b, d, alt) => `<div class="glass-card p-4"><div class="text-[11px] text-slate-400">${b}</div><div class="text-2xl font-bold mt-1 text-white">${d}</div><div class="text-[11px] text-slate-500 mt-1">${alt}</div></div>`;
  const bos = (m) => `<div class="glass-card rounded-lg p-6 text-sm text-slate-300 space-y-2">${m}</div>`;

  async function panel(tesis, el) {
    Object.values(grafik).forEach((g) => g && g.destroy()); Object.keys(grafik).forEach((k) => delete grafik[k]);
    if (st.tesis !== tesis) st = { tesis, secim: null, hafta: 0 };
    const zoomSoz = zoomYukle();
    if (durum !== 'hazir') { el.innerHTML = '<div class="text-sm text-slate-400 p-4">OSOS verisi açılıyor…</div>'; await veriYukle(); }
    if (st.tesis !== tesis) return;   // bu arada başka tesis seçildi
    if (durum === 'parola') { el.innerHTML = bos('Bu görünüm ISO parolasıyla açılır. ISO 50001 sekmesine parolayla girin.'); return; }
    if (durum === 'yok') { el.innerHTML = bos('Yayında OSOS verisi yok. ARİL\'den indirilen saatlik tüketim dosyaları <a class="underline" href="araclar/osos-yukle.html">OSOS yükleme aracıyla</a> şifrelenip yayına alınır.'); return; }
    if (durum === 'hata') { el.innerHTML = bos(esc(hata)); return; }
    const tumu = Object.entries(V.tesisatlar || {});
    const liste = tumu.filter(([, T]) => T.iso_tesis === tesis).map(([no, T]) => ({ no, T, ad: T.etiket || 'Adsız tesisat' })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
    if (!liste.length) {
      const isaretsiz = tumu.filter(([, T]) => T.saatlik_uzun && !T.iso_tesis).length;
      el.innerHTML = bos(`${esc(TESIS_AD[tesis] || tesis)} için ISO tesisi seçilmiş OSOS tesisatı yok.${isaretsiz ? ` Yayındaki veride uzun saatlik işaretli ama tesisi seçilmemiş ${isaretsiz} tesisat var.` : ''}</p>
        <p><a class="underline" href="araclar/osos-yukle.html">OSOS yükleme aracında</a> parolayı yazın; önizleme tablosunda her tesisata panel adını ve ISO tesisini seçip <b>Yayına al</b> deyin (yeni dosya gerekmez).`);
      return;
    }
    const secenek = liste.length > 1 ? [{ no: 'toplam', ad: `${TESIS_AD[tesis] || tesis} toplamı` }, ...liste] : liste;
    if (!st.secim || !secenek.some((x) => x.no === st.secim)) st.secim = secenek[0].no;
    const sec = secenek.find((x) => x.no === st.secim);
    const T = sec.no === 'toplam' ? toplamTesisat(liste.map((x) => x.T)) : sec.T;
    const gunler = Object.keys(T.gunluk || {}).sort();
    const yuk = yukGostergesi(T);
    await Promise.race([zoomSoz, new Promise((ok) => setTimeout(ok, 4000))]);   // yavaş bağlantıda grafikleri bekletme
    if (st.tesis !== tesis || st.secim !== sec.no) return;

    el.innerHTML = `<div class="space-y-4">
      <p class="text-xs text-slate-400">GDZ ARİL saatlik tüketim verisi (OSOS, şebekeden çekiş). Çatı GES'inin tesiste tüketilen kısmı bu sayaçlarda görünmez. Değerler bilgi amaçlıdır, tahakkuka esas değildir.</p>
      <div class="flex flex-wrap gap-1">${secenek.map((x) => `<button data-osos-secim="${esc(x.no)}" class="px-2.5 py-1 rounded-md text-[11px] font-semibold ${x.no === st.secim ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-300 hover:text-white'}">${esc(x.ad)}</button>`).join('')}</div>
      <section class="olcum-seridi grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
        ${kart('Dönem tüketimi', `${tr(gunler.reduce((t, g) => t + T.gunluk[g], 0) / 1000, 1)} <span class="text-sm font-medium text-slate-400">MWh</span>`, `${tarih(gunler[0])} – ${tarih(gunler[gunler.length - 1])}, ${gunler.length} gün`)}
        ${kart('Ortalama güç ve gece tabanı', yuk ? `${tr(yuk.ortalamaKw, 1)} <span class="text-sm font-medium text-slate-400">kW</span>` : '—', yuk ? `Gece (01–05) ${tr(yuk.geceKw, 1)} kW; ortalamaya oranı ${yuzde(yuk.tabanOrani)}` : 'Saatlik veri yok')}
        ${kart('En yüksek saat', yuk ? `${tr(yuk.enYuksekKw, 1)} <span class="text-sm font-medium text-slate-400">kW</span>` : '—', yuk && yuk.enYuksekZaman ? `${tarih(yuk.enYuksekZaman.gun)} ${String(yuk.enYuksekZaman.saat).padStart(2, '0')}:00; yük faktörü ${tr(yuk.yukFaktoru, 2)}` : '')}
        ${kart('Hafta sonu ve tatil', yuk && yuk.tatilOrani != null ? yuzde(yuk.tatilOrani) : '—', yuk ? `İş gününe göre günlük tüketim (${tr(yuk.tatilKwh)} / ${tr(yuk.isGunuKwh)} kWh)` : '')}
      </section>
      <div class="glass-card rounded-lg p-4"><div class="flex flex-wrap items-baseline justify-between gap-2 mb-1"><h3 class="text-sm font-semibold text-white">Günlük tüketim ve EnPG ön modeli</h3><span class="flex flex-wrap items-center gap-2"><span id="ososModelOzet" class="text-[11px] text-slate-400">Hava verisi alınıyor…</span><button data-osos-sifirla="gun" class="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-slate-300 hover:text-white hidden">Yakınlaştırmayı sıfırla</button><button id="ososExcel" class="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-slate-300 hover:text-white">Excel olarak indir</button></span></div>
        <p id="ososZoomIpucu" class="hidden text-[11px] text-slate-500 mb-1">Yakınlaştırmak için grafikte bir aralığı fareyle sürükleyin; telefonda iki parmakla açın. Ctrl ile tekerlek de yakınlaştırır, Shift ile sürüklemek kaydırır.</p>
        <div class="h-64"><canvas id="chOsosGun"></canvas></div>
        <div id="ososModel" class="mt-2 text-[11px] text-slate-400"></div></div>
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="glass-card rounded-lg p-4"><div class="flex flex-wrap items-baseline justify-between gap-2 mb-1"><h3 class="text-sm font-semibold text-white">Ortalama günlük yük eğrisi</h3><span class="text-[11px] text-slate-400">${yuk ? `İş günü tepe saati ${String(yuk.tepeSaat).padStart(2, '0')}:00` : ''}</span></div><div class="h-56"><canvas id="chOsosProfil"></canvas></div></div>
        <div class="glass-card rounded-lg p-4"><div class="flex flex-wrap items-center justify-between gap-2 mb-1"><h3 class="text-sm font-semibold text-white">Saatlik tüketim, 7 gün</h3><span class="flex items-center gap-1 text-[11px] text-slate-400"><button data-osos-hafta="1" class="px-2 py-0.5 rounded bg-slate-800 hover:text-white">‹ önceki</button><span id="ososHafta"></span><button data-osos-hafta="-1" class="px-2 py-0.5 rounded bg-slate-800 hover:text-white">sonraki ›</button><button data-osos-sifirla="hafta" class="hidden px-2 py-0.5 rounded bg-slate-800 hover:text-white">Sıfırla</button></span></div><div class="h-56"><canvas id="chOsosHafta"></canvas></div></div>
      </section>
      ${tabloAylik(liste)}
      ${gecmisHtml(tesis, liste, sec)}
      ${gazHtml(tesis)}
      <details class="glass-card rounded-lg p-4 text-xs text-slate-400"><summary class="cursor-pointer text-slate-200 font-semibold">Yöntem ve sınırlar</summary><div class="mt-2 space-y-1.5">
        <p>EnPG ön modeli günlük kWh üzerinedir. Aday değişkenler soğutma derece-gün (CDD, taban ${TABAN.cdd} °C), ısıtma derece-gün (HDD, taban ${TABAN.hdd} °C) ve iş günüdür (hafta içi, resmî tatil değil). Tüm katsayıların t değeri 2'den büyük, derece-gün katsayısı pozitif modeller arasında ayarlı R² en yüksek olan seçilir. Tüketimde belirgin bir dönem değişimi varsa (ör. buz sezonu) sezon değişkenli model, ayarlı R²'yi en az 0,15 artırırsa seçilir. Hiçbiri geçmezse gösterge günlük ortalamadır.</p>
        <p>Mesai ayrımlı model saatlik veriyle kurulur: mesai (${String(MESAI.bas).padStart(2, '0')}:00–${String(MESAI.son).padStart(2, '0')}:00) ve mesai dışı tüketim ayrı ayrı, kendi saatlerinin derece-saatiyle (saatlik sıcaklıktan CDH ve HDH, °C·saat) ve iş günüyle modellenir; günlük tahmin iki parçanın toplamıdır. Mesai saatinde klima ve aydınlatma, mesai dışında taban yük çalıştığı için günlük ortalama sıcaklıktan daha doğru bir bağ verir. Günlük modelle aynı günlerde ayarlı R² ve CV(RMSE) karşılaştırılır.</p>
        <p>Güven: ayarlı R² ≥ 0,75 ve CV(RMSE) &lt; %20 iyi; biri sağlanıyorsa orta. Model aynı dönemin verisiyle kurulduğu için gerçekleşen ile model arasındaki fark burada sapma değildir. Resmî referansa (EnRÇ 2025) göre aylık sapma yukarıdaki aylık geçmiş bölümündedir; ARİL'de saatlik veri Temmuz 2026'dan başlar.</p>
        <p>Saatlik değerler yükleme aracında "Uzun saatlik" işaretli tesisatlarda 400 gün, diğerlerinde 35 gün tutulur; günlük toplamlar kalıcıdır. Toplam görünümünde yalnız tüm tesisatların verisi olan günler toplanır.</p>
        <p>Hava: <a class="underline" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> arşivi (CC BY 4.0), İzmir günlük ortalama sıcaklık. Arşiv birkaç gün geriden gelir; sıcaklığı olmayan günler modele girmez.</p></div></details></div>`;

    el.querySelectorAll('[data-osos-secim]').forEach((b) => { b.onclick = () => { st.secim = b.dataset.ososSecim; st.hafta = 0; panel(tesis, el); }; });
    el.querySelectorAll('[data-osos-hafta]').forEach((b) => { b.onclick = () => { st.hafta = Math.max(0, st.hafta + Number(b.dataset.ososHafta)); haftaCiz(T); }; });
    const xb = document.getElementById('ososExcel');
    if (xb) xb.onclick = () => excelIndir(tesis, secenek, sec, T, xb);
    profilCiz(yuk); haftaCiz(T);
    gunlukCiz(T, null); gecmisCiz(); gazCiz(tesis); zoomDugmeleri();
    if (!gunler.length) return;
    try {
      HAVA = await havaGetir(gunler[0], gunler[gunler.length - 1]);
      if (st.tesis !== tesis || !document.body.contains(el)) return;
      const m = modelSec(T.gunluk, HAVA);
      gunlukCiz(T, m); modelYaz(m); zoomDugmeleri();
      // mesai ayrımlı model: saatlik veri ve saatlik sıcaklıkla; aynı günlerde günlük modelle karşılaştırılır
      const sg = Object.keys(T.saatlik || {}).sort();
      if (sg.length >= 21) {
        try {
          const HS = await havaSaatGetir(sg[0], sg[sg.length - 1]);
          if (st.tesis !== tesis || !document.body.contains(el)) return;
          const ms = mesaiModeli(T.saatlik, HS, { sezonBas: m.sezonBas });
          if (ms.model === 'mesai') {
            const ayni = modelSec(Object.fromEntries(ms.gunler.filter((g) => T.gunluk[g] != null).map((g) => [g, T.gunluk[g]])), HAVA);
            gunlukCiz(T, m, ms); modelYaz(m, ms, ayni); zoomDugmeleri();
          }
        } catch (e) {
          const d = document.getElementById('ososModel'); if (d) d.insertAdjacentHTML('beforeend', `<p class="mt-1">Mesai ayrımlı model kurulamadı (${esc(e.message)}).</p>`);
        }
      }
    } catch (e) {
      const o = document.getElementById('ososModelOzet'); if (o) o.textContent = 'Hava verisi alınamadı; model kurulamadı (' + e.message + ').';
    }
  }

  // Model özeti tüm seçenekler (tesis toplamı ve her tesisat) için kurulur; ayrıntılı sayfalar ekrandaki seçenek içindir.
  async function excelIndir(tesis, secenek, sec, Tsec, dugme) {
    const yazi = dugme.textContent; dugme.disabled = true; dugme.textContent = 'Hazırlanıyor…';
    try {
      if (!window.XLSX) await betik(CDN + 'xlsx/0.18.5/xlsx.full.min.js');
      const liste = secenek.filter((x) => x.no !== 'toplam');
      const sec2 = secenek.map((x) => ({ ad: x.ad, T: x.no === sec.no ? Tsec : x.no === 'toplam' ? toplamTesisat(liste.map((y) => y.T)) : x.T }));
      const tum = sec2.flatMap((x) => Object.keys(x.T.gunluk || {})).sort();
      let hava = {};
      if (tum.length) { try { hava = await havaGetir(tum[0], tum[tum.length - 1]); } catch (e) { hava = HAVA || {}; } }
      sec2.forEach((x) => { x.m = Object.keys(x.T.gunluk || {}).length ? modelSec(x.T.gunluk, hava) : null; });
      const tumS = sec2.flatMap((x) => Object.keys(x.T.saatlik || {})).sort();
      let havaS = null;
      if (tumS.length >= 21) { try { havaS = await havaSaatGetir(tumS[0], tumS[tumS.length - 1]); } catch (e) { havaS = null; } }
      if (havaS) sec2.forEach((x) => { const ms = mesaiModeli(x.T.saatlik, havaS, { sezonBas: x.m && x.m.sezonBas }); if (ms.model === 'mesai') x.ms = ms; });
      const bugun = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
      const sayfalar = excelTablolari({ tesis: TESIS_AD[tesis] || tesis, secim: sec.ad, secenekler: sec2, hava, olusturma: bugun });
      const wb = XLSX.utils.book_new();
      for (const s of sayfalar) {
        const ws = XLSX.utils.aoa_to_sheet(s.satirlar);
        const gen = [];
        s.satirlar.forEach((r) => r.forEach((v, j) => { gen[j] = Math.min(60, Math.max(gen[j] || 8, String(v == null ? '' : v).length + 2)); }));
        ws['!cols'] = gen.map((w) => ({ wch: w }));
        XLSX.utils.book_append_sheet(wb, ws, s.ad);
      }
      const ad = ['OSOS', 'EnPG', TESIS_AD[tesis] || tesis, sec.ad, bugun].join('_').replace(/[^0-9A-Za-zÇĞİÖŞÜçğıöşü_-]+/g, '-');
      XLSX.writeFile(wb, ad + '.xlsx');
      dugme.textContent = yazi;
    } catch (e) {
      dugme.textContent = 'İndirilemedi, yeniden deneyin';
      console.error(e);
    } finally { dugme.disabled = false; }
  }

  function tabloAylik(liste) {
    const aylar = [...new Set(liste.flatMap((x) => Object.keys(aylik(x.T.gunluk))))].sort();
    if (!aylar.length) return '';
    const etiket = (k) => `${AY[+k.slice(5) - 1]} ${k.slice(2, 4)}`;
    const satir = liste.map((x) => { const A = aylik(x.T.gunluk), top = aylar.reduce((t, k) => t + (A[k] || 0), 0); return { x, A, top }; }).sort((a, b) => b.top - a.top);
    return `<div class="glass-card rounded-lg overflow-hidden"><div class="px-4 py-2 text-sm font-semibold text-white">Aylık tüketim (kWh)</div><div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:${300 + aylar.length * 80}px">
      <thead class="text-[11px] text-slate-400"><tr><th class="px-3 py-2 text-left">Tesisat</th>${aylar.map((k) => `<th class="px-3 text-right">${etiket(k)}</th>`).join('')}<th class="px-3 text-right">Toplam</th></tr></thead>
      <tbody>${satir.map(({ x, A, top }) => `<tr class="border-t border-slate-800/70"><td class="px-3 py-2 text-slate-100">${esc(x.ad)}</td>${aylar.map((k) => `<td class="px-3 text-right">${tr(A[k])}</td>`).join('')}<td class="px-3 text-right font-semibold">${tr(top)}</td></tr>`).join('')}</tbody></table></div>
      <p class="px-4 py-2 text-[11px] text-slate-500">Yarım kalan ilk ve son aylar ay toplamı değildir.</p></div>`;
  }

  // ---------- aylık geçmiş (FRM.06.03 ve EnRÇ 2025; osos-gecmis.js) ----------
  const OG = () => (typeof window !== 'undefined' && window.OsosGecmis) || null;
  const YIL_RENK = ['#cbd5e1', '#94a3b8', '#64748b'];
  const yilRenk = (i, n, R) => (i === n - 1 ? R.cizgi : YIL_RENK[Math.max(0, YIL_RENK.length - (n - 1 - i))]);
  const isaretli = (o) => (o == null || !isFinite(o) ? '—' : `${o > 0 ? '+' : o < 0 ? '−' : ''}%${tr(Math.abs(o) * 100, 0)}`);
  const ayEt = (k) => `${AY[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
  let GC = null;   // çizim için hazırlanan aylık geçmiş verisi

  function gecmisHtml(tesis, liste, sec) {
    GC = null;
    const G = V && V.aylik_gecmis, O = OG();
    if (!G || !O) return `<div class="glass-card rounded-lg p-4 text-xs text-slate-400"><span class="text-slate-200 font-semibold">Aylık geçmiş ve 2025 referansı</span> henüz yüklenmedi. <a class="underline" href="araclar/osos-yukle.html">OSOS yükleme aracında</a> FRM.06.03 Enerji Görünümü formunu ve EnRÇ 2025 dosyasını seçip yayına alın.</div>`;
    const uyeler = (sec.no === 'toplam' ? liste : [sec]).map((x) => ({ no: x.no, ad: x.ad, gunluk: x.T.gunluk }));
    const nolar = uyeler.map((u) => u.no).filter((no) => G.seriler[no]);
    const tesisSeri = Object.entries(G.seriler).filter(([, X]) => X.tesis === tesis);
    if (!nolar.length && !tesisSeri.length) return '';
    const S = O.sapmalar(G, uyeler.filter((u) => G.seriler[u.no])), yillar = O.yillar(G).filter((y) => y <= G.ref_yil);
    const adi = (no) => (uyeler.find((u) => u.no === no) || {}).ad || (G.seriler[no] || {}).ad || 'tesisat';
    const tam = S.satirlar.filter((r) => r.tam && r.ref != null);
    const topRef = tam.reduce((t, r) => t + r.ref, 0), topGer = tam.reduce((t, r) => t + r.gercek, 0);
    const turAd = { regresyon: 'regresyon (CDD)', ayni_ay: `${G.ref_yil} aynı ay`, karisik: 'karma' };
    const yilT = Object.fromEntries(yillar.map((y) => [y, O.yilToplam(G, nolar, y)]));
    GC = { yillar, yilT, S, refYil: G.ref_yil };
    const disarida = [...new Set([...S.disarida, ...yillar.flatMap((y) => yilT[y].disarida)])];
    const kayYil = (X, y) => (X.kaynak[y] === 'form' ? '<span class="text-slate-500" title="FRM.06.03 formundan">*</span>' : '');
    const yillik = tesisSeri.map(([no, X]) => ({ no, X, aril: !!(V.tesisatlar || {})[no] })).sort((a, b) => (b.aril - a.aril) || a.X.ad.localeCompare(b.X.ad, 'tr'));
    return `<div class="glass-card rounded-lg p-4 space-y-3">
      <div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">Aylık geçmiş ve ${G.ref_yil} referansına göre sapma</h3>
        <span class="text-[11px] text-slate-400">${tam.length ? `${tam.length} tam ARİL ayı: gerçekleşen ${tr(topGer)} kWh, referans ${tr(topRef)} kWh, sapma ${isaretli(topRef ? topGer / topRef - 1 : null)}` : 'Referansla karşılaştırılacak tam ARİL ayı yok'}</span></div>
      ${nolar.length ? `<div class="h-64"><canvas id="chOsosGecmis"></canvas></div>` : `<p class="text-xs text-slate-400">Seçili tesisatın geçmiş serisi yok.</p>`}
      ${S.satirlar.length ? `<div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:620px"><thead class="text-[11px] text-slate-400"><tr><th class="px-3 py-2 text-left">Ay</th><th class="px-3 text-right">Referans (kWh)</th><th class="px-3 text-right">Gerçekleşen, ARİL (kWh)</th><th class="px-3 text-right">Sapma (kWh)</th><th class="px-3 text-right">Oran</th><th class="px-3 text-left">Durum</th><th class="px-3 text-left">Referans türü</th></tr></thead>
        <tbody>${S.satirlar.map((r) => !r.tam ? `<tr class="border-t border-slate-800/70 text-slate-500"><td class="px-3 py-2">${ayEt(r.ay)}</td><td class="px-3" colspan="6">Ay tamamlanmadı, karşılaştırılmadı</td></tr>`
          : r.ref == null ? `<tr class="border-t border-slate-800/70 text-slate-500"><td class="px-3 py-2">${ayEt(r.ay)}</td><td class="px-3" colspan="6">Referans yok</td></tr>`
          : `<tr class="border-t border-slate-800/70"><td class="px-3 py-2 text-slate-100">${ayEt(r.ay)}</td><td class="px-3 text-right">${tr(r.ref)}</td><td class="px-3 text-right">${tr(r.gercek)}</td><td class="px-3 text-right">${r.sapma > 0 ? '+' : r.sapma < 0 ? '−' : ''}${tr(Math.abs(r.sapma))}</td><td class="px-3 text-right">${isaretli(r.oran)}</td><td class="px-3">${r.gerekce ? '<span class="text-amber-300">Gerekçe gerekli</span>' : '<span class="text-emerald-300">Uygun</span>'}</td><td class="px-3 text-slate-400">${turAd[r.tur] || '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${disarida.length ? `<p class="text-[11px] text-slate-400">Karşılaştırmaya ya da yıl toplamına girmeyen (o yıl ya da ay verisi eksik): ${disarida.map((no) => esc(adi(no))).join(', ')}.</p>` : ''}
      ${yillik.length ? `<div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:${260 + yillar.length * 90}px"><thead class="text-[11px] text-slate-400"><tr><th class="px-3 py-2 text-left">Yıllık elektrik (kWh)</th>${yillar.map((y) => `<th class="px-3 text-right">${y}</th>`).join('')}<th class="px-3 text-left">${G.ref_yil} referans türü</th></tr></thead>
        <tbody>${yillik.map(({ no, X, aril }) => `<tr class="border-t border-slate-800/70${nolar.includes(no) ? '' : ' text-slate-400'}"><td class="px-3 py-2 ${nolar.includes(no) ? 'text-slate-100 font-semibold' : ''}">${esc(X.ad)}${aril ? '' : ' <span class="text-[11px] text-slate-500">(ARİL\'de yok)</span>'}</td>${yillar.map((y) => `<td class="px-3 text-right">${tr(O.toplam(X.yillar[y]))}${kayYil(X, y)}</td>`).join('')}<td class="px-3 text-slate-400">${X.ref.tur === 'regresyon' ? `regresyon, R² ${tr(X.ref.r2, 2)}` : X.ref.tur === 'ayni_ay' ? `${G.ref_yil} aynı ay` : `${G.ref_yil} verisi yok`}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="text-[11px] text-slate-500">${G.kaynak && G.kaynak.enrc ? 'Referans EnRÇ 2025 dosyasının A yöntemidir: tesisatın 2025 regresyonu (kWh = b0 + b1·CDD) R² 0,75 eşiğini geçtiyse ve ayın CDD\'si dosyada varsa regresyon, değilse 2025\'in aynı ayı.' : 'EnRÇ dosyası yüklenmediği için referans 2025\'in aynı ayıdır.'} |Oran| %${tr(S.esik * 100)} üstündeyse gerekçe yazılır (FRM-06-07). 2025 fatura dönemleri takvim ayıyla örtüşmeyebilir, ARİL takvim ayıdır. Yıllık değerlerde * işaretli olanlar FRM.06.03 formundan, diğerleri EnRÇ dosyasından (ISO dosyalarıyla uzlaştırılmış). Yükleme ${tarih((G.olusturma || '').slice(0, 10))}.</p>
    </div>`;
  }

  function gecmisCiz() {
    const c = document.getElementById('chOsosGecmis'); if (!c || !window.Chart || !GC) return;
    if (grafik.gecmis) grafik.gecmis.destroy();
    const R = renk(), n = GC.yillar.length;
    const arilYil = [...new Set(GC.S.satirlar.map((r) => r.ay.slice(0, 4)))];
    const ds = GC.yillar.map((y, i) => ({ type: 'line', label: String(y), data: GC.yilT[y].dahil.length ? GC.yilT[y].aylar : new Array(12).fill(null), borderColor: yilRenk(i, n, R), backgroundColor: yilRenk(i, n, R), borderWidth: i === n - 1 ? 2 : 1.5, pointRadius: 2, tension: 0.2, hidden: i < n - 3, order: 1 }));
    for (const yil of arilYil) {
      const ger = new Array(12).fill(null), ref = new Array(12).fill(null);
      for (const r of GC.S.satirlar) if (r.ay.startsWith(yil) && r.tam && r.ref != null) { ger[+r.ay.slice(5) - 1] = r.gercek; ref[+r.ay.slice(5) - 1] = r.ref; }
      ds.push({ type: 'bar', label: `${yil} ARİL`, data: ger, backgroundColor: R.ana, borderRadius: 2, order: 3 });
      ds.push({ type: 'line', label: `${yil} referans`, data: ref, borderColor: R.model, backgroundColor: R.model, borderDash: [5, 4], borderWidth: 2, pointRadius: 3, spanGaps: false, order: 0 });
    }
    grafik.gecmis = new Chart(c, { data: { labels: AY, datasets: ds }, options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: (t) => `${t.dataset.label}: ${tr(t.parsed.y)} kWh` } } },
      scales: { y: { beginAtZero: true, ticks: { callback: (v) => tr(v) } } } } });
  }

  function gazHtml(tesis) {
    const G = V && V.aylik_gecmis, O = OG(), D = G && G.gaz && G.gaz[tesis];
    if (!O || !D || !Object.keys(D).length) return '';
    const sayac = Object.values(D).sort((a, b) => (O.toplam(b.yillar[Math.max(...Object.keys(b.yillar).map(Number))]) || 0) - (O.toplam(a.yillar[Math.max(...Object.keys(a.yillar).map(Number))]) || 0));
    const yillar = [...new Set(sayac.flatMap((X) => Object.keys(X.yillar)))].map(Number).sort();
    const top = Object.fromEntries(yillar.map((y) => [y, O.gazToplam(sayac, y)]));
    return `<div class="glass-card rounded-lg p-4 space-y-3">
      <div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-white">Doğalgaz tüketimi (sm³)</h3><span class="text-[11px] text-slate-400">${sayac.length} sayaç, ${yillar[0]}–${yillar[yillar.length - 1]}</span></div>
      <div class="h-56"><canvas id="chOsosGaz"></canvas></div>
      <div class="overflow-x-auto"><table class="w-full text-xs" style="min-width:${260 + yillar.length * 90}px"><thead class="text-[11px] text-slate-400"><tr><th class="px-3 py-2 text-left">Sayaç (yıllık sm³)</th>${yillar.map((y) => `<th class="px-3 text-right">${y}</th>`).join('')}</tr></thead>
        <tbody>${sayac.map((X) => `<tr class="border-t border-slate-800/70"><td class="px-3 py-2 text-slate-100">${esc(X.ad)}</td>${yillar.map((y) => `<td class="px-3 text-right">${tr(O.toplam(X.yillar[y]))}</td>`).join('')}</tr>`).join('')}
        ${sayac.length > 1 ? `<tr class="border-t border-slate-700 font-semibold"><td class="px-3 py-2 text-slate-100">Toplam</td>${yillar.map((y) => `<td class="px-3 text-right">${tr(O.toplam(top[y]))}</td>`).join('')}</tr>` : ''}</tbody></table></div>
      <p class="text-[11px] text-slate-500">FRM.06.03 Enerji Görünümü formundaki aylık sm³ değerleri. ARİL yalnız elektrik verir; doğalgazın 2026 değerleri için ayrı kaynak gerekir. Sayaç adı en yeni yılın formundaki gibidir; bazı sayaçlar birden çok binayı besler.</p>
    </div>`;
  }

  function gazCiz(tesis) {
    const c = document.getElementById('chOsosGaz'), G = V && V.aylik_gecmis, O = OG(); if (!c || !window.Chart || !G || !O) return;
    if (grafik.gaz) grafik.gaz.destroy();
    const sayac = Object.values(G.gaz[tesis] || {}), yillar = [...new Set(sayac.flatMap((X) => Object.keys(X.yillar)))].map(Number).sort(), R = renk(), n = yillar.length;
    grafik.gaz = new Chart(c, { type: 'line', data: { labels: AY, datasets: yillar.map((y, i) => ({ label: String(y), data: O.gazToplam(sayac, y), borderColor: yilRenk(i, n, R), backgroundColor: yilRenk(i, n, R), borderWidth: i === n - 1 ? 2 : 1.5, pointRadius: 2, tension: 0.2 })) },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: (t) => `${t.dataset.label}: ${tr(t.parsed.y)} sm³` } } },
        scales: { y: { beginAtZero: true, ticks: { callback: (v) => tr(v) } } } } });
  }

  // İş günü kurum rengiyle dolu; hafta sonu / tatil ayrı bir tonda (deniz yeşili) ve çapraz taralı, iki grup renk körlüğünde de desenle ayrılır.
  function renk() {
    const koyu = typeof koyuMu === 'function' && koyuMu();
    return { ana: typeof TV === 'function' ? TV() : '#211950', tatil: koyu ? '#3fc1b0' : '#13857a', tatilBant: koyu ? 'rgba(63,193,176,.13)' : 'rgba(19,133,122,.09)',
      ikinci: koyu ? '#6f86a8' : '#9db4d1', model: '#d9962b', model2: koyu ? '#6aa8f0' : '#2563b8', cizgi: koyu ? '#e2e8f0' : '#334155', yazi: (window.Chart && Chart.defaults.color) || (koyu ? '#94a3b8' : '#5b6b7e') };
  }
  const desenler = {};
  function tarali(r) {
    if (desenler[r]) return desenler[r];
    if (typeof document === 'undefined') return r;
    const k = document.createElement('canvas'), o = 8; k.width = o; k.height = o;
    const x = k.getContext('2d');
    x.globalAlpha = 0.35; x.fillStyle = r; x.fillRect(0, 0, o, o);
    x.globalAlpha = 1; x.strokeStyle = r; x.lineWidth = 2.2; x.lineCap = 'square';
    x.beginPath(); x.moveTo(0, o); x.lineTo(o, 0); x.moveTo(-o / 2, o / 2); x.lineTo(o / 2, -o / 2); x.moveTo(o / 2, o * 1.5); x.lineTo(o * 1.5, o / 2); x.stroke();
    return (desenler[r] = x.createPattern(k, 'repeat') || r);
  }
  function gunlukCiz(T, m, ms) {
    const c = document.getElementById('chOsosGun'); if (!c || !window.Chart) return;
    if (grafik.gun) grafik.gun.destroy();
    const gunler = Object.keys(T.gunluk).sort(), R = renk(), tahmin = {};
    if (m && m.tahmin) m.gunler.forEach((g, i) => { tahmin[g] = m.tahmin[i]; });
    const tahminM = {}; if (ms && ms.tahmin) ms.gunler.forEach((g, i) => { tahminM[g] = ms.tahmin[i]; });
    grafik.gun = new Chart(c, { data: { labels: gunler.map((g) => `${+g.slice(8)} ${AY[+g.slice(5, 7) - 1]}`), datasets: [
      { type: 'bar', label: 'Gerçekleşen', data: gunler.map((g) => Math.round(T.gunluk[g])), backgroundColor: gunler.map((g) => (isGunu(g) ? R.ana : tarali(R.tatil))),
        borderColor: gunler.map((g) => (isGunu(g) ? R.ana : R.tatil)), borderWidth: gunler.map((g) => (isGunu(g) ? 0 : 1)), borderRadius: 1 },
      ...(m && m.tahmin ? [{ type: 'line', label: 'Model', data: gunler.map((g) => (tahmin[g] == null ? null : Math.round(tahmin[g]))), borderColor: R.model, borderWidth: 1.5, pointRadius: 0, spanGaps: false }] : []),
      ...(ms && ms.tahmin ? [{ type: 'line', label: 'Mesai ayrımlı model', data: gunler.map((g) => (tahminM[g] == null ? null : Math.round(tahminM[g]))), borderColor: R.model2, borderWidth: 1.5, borderDash: [5, 3], pointRadius: 0, spanGaps: false }] : [])] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'bottom', onClick: () => {}, labels: { boxWidth: 12, boxHeight: 12, generateLabels: () => [
            { text: 'İş günü', fillStyle: R.ana, strokeStyle: R.ana, lineWidth: 0, fontColor: R.yazi },
            { text: 'Hafta sonu / tatil', fillStyle: tarali(R.tatil), strokeStyle: R.tatil, lineWidth: 1, fontColor: R.yazi },
            ...(m && m.tahmin ? [{ text: 'Model', fillStyle: R.model, strokeStyle: R.model, lineWidth: 0, fontColor: R.yazi }] : []),
            ...(ms && ms.tahmin ? [{ text: 'Mesai ayrımlı model', fillStyle: R.model2, strokeStyle: R.model2, lineWidth: 0, fontColor: R.yazi }] : [])] } },
          tooltip: { callbacks: { title: (t) => { const g = gunler[t[0].dataIndex]; return `${tarih(g)}, ${GUN_AD[haftaGunu(g)]} (${gunTuru(g)})`; }, label: (t) => `${t.dataset.label}: ${tr(t.parsed.y)} kWh` } }, ...zoomAyar(3) },
        scales: { x: { ticks: { maxTicksLimit: 12 } }, y: { beginAtZero: true, ticks: { callback: (v) => tr(v) } } } } });
  }

  function modelYaz(m, ms, ayni) {
    const o = document.getElementById('ososModelOzet'), d = document.getElementById('ososModel'); if (!o || !d) return;
    if (m.model === 'yetersiz') { o.textContent = 'Model için en az 21 günlük veri gerekir.'; return; }
    o.innerHTML = `<span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full" style="background:${guvenRenk[m.guven] || '#94a3b8'}"></span>${esc(m.guven)}${m.model !== 'ortalama' ? `, ayarlı R² ${tr(m.r2Ayarli, 2)}` : ''}, CV(RMSE) ${m.cv == null ? '—' : yuzde(m.cv)}</span>`;
    const ack = m.model === 'sezon' ? `Sezon ${tarih(m.sezonBas)} tarihinde başlıyor (tüketimdeki kırılmadan bulundu). Sezon içinde ve dışında CDD eğimi ayrıdır.`
      : m.model === 'ortalama' ? 'Sıcaklık ve iş günü anlamlı bir etken çıkmadı; gösterge günlük ortalama tüketimdir.'
      : `Değişkenler: ${m.degisken.map((a) => (a === 'İş' ? 'iş günü (1/0)' : a)).join(', ')}.`;
    let ek = '';
    if (ms && ms.model === 'mesai') {
      const fark = ayni && ayni.model !== 'yetersiz' ? ms.r2Ayarli - (ayni.model === 'ortalama' ? 0 : ayni.r2Ayarli) : null;
      const sonuc = fark == null ? '' : fark >= 0.02 ? 'Mesai ayrımlı model tüketimi daha iyi açıklıyor.' : fark > -0.02 ? 'İki model benzer; günlük model yeterli.' : 'Günlük model daha iyi açıklıyor.';
      const parcaDenklem = (p) => esc(denklem(Object.assign({}, p, { model: p.degisken.length ? 'regresyon' : 'ortalama' })));
      ek = `<div class="mt-3 pt-2 border-t border-slate-800"><p><b class="text-slate-200">Mesai ayrımlı model (saatlik sıcaklıkla):</b> mesai (${esc(ms.mesai.saat)}) ve mesai dışı tüketim, kendi saatlerinin derece-saatiyle (CDH, HDH, °C·saat) ayrı modellenip toplanır.</p>
        <p class="mt-1">Mesai: <span class="font-mono text-slate-200">${parcaDenklem(ms.mesai)}</span></p>
        <p>Mesai dışı: <span class="font-mono text-slate-200">${parcaDenklem(ms.disi)}</span></p>
        <p class="mt-1">Aynı ${ms.n} günde: mesai ayrımlı ayarlı R² <b class="text-slate-200">${tr(ms.r2Ayarli, 2)}</b>, CV(RMSE) ${yuzde(ms.cv)} (${esc(ms.guven)}); günlük model ${ayni && ayni.model !== 'yetersiz' ? `ayarlı R² ${ayni.model === 'ortalama' ? '0,00' : tr(ayni.r2Ayarli, 2)}, CV(RMSE) ${ayni.cv == null ? '—' : yuzde(ayni.cv)}` : '—'}. ${sonuc}</p></div>`;
    }
    d.innerHTML = `<p><b class="text-slate-200">Önerilen EnPG (kWh/gün):</b> <span class="font-mono text-slate-200">${esc(denklem(m))}</span></p><p class="mt-1">${ack} ${m.n} günle kuruldu. Ön modeldir: resmî referans dönemi belirlenince yeniden kurulmalı.</p>${ek}`;
  }

  function profilCiz(yuk) {
    const c = document.getElementById('chOsosProfil'); if (!c || !window.Chart || !yuk) return;
    const R = renk();
    grafik.profil = new Chart(c, { type: 'line', data: { labels: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')), datasets: [
      { label: 'İş günü', data: yuk.profilIs, borderColor: R.ana, backgroundColor: R.ana, borderWidth: 2, pointRadius: 0, tension: 0.2 },
      ...(yuk.profilTatil ? [{ label: 'Hafta sonu / tatil', data: yuk.profilTatil, borderColor: R.tatil, backgroundColor: R.tatil, borderWidth: 2, pointRadius: 0, tension: 0.2 }] : []),
      { label: 'Gece tabanı', data: new Array(24).fill(yuk.geceKw), borderColor: R.cizgi, borderDash: [4, 4], borderWidth: 1, pointRadius: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: (t) => `${t.dataset.label}: ${tr(t.parsed.y, 1)} kW` } } },
        scales: { y: { beginAtZero: true, title: { display: true, text: 'kW' } } } } });
  }

  function haftaCiz(T) {
    const c = document.getElementById('chOsosHafta'), et = document.getElementById('ososHafta'); if (!c || !window.Chart) return;
    if (grafik.hafta) grafik.hafta.destroy();
    const gunler = Object.keys(T.saatlik || {}).sort();
    if (!gunler.length) { if (et) et.textContent = 'saatlik veri yok'; return; }
    const enCok = Math.max(0, Math.ceil(gunler.length / 7) - 1); st.hafta = Math.min(st.hafta, enCok);
    const son = gunler.length - st.hafta * 7, secili = gunler.slice(Math.max(0, son - 7), son);
    if (et) et.textContent = `${tarih(secili[0])} – ${tarih(secili[secili.length - 1])}`;
    const R = renk(), etiket = [], deger = [];
    secili.forEach((g) => T.saatlik[g].forEach((x, h) => { etiket.push(h === 0 ? `${+g.slice(8)} ${AY[+g.slice(5, 7) - 1]}` : `${+g.slice(8)} ${AY[+g.slice(5, 7) - 1]} ${String(h).padStart(2, '0')}:00`); deger.push(x); }));
    const tatilGun = secili.map((g) => !isGunu(g)), tatilSaat = (i) => tatilGun[Math.floor(i / 24)];
    const bant = { id: 'ososTatilBandi', beforeDatasetsDraw(ch) {
      const { ctx, chartArea: A, scales: { x } } = ch; if (!A) return;
      ctx.save(); ctx.font = `600 11px ${Chart.defaults.font.family}`; ctx.textBaseline = 'top';
      secili.forEach((g, d) => {
        if (!tatilGun[d]) return;
        const x0 = Math.max(A.left, x.getPixelForValue(d * 24) - (d ? 0.5 * (x.getPixelForValue(1) - x.getPixelForValue(0)) : 0));
        const x1 = Math.min(A.right, x.getPixelForValue(d * 24 + 23) + 0.5 * (x.getPixelForValue(1) - x.getPixelForValue(0)));
        if (x1 <= x0) return;   // yakınlaştırınca görünür alanın dışında kalan gün
        ctx.fillStyle = R.tatilBant; ctx.fillRect(x0, A.top, x1 - x0, A.bottom - A.top);
        ctx.fillStyle = R.tatil; ctx.fillRect(x0, A.top, x1 - x0, 2);
        const yazi = tatilMi(g) ? 'Tatil' : GUN_AD[haftaGunu(g)];
        if (ctx.measureText(yazi).width + 8 < x1 - x0) ctx.fillText(yazi, x0 + 4, A.top + 5);
      });
      ctx.restore();
    } };
    grafik.hafta = new Chart(c, { type: 'line', plugins: [bant], data: { labels: etiket, datasets: [{ label: 'kWh (saatlik)', data: deger, borderColor: R.ana, backgroundColor: R.ana, borderWidth: 1.4, pointRadius: 0, spanGaps: false,
        segment: { borderColor: (s) => (tatilSaat(s.p0DataIndex) && tatilSaat(s.p1DataIndex) ? R.tatil : R.ana) } }] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: true, position: 'bottom', onClick: () => {}, labels: { boxWidth: 12, boxHeight: 12, generateLabels: () => [
            { text: 'İş günü', fillStyle: R.ana, strokeStyle: R.ana, lineWidth: 0, fontColor: R.yazi },
            ...(tatilGun.some(Boolean) ? [{ text: 'Hafta sonu / tatil (gölgeli)', fillStyle: R.tatil, strokeStyle: R.tatil, lineWidth: 0, fontColor: R.yazi }] : [])] } },
          tooltip: { callbacks: { title: (t) => { const i = t[0].dataIndex, g = secili[Math.floor(i / 24)]; return `${tarih(g)} ${String(i % 24).padStart(2, '0')}:00, ${GUN_AD[haftaGunu(g)]} (${gunTuru(g)})`; }, label: (t) => `${tr(t.parsed.y, 1)} kWh` } }, ...zoomAyar(6) },
        // yakınlaştıkça etiket sıklaşır: 2 günden azında 3 saatte, yarım günden azında her saat
        scales: { x: { ticks: { autoSkip: false, maxRotation: 0, callback(v) { const ad = this.max - this.min, adim = ad <= 12 ? 1 : ad <= 48 ? 3 : 24;
          return v % adim ? '' : v % 24 === 0 && adim === 24 ? etiket[v] : v % 24 === 0 ? etiket[v].split(' ').slice(0, 2).join(' ') : `${String(v % 24).padStart(2, '0')}:00`; } } }, y: { beginAtZero: true } } } });
  }

  // Özet'teki ISO tesis haritası (isoharita.js) aynı çözülmüş veriyi kullanır; parola yoksa ya da açılamazsa null
  async function veriAl() { await veriYukle(); return durum === 'hazir' ? V : null; }

  return Object.assign(hesap, { panel, veriAl, durum: () => durum, sifirla() { V = null; durum = 'bos'; yukleme = null; } });
});
