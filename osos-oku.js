/* GDZ ARİL OSOS dışa aktarım okuyucu (yük profili, tüketim, abone listesi).
 * Tarayıcıda araclar/osos-yukle.html, Node'da scripts/osos_oku_test.js (ve ileride yerel toplayıcı) aynı kodu kullanır.
 * Girdi: sayfa matrisi (satır dizisi; Excel için SheetJS sheet_to_json header:1, CSV için csvMatris).
 * Çıktı: data/osos.enc.json içindeki düz veri (tarayıcıda parolayla şifrelenir; DÜZ HALİ ASLA YAYINLANMAZ).
 * ARİL'de görülen biçim (11.12.2026): Yük Profili 15 dk; "Profil Tarihi" = "10/Aralık/2026 00:15"; "T Toplam Çekiş/Veriş" ENDEKS
 * (kümülatif, "4.821,208"); "Çarpanlı?" işaretlenmezse değerler sekonderdir (çarpanla çarpılmalı). Tüketim ekranı Saat/Gün/Ay/Yıl
 * periyotlu doğrudan tüketim verir ("Aktif Çekiş", "Aktif Veriş"). Değerler bilgi amaçlıdır, tahakkuka esas değildir.
 */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m; else kok.OsosOku = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SAATLIK_GUN = 35;            // saatlik dizi bu kadar gün tutulur (dosya boyu: ~200 tesisat × 35 gün × 24 saat)
  const UZUN_GUN = 400;              // "saatlik geçmişi uzun tut" işaretli tesisatlar (ör. ISO 50001 EnPG için) bu kadar gün tutulur
  const ISO_TESIS = ['aassm', 'buz', 'buca'];   // ISO 50001 sekmesindeki tesis kimlikleri (iso.js)
  const KAYNAK = 'GDZ ARİL OSOS (bilgi amaçlı, tahakkuka esas değil)';
  const iki = (n) => String(n).padStart(2, '0');
  const gunAnahtar = (y, a, g) => `${y}-${iki(a)}-${iki(g)}`;
  const yuvarla = (x, n) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);
  const sade = (s) => String(s == null ? '' : s).toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
    .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a').replace(/î/g, 'i').replace(/[^a-z0-9]/g, '');
  const AY_AD = { ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12,
    oca: 1, sub: 2, nis: 4, haz: 6, tem: 7, agu: 8, eyl: 9, eki: 10, kas: 11, ara: 12,
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const ayNo = (t) => { const k = sade(t); return AY_AD[k] || (k.length >= 3 ? AY_AD[k.slice(0, 3)] : null) || null; };

  // ---------- sayı ----------
  /** "4.821,208" (virgül ondalık) ya da "4821.208" (nokta ondalık). Excel sayıları olduğu gibi. */
  function sayi(x, ondalik) {
    if (x == null || typeof x === 'boolean') return null;
    if (typeof x === 'number') return isFinite(x) ? x : null;
    let t = String(x).trim().replace(/[\s ]/g, '').replace(/k?wh$/i, '');
    if (!t || /^[-–—]+$/.test(t)) return null;
    t = ondalik === 'virgul' ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? +t : null;
  }
  /** Metin değerlerden ondalık ayıracını tahmin eder: 'virgul' | 'nokta' | 'belirsiz' (yalnız "1.234" gibi değerler). */
  function ondalikTahmin(degerler) {
    let virgul = 0, ingiliz = 0, nokta3 = 0, noktaDiger = 0;
    for (const v of degerler) {
      if (typeof v !== 'string') continue;
      const t = v.trim();
      if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(t)) ingiliz++;
      else if (t.includes(',')) virgul++;
      else { const m = t.match(/\.(\d+)$/); if (m) (m[1].length === 3 && /^-?\d{1,3}(\.\d{3})+$/.test(t) ? nokta3++ : noktaDiger++); }
    }
    if (ingiliz && !virgul) return 'nokta';
    if (virgul) return 'virgul';
    if (noktaDiger) return 'nokta';
    return nokta3 ? 'belirsiz' : 'nokta';
  }

  // ---------- zaman (her şey yerel saat; dakika cinsinden "mutlak" değer, saat dilimi dönüşümü yok) ----------
  const mutlak = (y, a, g, dk) => Date.UTC(y, a - 1, g) / 60000 + dk;
  function parcala(m) {   // mutlak dakika → {gun:'YYYY-MM-DD', saat:0..23, y, a}
    const d = new Date(m * 60000);
    return { gun: gunAnahtar(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()), saat: d.getUTCHours(), y: d.getUTCFullYear(), a: d.getUTCMonth() + 1 };
  }
  function tarihGecerli(y, a, g) { const d = new Date(Date.UTC(y, a - 1, g)); return y >= 2000 && y <= 2100 && d.getUTCMonth() === a - 1 && d.getUTCDate() === g; }
  /** Tarih (+ varsa saat) → { dk: mutlak dakika, saatVar } ya da null. Excel seri günü, Date, "10/Aralık/2026 00:15", "10.12.2026 00:15", "2026-12-10T00:15". */
  function zaman(x) {
    if (x == null || x === '') return null;
    if (x instanceof Date) return isNaN(x) ? null : { dk: mutlak(x.getFullYear(), x.getMonth() + 1, x.getDate(), x.getHours() * 60 + x.getMinutes()), saatVar: true };
    if (typeof x === 'number') {
      if (!(x > 20000 && x < 80000)) return null;
      const t = Math.round(x * 1440), gun = Math.floor(t / 1440);
      return { dk: (gun - 25569) * 1440 + (t - gun * 1440), saatVar: x % 1 !== 0 };
    }
    const s = String(x).trim();
    let y, a, g, m = s.match(/^(\d{1,2})[./\- ]+([A-Za-zÇĞİÖŞÜçğıöşü]+|\d{1,2})[./\- ]+(\d{4})(.*)$/);
    if (m) { g = +m[1]; a = /^\d+$/.test(m[2]) ? +m[2] : ayNo(m[2]); y = +m[3]; }
    else if ((m = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(.*)$/))) { y = +m[1]; a = +m[2]; g = +m[3]; }
    else return null;
    if (!a || !tarihGecerli(y, a, g)) return null;
    const k = (m[4] || '').match(/^[ T,]+(\d{1,2})[:.](\d{2})/);
    if (!k) return { dk: mutlak(y, a, g, 0), saatVar: false };
    const sa = +k[1], dkk = +k[2];
    if (sa > 24 || dkk > 59 || (sa === 24 && dkk > 0)) return null;
    return { dk: mutlak(y, a, g, sa * 60 + dkk), saatVar: true };
  }
  /** Ayrı saat sütunu: "13:00", "13", "13:00-14:00", Excel saat kesri (0.5416) → gün içi dakika. */
  function saatDk(x) {
    if (x == null || x === '') return null;
    if (typeof x === 'number') { if (x >= 0 && x < 1) return Math.round(x * 1440); if (Number.isInteger(x) && x >= 0 && x <= 24) return x * 60; return null; }
    const m = String(x).trim().match(/(\d{1,2})(?:[:.](\d{2}))?/);
    if (!m) return null;
    const s = +m[1], d = m[2] ? +m[2] : 0;
    return s > 24 || d > 59 ? null : s * 60 + d;
  }
  /** Geniş biçimde saat başlığı ("00:00", "1", "Saat 1", "00-01") → dakika; değilse null. */
  function saatBaslik(h) {
    if (typeof h === 'number') return h >= 0 && h < 1 ? Math.round(h * 1440) : Number.isInteger(h) && h >= 0 && h <= 24 ? h * 60 : null;
    const m = String(h == null ? '' : h).trim().match(/^(?:saat\s*|h\s*)?(\d{1,2})(?:[:.](\d{2}))?(?:\s*[-–]\s*\d{1,2}(?:[:.]\d{2})?)?$/i);
    return m && +m[1] <= 24 ? +m[1] * 60 + (m[2] ? +m[2] : 0) : null;
  }

  // ---------- başlık ve sütun tahmini ----------
  const KALIP = {
    tesisat: [/^tesisat(no|numarasi)?$/, /^abone(no|numarasi)?$/, /tesisat/, /sayacno|musterino|tekilkod|etso|eic/],
    ad: [/unvan/, /aboneadi|musteriadi|tesisadi|adsoyad/, /^adi?$/],
    tarih: [/profiltarihi/, /^tarih/, /tarih|zaman|date/, /donem/],
    saat: [/^saat$/, /^hour$/, /saataraligi|zamanaraligi|^aralik$/],
    deger: [/^aktifcekis/, /^ttoplamcekis$|^toplamcekis$/, /aktiftuketim|tuketimaktif|aktifenerji/, /^tuketim/, /cekis/, /kwh/, /^deger$|^miktar$/, /endeks/],
    veris: [/^aktifveris/, /^ttoplamveris$|^toplamveris$/, /veris|uretim/],
    durum: [/^durum$/, /^veridurumu$|^okumadurumu$/],
  };
  const DISLA = { deger: /^reak|reaktif|enduktif|kapasitif|^r[ic]|veris|tutar|bedel|carpan|tl$/, veris: /^reak|reaktif|enduktif|kapasitif|^r[ic]|tutar/, tarih: /sonlanma|erisim|kayit/, tesisat: /adres/ };
  function sutunBul(bas, alan, kullanilan) {
    for (const re of KALIP[alan]) {
      const i = bas.findIndex((h, j) => h && !kullanilan.has(j) && re.test(h) && !(DISLA[alan] && DISLA[alan].test(h)));
      if (i >= 0) return i;
    }
    return -1;
  }
  function tahmin(satir) {
    const bas = (satir || []).map(sade), kullanilan = new Set(), sutun = {};
    for (const alan of ['tesisat', 'tarih', 'deger', 'veris', 'ad', 'saat', 'durum']) { const i = sutunBul(bas, alan, kullanilan); sutun[alan] = i; if (i >= 0) kullanilan.add(i); }
    const saatler = (satir || []).map((h, i) => ({ i, dk: kullanilan.has(i) ? null : saatBaslik(h) })).filter((x) => x.dk != null);
    const genis = saatler.length >= 20 && sutun.tarih >= 0;
    const dh = sutun.deger >= 0 ? bas[sutun.deger] : '';
    return {
      sutun, saatler: genis ? saatler : [], genis, damga: genis && saatler.some((x) => x.dk === 1440) && !saatler.some((x) => x.dk === 0) ? 'son' : 'bas',
      tur: /toplam|endeks/.test(dh) ? 'endeks' : 'tuketim',
      birim: /mwh/.test(dh) ? 'MWh' : /(^|[^k])wh/.test(dh) && !/kwh/.test(dh) ? 'Wh' : /kw$|kw[^h]|guc/.test(dh) ? 'kW' : 'kWh',
      puan: (sutun.tarih >= 0) + (sutun.deger >= 0 || genis) + (sutun.tesisat >= 0) + (sutun.ad >= 0) * 0.5,
    };
  }
  /** İlk 30 satır içinde en iyi başlık satırını bulur. */
  function cozumle(M) {
    let en = null;
    for (let r = 0; r < Math.min(30, M.length); r++) {
      const t = tahmin(M[r]);
      if (t.puan >= 2 && (!en || t.puan > en.puan)) en = Object.assign(t, { baslikSatiri: r });
    }
    if (!en) return null;
    en.basliklar = (M[en.baslikSatiri] || []).map((h) => (h == null ? '' : String(h)));
    const ornek = [];
    for (let r = en.baslikSatiri + 1; r < M.length && ornek.length < 500; r++) {
      const s = M[r] || [];
      (en.genis ? en.saatler.map((x) => s[x.i]) : [s[en.sutun.deger], s[en.sutun.veris]]).forEach((v) => { if (typeof v === 'string') ornek.push(v); });
    }
    en.ondalik = ondalikTahmin(ornek);
    return en;
  }

  // ---------- abone listesi (ARİL "Abone Seçimi" dışa aktarımı; isteğe bağlı: ad, grup, çarpan, güç) ----------
  function aboneListesi(M) {
    for (let r = 0; r < Math.min(30, M.length); r++) {
      const bas = (M[r] || []).map(sade), bul = (re) => bas.findIndex((h) => re.test(h));
      const it = bul(/^tesisat/), ic = bul(/^carpan/);
      if (it < 0 || ic < 0) continue;
      const iu = bul(/unvan/), ig = bul(/^grup/), is = bul(/sozlesme/), ik = bul(/kurulu/), ia = bul(/adres/), L = {};
      for (let i = r + 1; i < M.length; i++) {
        const s = M[i] || [], no = s[it] == null ? '' : String(s[it]).trim();
        if (!/^\d{4,}$/.test(no)) continue;
        const adres = ia >= 0 && s[ia] ? String(s[ia]).split('/').map((x) => x.trim()).filter(Boolean) : [];
        L[no] = { ad: iu >= 0 && s[iu] ? String(s[iu]).trim() : '', grup: ig >= 0 && s[ig] ? String(s[ig]).trim() : '', carpan: sayi(s[ic], 'virgul') || 1,
          sozlesme_kw: is >= 0 ? sayi(s[is], 'nokta') : null, kurulu_kw: ik >= 0 ? sayi(s[ik], 'nokta') : null,
          ilce: adres.length >= 2 ? adres[adres.length - 2] : '' };   // açık adres ALINMAZ, yalnız ilçe
      }
      return L;
    }
    return null;
  }

  // ---------- kayıtlar ----------
  /**
   * ayar: { baslikSatiri, sutun:{tesisat,ad,tarih,saat,deger,veris}, genis, saatler:[{i,dk}], tur:'tuketim'|'endeks',
   *         birim:'kWh'|'Wh'|'MWh'|'kW', ondalik, damga:'bas'|'son', carpan (sayı), carpanlar ({no: çarpan}|null), sabitTesisat, sabitAd }
   * Dönüş: { tesisatlar: {no: {ad, saat:{gün:[24]}, gun:{gün:n}, saatV, gunV, adim}}, sayac:{...}, uyarilar:[] }
   */
  function oku(M, ayar) {
    const A = Object.assign({ tur: 'tuketim', birim: 'kWh', ondalik: 'virgul', damga: 'bas', carpan: 1 }, ayar);
    const S = A.sutun || {}, birimK = { kWh: 1, Wh: 0.001, MWh: 1000, kW: 1 }[A.birim] || 1;
    const say = { satir: 0, tarihsiz: 0, degersiz: 0, cakisan: 0, negatif: 0, sifirlama: 0, adimsiz: 0, eksikSaat: 0, supheli: 0 }, uyarilar = [];
    const seri = {};   // no → { ad, c: Map(dk→değer), v: Map, gunluk: bool }
    const al = (r, i) => (i == null || i < 0 ? null : r[i]);
    const ekle = (no, ad, dk, c, v, gunluk) => {
      const T = (seri[no] = seri[no] || { ad: '', c: new Map(), v: new Map(), gunluk: null });
      if (ad && !T.ad) T.ad = ad;
      if (T.gunluk == null) T.gunluk = gunluk;
      for (const [x, harita] of [[c, T.c], [v, T.v]]) {
        if (x == null) continue;
        if (harita.has(dk) && Math.abs(harita.get(dk) - x) > 1e-9) say.cakisan++;
        harita.set(dk, x);
      }
    };
    for (let r = A.baslikSatiri + 1; r < M.length; r++) {
      const s = M[r];
      if (!s || s.every((x) => x == null || x === '')) continue;
      const ham = al(s, S.tesisat), no = ham == null || ham === '' ? (A.sabitTesisat || '') : String(ham).trim().replace(/\.0+$/, '');
      if (/toplam|genel/i.test(String(al(s, S.tarih) || '')) || /toplam/i.test(no)) continue;
      if (!no) { say.degersiz++; continue; }
      const ad = String(al(s, S.ad) || A.sabitAd || '').trim();
      const z = zaman(al(s, S.tarih));
      if (!z) { say.tarihsiz++; continue; }
      say.satir++;
      if (S.durum >= 0) { const d = sade(al(s, S.durum)); if (d && !/basarili|tamam|^ok$/.test(d)) say.supheli++; }
      if (A.genis) {
        for (const h of A.saatler) { const c = sayi(s[h.i], A.ondalik); if (c == null) { say.degersiz++; continue; } ekle(no, ad, z.dk + h.dk, c, null, false); }
      } else {
        let dk = z.dk, saatli = z.saatVar;
        if (!z.saatVar && S.saat >= 0) { const sd = saatDk(al(s, S.saat)); if (sd != null) { dk += sd; saatli = true; } }
        const c = sayi(al(s, S.deger), A.ondalik), v = S.veris >= 0 ? sayi(al(s, S.veris), A.ondalik) : null;
        if (c == null && v == null) { say.degersiz++; continue; }
        ekle(no, ad, dk, c, v, !saatli);
      }
    }
    // geniş biçimde "1..24" etiketleri aralık sonudur → kaydırma damga ayarıyla yapılır
    const cikti = {};
    for (const [no, T] of Object.entries(seri)) {
      const carpan = (A.carpanlar && A.carpanlar[no]) || A.carpan || 1;
      const out = (cikti[no] = { ad: T.ad, saat: {}, gun: {}, saatV: {}, gunV: {}, adim: null });
      const zamanlar = [...new Set([...T.c.keys(), ...T.v.keys()])].sort((a, b) => a - b);
      const farklar = {};
      for (let i = 1; i < zamanlar.length; i++) { const d = zamanlar[i] - zamanlar[i - 1]; farklar[d] = (farklar[d] || 0) + 1; }
      const adim = T.gunluk ? 1440 : +(Object.entries(farklar).sort((a, b) => b[1] - a[1])[0] || [60])[0];
      out.adim = adim;
      for (const [harita, hedefS, hedefG] of [[T.c, out.saat, out.gun], [T.v, out.saatV, out.gunV]]) {
        if (!harita.size) continue;
        const z = [...harita.keys()].sort((a, b) => a - b), aralik = [];   // [başlangıç dk, kWh]
        if (A.tur === 'endeks') {
          for (let i = 1; i < z.length; i++) {
            const d = harita.get(z[i]) - harita.get(z[i - 1]);
            if (d < 0) { say.sifirlama++; continue; }
            if (z[i] - z[i - 1] > 3 * adim) continue;   // uzun boşluk: tüketim hangi saate ait belli değil
            aralik.push([z[i - 1], d * carpan * birimK]);
          }
        } else {
          for (const t of z) {
            let x = harita.get(t);
            if (A.birim === 'kW') { if (!(adim > 0 && adim <= 60)) { say.adimsiz++; continue; } x = x * adim / 60; }
            x = x * carpan * birimK;
            if (x < 0) { say.negatif++; continue; }
            aralik.push([A.damga === 'son' && !T.gunluk ? t - 1 : t, x]);
          }
        }
        for (const [t, x] of aralik) {
          const p = parcala(t);
          if (T.gunluk) { hedefG[p.gun] = (hedefG[p.gun] || 0) + x; continue; }
          const dizi = (hedefS[p.gun] = hedefS[p.gun] || new Array(24).fill(null));
          dizi[p.saat] = (dizi[p.saat] || 0) + x;
        }
        for (const g of Object.keys(hedefS)) {
          hedefS[g] = hedefS[g].map((x) => yuvarla(x, 3));
          hedefG[g] = yuvarla(hedefS[g].reduce((t, x) => t + (x || 0), 0), 2);
        }
        for (const g of Object.keys(hedefG)) hedefG[g] = yuvarla(hedefG[g], 2);
      }
    }
    // dönem uçlarındaki yarım günler hariç eksik saat sayısı
    for (const T of Object.values(cikti)) {
      const g = Object.keys(T.saat).sort();
      g.slice(1, -1).forEach((k) => { say.eksikSaat += T.saat[k].filter((x) => x == null).length; });
    }
    if (say.cakisan) uyarilar.push(`${say.cakisan} kayıt aynı zaman için farklı değerle iki kez geldi; sonuncusu alındı.`);
    if (say.sifirlama) uyarilar.push(`${say.sifirlama} yerde endeks geriye gitti (sayaç değişimi ya da sıfırlama olabilir); o aralıklar atlandı.`);
    if (say.negatif) uyarilar.push(`${say.negatif} negatif tüketim değeri atlandı.`);
    if (say.adimsiz) uyarilar.push(`${say.adimsiz} kW değeri aralık uzunluğu bulunamadığı için atlandı.`);
    if (say.eksikSaat) uyarilar.push(`Dönem içinde ${say.eksikSaat} saat boş (veri gelmemiş).`);
    if (say.supheli) uyarilar.push(`${say.supheli} satırın durumu "Başarılı" değil (tahmini ya da eksik okuma olabilir); değerler alındı, kontrol edin.`);
    if (say.tarihsiz) uyarilar.push(`${say.tarihsiz} satırın tarihi okunamadı; atlandı.`);
    return { tesisatlar: cikti, sayac: say, uyarilar };
  }

  /**
   * Tesisat sütunu olmayan ARİL raporlarında (ör. "Tüketim Raporu (Portal)", abone bazlı) tesisat
   * numarasını "Rapor Bilgileri" sayfasındaki "Rapor Kriteri: 12345678 (Abone)" satırından,
   * yoksa dosya adının başındaki numaradan bulur. Diğer bilgi satırları (kullanıcı vb.) alınmaz.
   */
  function raporBilgisi(sayfalar, dosyaAdi) {
    for (const M of [].concat(sayfalar || [])) {
      for (const s of M || []) {
        if (!s || !/^rapor[t]?kriter/.test(sade(s[0]))) continue;
        const m = String(s[1] == null ? '' : s[1]).match(/(\d{5,})\s*\(\s*abone\s*\)/i);
        if (m) return { tesisat: m[1], kaynak: 'rapor' };
        if (/kumulatif|grup/i.test(sade(s[1]))) return { tesisat: '', kaynak: 'toplu' };
      }
    }
    const d = String(dosyaAdi || '').match(/^(\d{6,12})[_\-\s]/);
    return d ? { tesisat: d[1], kaynak: 'dosyaadi' } : { tesisat: '', kaynak: '' };
  }

  // ---------- birleştirme (yayındaki veri + yeni dosyalar) ----------
  function birlestir(mevcut, parcalar, opt) {
    const o = Object.assign({ simdi: new Date().toISOString(), meta: null, saatlikGun: SAATLIK_GUN, uzunGun: UZUN_GUN, uzun: null, etiket: null, gecmis: null }, opt);
    o.uzunGun = Math.max(o.uzunGun, o.saatlikGun);
    const V = mevcut && mevcut.tesisatlar ? JSON.parse(JSON.stringify(mevcut)) : { v: 1, tesisatlar: {}, yuklemeler: [] };
    let yeniGun = 0, yeniTesisat = 0;
    for (const P of [].concat(parcalar)) {
      for (const [no, p] of Object.entries(P.tesisatlar)) {
        if (!V.tesisatlar[no]) { V.tesisatlar[no] = { ad: '', gunluk: {}, saatlik: {} }; yeniTesisat++; }
        const T = V.tesisatlar[no];
        if (p.ad) T.ad = p.ad;
        if (p.adim) T.adim_dk = p.adim;
        for (const [sK, gK, ps, pg] of [['saatlik', 'gunluk', p.saat, p.gun], ['saatlik_v', 'gunluk_v', p.saatV, p.gunV]]) {
          if (!Object.keys(ps).length && !Object.keys(pg).length) continue;
          T[sK] = T[sK] || {}; T[gK] = T[gK] || {};
          for (const [g, dizi] of Object.entries(ps)) {
            if (T[gK][g] == null) yeniGun++;
            const eski = T[sK][g] || new Array(24).fill(null);
            dizi.forEach((x, i) => { if (x != null) eski[i] = x; });
            T[sK][g] = eski;
            T[gK][g] = yuvarla(eski.reduce((t, x) => t + (x || 0), 0), 2);
            const bos = eski.filter((x) => x == null).length;
            if (sK === 'saatlik') { T.eksik = T.eksik || {}; if (bos) T.eksik[g] = bos; else delete T.eksik[g]; }
          }
          for (const [g, x] of Object.entries(pg)) { if (ps[g]) continue; if (T[gK][g] == null) yeniGun++; T[gK][g] = x; }
        }
      }
    }
    if (o.meta) for (const [no, m] of Object.entries(o.meta)) { if (V.tesisatlar[no]) { const T = V.tesisatlar[no]; T.meta = m; if (!T.ad && m.ad) T.ad = m.ad; } }
    // panel etiketi ve ISO tesisi: { tesisat: { ad, tesis } }; boş değer alanı siler, listede olmayanlar olduğu gibi kalır
    if (o.etiket) for (const [no, e] of Object.entries(o.etiket)) {
      const T = V.tesisatlar[no]; if (!T || !e) continue;
      if (e.ad !== undefined) { const a = String(e.ad || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (a) T.etiket = a; else delete T.etiket; }
      if (e.tesis !== undefined) { if (ISO_TESIS.includes(e.tesis)) T.iso_tesis = e.tesis; else delete T.iso_tesis; }
    }
    // "saatlik geçmişi uzun tut" işareti: { tesisat: true|false }; listede olmayanların işareti olduğu gibi kalır
    if (o.uzun) for (const [no, a] of Object.entries(o.uzun)) { const T = V.tesisatlar[no]; if (!T) continue; if (a) T.saatlik_uzun = true; else delete T.saatlik_uzun; }
    // saatlik pencereyi kırp (en son günden geriye; işaretli tesisatlarda uzun pencere)
    let son = '';
    for (const T of Object.values(V.tesisatlar)) for (const g of Object.keys(T.gunluk || {})) if (g > son) son = g;
    if (son) {
      const [y, a, g] = son.split('-').map(Number), sinirGun = (n) => new Date(Date.UTC(y, a - 1, g) - (n - 1) * 86400000).toISOString().slice(0, 10);
      const kisa = sinirGun(o.saatlikGun), uzun = sinirGun(o.uzunGun);
      for (const T of Object.values(V.tesisatlar)) {
        const sinir = T.saatlik_uzun ? uzun : kisa;
        for (const k of ['saatlik', 'saatlik_v', 'eksik']) if (T[k]) for (const d of Object.keys(T[k])) if (d < sinir) delete T[k][d];
      }
    }
    // aylık geçmiş ve 2025 referansı (osos-gecmis.js hazirla): verilirse yayındakinin yerine geçer, verilmezse olduğu gibi kalır
    if (o.gecmis) V.aylik_gecmis = o.gecmis;
    V.v = 1; V.tur = 'osos'; V.kaynak = KAYNAK; V.olusturma = o.simdi; V.son_gun = son || null; V.saatlik_gun = o.saatlikGun; V.saatlik_uzun_gun = o.uzunGun;
    V.yuklemeler = (V.yuklemeler || []).concat([{ tarih: o.simdi, tesisat: Object.keys(Object.assign({}, ...[].concat(parcalar).map((P) => P.tesisatlar))).length, yeni_gun: yeniGun, yeni_tesisat: yeniTesisat }]).slice(-30);
    return V;
  }

  // ---------- özet (önizleme ve panel) ----------
  function aylik(gunluk) { const A = {}; for (const [g, x] of Object.entries(gunluk || {})) { const k = g.slice(0, 7); A[k] = yuvarla((A[k] || 0) + (x || 0), 2); } return A; }
  function ozet(V) {
    return Object.entries(V.tesisatlar || {}).map(([no, T]) => {
      const g = Object.keys(T.gunluk || {}).sort(), son30 = g.slice(-30);
      return { no, ad: T.ad || (T.meta && T.meta.ad) || '', grup: T.meta ? T.meta.grup : '', ilk: g[0] || null, son: g[g.length - 1] || null, gunSayisi: g.length,
        etiket: T.etiket || '', isoTesis: T.iso_tesis || '', saatlikUzun: !!T.saatlik_uzun, saatlikGun: Object.keys(T.saatlik || {}).length,
        son30: yuvarla(son30.reduce((t, k) => t + (T.gunluk[k] || 0), 0), 1), son30Veris: T.gunluk_v ? yuvarla(son30.reduce((t, k) => t + (T.gunluk_v[k] || 0), 0), 1) : null,
        eksikSaat: Object.values(T.eksik || {}).reduce((t, x) => t + x, 0), adim: T.adim_dk || null };
    }).sort((a, b) => (b.son30 || 0) - (a.son30 || 0));
  }

  // ---------- CSV (Windows-1254 ya da UTF-8; ; , ya da sekme ayraçlı) ----------
  function csvMatris(metin) {
    metin = metin.replace(/^﻿/, '');
    const ilk = metin.split(/\r?\n/).find((l) => l.trim()) || '';
    const ayrac = [';', '\t', ','].map((a) => [a, ilk.split(a).length]).sort((a, b) => b[1] - a[1])[0][0];
    const M = []; let satir = [], alan = '', tirnak = false;
    for (let i = 0; i < metin.length; i++) {
      const c = metin[i];
      if (tirnak) { if (c === '"') { if (metin[i + 1] === '"') { alan += '"'; i++; } else tirnak = false; } else alan += c; continue; }
      if (c === '"') tirnak = true;
      else if (c === ayrac) { satir.push(alan); alan = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && metin[i + 1] === '\n') i++; satir.push(alan); M.push(satir); satir = []; alan = ''; }
      else alan += c;
    }
    if (alan || satir.length) { satir.push(alan); M.push(satir); }
    return M.map((s) => s.map((x) => (x === '' ? null : x)));
  }
  function metinCoz(tampon) {   // ArrayBuffer → metin (önce UTF-8, olmazsa Windows-1254)
    try { return new TextDecoder('utf-8', { fatal: true }).decode(tampon); } catch (e) { return new TextDecoder('windows-1254').decode(tampon); }
  }

    // "tesisat;ad;tesis" satırları (ayraç ; sekme ya da ,) → { tesisat: { ad, tesis } }; tesis AASSM / Buz / Buca adıyla da yazılabilir
  function etiketListesi(metin) {
    const E = {}, tesisAd = (t) => { const x = sade(t); return !x ? '' : x.startsWith('aassm') || x.includes('sanat') ? 'aassm' : x.startsWith('buz') || x.includes('asikveysel') ? 'buz' : x.startsWith('buca') ? 'buca' : null; };
    for (const satir of String(metin || '').split(/\r?\n/)) {
      const p = satir.split(/[;\t]/.test(satir) ? /[;\t]/ : ',').map((x) => x.trim());
      if (!/^\d{5,}$/.test(p[0] || '')) continue;
      const t = tesisAd(p[2] || '');
      E[p[0]] = { ad: p[1] || '' }; if (p.length > 2 && t !== null) E[p[0]].tesis = t;
    }
    return E;
  }

  return { SAATLIK_GUN, UZUN_GUN, ISO_TESIS, etiketListesi, KAYNAK, sayi, ondalikTahmin, zaman, saatDk, saatBaslik, sade, cozumle, aboneListesi, raporBilgisi, oku, birlestir, aylik, ozet, csvMatris, metinCoz };
});
