// osos-gecmis.js sınaması (sentetik form ve EnRÇ matrisleri; gerçek tesisat ya da sayaç numarası yok). Çalıştır: node scripts/osos_gecmis_test.js
'use strict';
const assert = require('assert');
const G = require('../osos-gecmis.js');
const O = require('../osos-oku.js');
let n = 0;
const dene = (ad, f) => { f(); n++; console.log('✓', ad); };
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const dizi = (bas, adim) => Array.from({ length: 12 }, (_, i) => bas + adim * i);
const bosluk = (k) => new Array(k).fill(null);

// form sayfası: sol tarafta başka bilgiler, sağda tablolar (gerçek formdaki gibi kaydırılmış sütunlar)
function formSayfa(yil, kayma) {
  const s = (hucreler) => bosluk(kayma - 1).concat(hucreler);
  return [
    ['ENERJİ GÖRÜNÜMÜ FORMU'], [],
    s([null, 'ELEKTRİK', yil, ...AYLAR, 'TOPLAM (kWh)']),
    s(['KMP', 101, 'Yurt', ...dizi(1000, 10), null]),
    s([null, 102, 'Yemekhane', ...dizi(2000, 0), null]),
    s([null, '103 / 9990001', 'Sağlık birimi (iki sayaç)', ...dizi(500, 0), null]),
    s([null, 104, 'Bilinmeyen', ...dizi(10, 0), null]),
    s([null, null, 'Kampüs Sos. Y.', ...dizi(9999, 0), null].map((x, i) => (i === 2 ? 'Buca Sos. Y.' : x))),
    s(['AASSM', null, null, ...dizi(300, 0), null]),
    s([' Buz Sporları Salonu', null, null, ...dizi(800, -10), null]),
    [], [],
    s([null, 'DOĞALGAZ', yil, ...AYLAR, 'TOPLAM (sm3)']),
    s([null, 701, 'Kazan', ...dizi(100, -5), null]),
    s([null, null, 'Buca Sos. Y.', ...dizi(100, -5), null]),
    s([null, 'Aşık Veysel ', 'Buz Pisti', ...dizi(50, 0), null]),
    s([null, null, 'Havuz', ...dizi(20, 0), null]),
    s([null, 'AASSM', null, ...dizi(30, 0), null]),
    [],
    s([null, 'MOTORİN', yil]),
  ];
}
const FORM = [{ sayfa: 'Form 2024', M: formSayfa(2024, 3) }, { sayfa: 'Form 2025', M: formSayfa(2025, 5) }];

// EnRÇ: tesisat numaraları sentetik (9990101 … ), kısa kodlarla biten
const NO = { yurt: '9990101', yemek: '9990102', aassm: '9990201', buz: '9990301', saglik: '9990001' };
function veriSayfa(yil, carp) {
  return [
    [`${yil} aylık elektrik`], ['açıklama'],
    ['Tesisat no →', null, null, NO.aassm, NO.buz, NO.yurt, NO.yemek, NO.saglik],
    ['Ay', 'CDD', 'İş günü', 'AASSM', 'Buz Sporları', 'Buca Yurt', 'Buca Yemekhane', 'Sağlık birimi'],
    ...AYLAR.map((a, i) => [a, [0, 0, 0, 0, 30, 150, 250, 230, 100, 0, 0, 0][i], 21, 400 * carp, 900 - 50 * i, 1000 + 10 * i, yil === 2025 && i === 3 ? null : 2000, 500]),
    ['Toplam'],
  ];
}
const ENRC = [
  { sayfa: 'Oku', M: [['başlık'], ['Maksimum sapma oranı', 0.08, 'not']] },
  { sayfa: 'Veri_2024', M: veriSayfa(2024, 1) },
  { sayfa: 'Veri_2025', M: veriSayfa(2025, 1) },
  { sayfa: 'Takip_2026', M: [['takip'], ['not'], ['Tesisat no →', null, null, NO.aassm], ['Ay', 'CDD', 'İş günü', 'AASSM'],
    ['Temmuz', 200, 22, 1], ['Ağustos', 240, 21, 1], ['Eylül', 90, 22, 1], ['Ekim', null, 21, 1]] },
  { sayfa: 'Model', M: [['model'], [], ['Tesisat', 'Dolu ay', 'b0', 'b1', 'R²', 'tür'],
    ['AASSM', 12, 390, 0.1, 0.2, 'Değişkensiz (2025 aynı ay)'], ['Buz Sporları', 12, 900, -2, 0.8, 'Regresyon'], ['Buca Yurt', 12, 1000, 0.5, 0.5, 'Değişkensiz (2025 aynı ay)'],
    ['Buca Yemekhane', 11, null, null, null, '2025 verisi yok']] },
];
const TESISAT = { [NO.yurt]: { iso_tesis: 'buca', etiket: 'Yurt binası' }, [NO.yemek]: { iso_tesis: 'buca', etiket: 'Yemekhane' }, [NO.aassm]: { iso_tesis: 'aassm', etiket: 'AASSM' }, [NO.buz]: { iso_tesis: 'buz', etiket: 'Buz' } };

dene('form: elektrik ve doğalgaz tabloları, kodlar ve tesisler', () => {
  const F = G.formOku(FORM);
  assert.strictEqual(F.elektrik.filter((e) => e.yil === 2025).length, 6);   // kampüs toplamı atlandı
  const yurt = F.elektrik.find((e) => e.yil === 2025 && e.kod === '101');
  assert.strictEqual(yurt.tesis, 'buca'); assert.deepStrictEqual(yurt.aylar, dizi(1000, 10));
  assert.strictEqual(F.elektrik.find((e) => e.yil === 2024 && /buz/i.test(e.ad)).tesis, 'buz');
  assert.strictEqual(F.elektrik.find((e) => e.yil === 2024 && e.ad === 'AASSM').tesis, 'aassm');
  assert.strictEqual(F.elektrik.find((e) => e.kod === '103/9990001').tesis, 'buca');
  const gaz = F.gaz.filter((e) => e.yil === 2025);
  assert.deepStrictEqual(gaz.map((e) => [e.ad, e.tesis]), [['Kazan', 'buca'], ['Buz Pisti', 'buz'], ['Havuz', 'buz'], ['AASSM', 'aassm']]);
  assert.deepStrictEqual(F.uyarilar, []);
  assert.ok(G.formOku([{ sayfa: 'x', M: [['bos']] }]).uyarilar.length === 1);
});

dene('EnRÇ: seriler, CDD, model ve eşik', () => {
  const E = G.enrcOku(ENRC);
  assert.deepStrictEqual(Object.keys(E.seriler).sort(), Object.values(NO).sort());
  assert.strictEqual(E.seriler[NO.yemek].yillar[2025][3], null);
  assert.strictEqual(E.cdd['2025-07'], 250); assert.strictEqual(E.cdd['2026-08'], 240); assert.strictEqual(E.cdd['2026-10'], undefined);
  assert.strictEqual(E.model[NO.buz].tur, 'regresyon'); assert.strictEqual(E.model[NO.aassm].tur, 'ayni_ay'); assert.strictEqual(E.model[NO.yemek].tur, 'yok');
  assert.strictEqual(E.esik, 0.08);
});

dene('birleştirme: EnRÇ yılları öncelikli, kısa kod ve ISO tesisiyle eşleme', () => {
  const F = G.formOku(FORM.concat([{ sayfa: 'Form 2023', M: formSayfa(2023, 4) }])), E = G.enrcOku(ENRC);
  const H = G.hazirla(F, E, TESISAT, '2026-12-12T10:00:00Z');
  assert.strictEqual(H.seriler[NO.yurt].kaynak[2025], 'enrc'); assert.strictEqual(H.seriler[NO.yurt].kaynak[2023], 'form');
  assert.deepStrictEqual(H.seriler[NO.yurt].yillar[2023], dizi(1000, 10));
  assert.strictEqual(H.seriler[NO.yurt].ad, 'Yurt binası');   // panel etiketi
  assert.strictEqual(H.seriler[NO.aassm].kaynak[2023], 'form'); assert.strictEqual(H.seriler[NO.buz].tesis, 'buz');
  assert.strictEqual(H.seriler[NO.saglik].tesis, 'buca');
  assert.ok(H.uyarilar.some((u) => /Bilinmeyen \(kod 104\)/.test(u)));   // eşlenemeyen satır
  assert.ok(H.uyarilar.some((u) => /^AASSM: formdaki yıllık değer EnRÇ dosyasından %25 düşük/.test(u)));   // 300 / 400
  assert.deepStrictEqual(Object.keys(H.gaz.buz).sort(), ['ana', 'havuz']);
  assert.strictEqual(H.gaz.aassm.ana.ad, 'AASSM'); assert.strictEqual(H.esik, 0.08);
  // yalnız form: referans 2025 aynı ay, eşik varsayılan
  const Y = G.hazirla(G.formOku(FORM), null, TESISAT);
  assert.strictEqual(Y.seriler[NO.yurt].ref.tur, 'ayni_ay'); assert.strictEqual(Y.esik, G.ESIK_VARSAYILAN);
});

const H = G.hazirla(G.formOku(FORM), G.enrcOku(ENRC), TESISAT, '2026-12-12T10:00:00Z');
const gunluk = (bas, son, f) => { const D = {}; for (let t = Date.parse(bas + 'T00:00:00Z'); t <= Date.parse(son + 'T00:00:00Z'); t += 86400000) { const g = new Date(t).toISOString().slice(0, 10); D[g] = f(g); } return D; };

dene('referans: regresyon CDD varsa, yoksa 2025 aynı ay', () => {
  assert.deepStrictEqual(G.referans(H, NO.buz, 2026, 8), { kwh: 420, tur: 'regresyon', cdd: 240 });   // 900 − 2·240
  assert.deepStrictEqual(G.referans(H, NO.buz, 2026, 10), { kwh: 450, tur: 'ayni_ay' });   // Ekim CDD yok → 2025 Ekim
  assert.deepStrictEqual(G.referans(H, NO.yurt, 2026, 8), { kwh: 1070, tur: 'ayni_ay' });
  assert.strictEqual(G.referans(H, NO.yemek, 2026, 4), null);   // 2025 Nisan boş
  assert.strictEqual(G.referans(H, 'yok', 2026, 1), null);
});

dene('sapma: tam aylar, eşik ve referansı olmayan tesisat', () => {
  const ust = gunluk('2026-07-01', '2026-09-30', (g) => (g.slice(5, 7) === '08' ? 1070 * 1.2 / 31 : 1000));
  const S = G.sapmalar(H, [{ no: NO.yurt, gunluk: ust }]);
  const agu = S.satirlar.find((r) => r.ay === '2026-08');
  assert.ok(agu.tam && agu.gerekce); assert.ok(Math.abs(agu.oran - 0.2) < 1e-9); assert.strictEqual(agu.ref, 1070);
  // yarım ay karşılaştırılmaz; nisanda referansı olmayan tesisat dışarıda kalır
  const yarim = G.sapmalar(H, [{ no: NO.yurt, gunluk: gunluk('2026-11-01', '2026-11-15', () => 30) }]);
  assert.deepStrictEqual(yarim.satirlar, [{ ay: '2026-11', tam: false }]);
  const nis = G.sapmalar(H, [{ no: NO.yurt, gunluk: gunluk('2026-04-01', '2026-04-30', () => 1030 / 30) }, { no: NO.yemek, gunluk: gunluk('2026-04-01', '2026-04-30', () => 99) }]);
  assert.deepStrictEqual(nis.disarida, [NO.yemek]); assert.strictEqual(nis.satirlar[0].gercek, 1030); assert.ok(!nis.satirlar[0].gerekce);
  assert.strictEqual(nis.esik, 0.08);
  // 2025 ve öncesi ARİL ayları referansla karşılaştırılmaz
  assert.strictEqual(G.sapmalar(H, [{ no: NO.yurt, gunluk: gunluk('2025-07-01', '2025-07-31', () => 1) }]).satirlar.length, 0);
});

dene('yıl toplamı ve doğalgaz toplamı', () => {
  const T = G.yilToplam(H, [NO.yurt, NO.yemek], 2025);
  assert.deepStrictEqual(T.dahil, [NO.yurt]); assert.deepStrictEqual(T.disarida, [NO.yemek]); assert.strictEqual(T.aylar[0], 1000);
  assert.deepStrictEqual(G.gazToplam(Object.values(H.gaz.buz), 2025), new Array(12).fill(70));
  assert.deepStrictEqual(G.yillar(H), [2024, 2025]); assert.strictEqual(G.toplam([1, null, 2]), 3); assert.strictEqual(G.toplam([null]), null);
});

dene('OSOS birleştirme aylık geçmişi yazar ve korur', () => {
  const V = O.birlestir(null, [], { gecmis: H, simdi: '2026-12-12T10:00:00Z' });
  assert.strictEqual(V.aylik_gecmis.seriler[NO.yurt].ad, 'Yurt binası');
  const V2 = O.birlestir(V, [], { simdi: '2026-12-13T10:00:00Z' });
  assert.deepStrictEqual(V2.aylik_gecmis, V.aylik_gecmis);
});

console.log(`\n${n} sınama geçti.`);
