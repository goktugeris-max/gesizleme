// İştirak incelemeleri sekmesinin saf hesapları: node scripts/istirak_inceleme_test.js
// Sentetik veriyle (gerçek inceleme verisi depoda yok, şifreli dosyadadır).
'use strict';
const assert = require('assert');
const m = require('../istirak-inceleme.js');

const D = {
  sirketler: [{ id: 'a', ad: 'A A.Ş.', kisa: 'A' }, { id: 'b', ad: 'B A.Ş.' }],
  noktalar: [{ id: 'n1', ad: 'Mahsup', sirket: 'b', lat: 38.4, lon: 27.1, tur: 'mahsup' }],
  baglantilar: [{ kaynak: 't2', hedef: 'n1' }],
  tesisler: [
    { id: 't1', ad: 'Tesis 1', sirket: 'a', lat: 38.4, lon: 27.1, tep: 10.5,
      onlemler: [{ id: 'o1', oncelik: 'Yüksek', metin: 'x' }, { id: 'o2', oncelik: 'Hemen', metin: 'y' }, { id: 'o3', oncelik: 'Orta', metin: 'z', durum: 'Tamamlandı' }],
      potansiyel: [{ tur: 'ges', tl_min: 100, tl_max: 200 }, { tur: 'ges', tl_min: 150, tl_max: 300 }, { tur: 'reaktif', tl: 999 }],
      ges: { min_kwp: 50, max_kwp: 70 } },
    { id: 't2', ad: 'Tesis 2', sirket: 'b', tep: 100,
      onlemler: [{ id: 'o4', oncelik: 'Yüksek', metin: 'w' }, { id: 'o5', oncelik: null, metin: 'v' }],
      potansiyel: [{ tur: 'ges', tl_min: 1000, tl_max: 1000 }], ges: { min_kwp: 300, max_kwp: 300 } },
    { id: 't3', ad: 'Tesis 3', sirket: 'b', onlemler: [] },
  ],
};

// doğrulama
assert.deepStrictEqual(m.dogrula(D), []);
assert.ok(m.dogrula({}).length);
const bozuk = JSON.parse(JSON.stringify(D));
bozuk.tesisler[1].onlemler[0].id = 'o1'; bozuk.tesisler[2].sirket = 'z'; bozuk.tesisler[0].lat = 10; bozuk.baglantilar.push({ kaynak: 't1', hedef: 'yok' });
const h = m.dogrula(bozuk);
assert.ok(h.some((x) => x.includes('o1')), 'yinelenen önlem kimliği');
assert.ok(h.some((x) => x.includes('şirket listesinde yok')), 'bilinmeyen şirket');
assert.ok(h.some((x) => x.includes('İzmir dışında')), 'konum');
assert.ok(h.some((x) => x.includes('yok')), 'bağlantı');

// öncelik sırası
assert.ok(m.oncelikSira('Hemen') < m.oncelikSira('Yüksek') && m.oncelikSira('Yüksek') < m.oncelikSira('Orta') && m.oncelikSira('Diğer') < m.oncelikSira(null));

// GES tasarrufu: alternatifler toplanmaz
assert.deepStrictEqual(m.gesTasarruf(D.tesisler[0]), { min: 100, max: 300 });
assert.strictEqual(m.gesTasarruf(D.tesisler[2]), null);

// takip: tarayıcıdaki kayıt dosyadaki durumu geçer
const o1 = m.tesisOzet(D.tesisler[0], {});
assert.strictEqual(o1.tamam, 1); assert.strictEqual(o1.yuksek, 1); assert.strictEqual(o1.hemen, 1);
assert.strictEqual(o1.acikYuksek.length, 1);
const o1b = m.tesisOzet(D.tesisler[0], { o1: { durum: 'Uygulanıyor' }, o3: { durum: 'Uygulanmayacak' } });
assert.strictEqual(o1b.tamam, 0); assert.strictEqual(o1b.acikYuksek.length, 0);
assert.strictEqual(o1b.oran, 0);   // Uygulanmayacak paydadan düşer: 0/2

// genel ve şirket kırılımı
const oz = m.ozet(D, {}, 'hepsi');
assert.strictEqual(oz.top.tesis, 3); assert.strictEqual(oz.top.onlem, 5); assert.strictEqual(oz.top.tep, 110.5); assert.strictEqual(oz.top.tepSay, 2);
assert.strictEqual(oz.top.esikUstu, 0);
assert.strictEqual(oz.top.gesMin, 350); assert.strictEqual(oz.top.gesMax, 370);
assert.strictEqual(oz.top.tlMin, 1100); assert.strictEqual(oz.top.tlMax, 1300);
const b = oz.sirketler.find((s) => s.s.id === 'b');
assert.strictEqual(b.tesis, 2); assert.strictEqual(b.onlem, 2); assert.strictEqual(b.oncelik.Belirtilmedi, 1);
const ozA = m.ozet(D, {}, 'a');
assert.strictEqual(ozA.top.tesis, 1); assert.strictEqual(ozA.sirketler.length, 1);

// 1.000 TEP eşiği
const D2 = JSON.parse(JSON.stringify(D)); D2.tesisler[1].tep = m.ESIK_TEP + 1;
assert.strictEqual(m.ozet(D2, {}, 'hepsi').top.esikUstu, 1);

// cümle: sayıdan sonra ek yok
const c = m.cumle(D, oz, 'hepsi');
assert.ok(c.startsWith('2 iştirak şirketine ait 3 tesis incelendi.'), c);
assert.ok(!/\d'/.test(c), 'sayıya kesme işaretli ek eklenmemeli: ' + c);
assert.ok(m.cumle(D, ozA, 'a').startsWith('A A.Ş. tesislerinden 1 tanesi incelendi.'));

// sayı biçimi
assert.strictEqual(m.sayi(1234567.891, 2), '1.234.567,89');
assert.strictEqual(m.sayi(-5), '−5');
assert.strictEqual(m.aralik(500.2, 572.5, 1), '500,2–572,5');
assert.strictEqual(m.aralik(300, 300, 0), '300');
assert.strictEqual(m.aralik(500, 750, 1), '500–750');

// planlanan incelemeler toplamlara katılmaz, cümlede ayrı sayılır
const D3 = JSON.parse(JSON.stringify(D)); D3.noktalar.push({ id: 'p1', ad: 'Plan', tur: 'planlanan', lat: 38.4, lon: 27.2 });
assert.strictEqual(m.planlananlar(D3).length, 1);
const oz3 = m.ozet(D3, {}, 'hepsi');
assert.strictEqual(oz3.top.tesis, 3);
assert.ok(m.cumle(D3, oz3, 'hepsi').endsWith('Planlanan inceleme sayısı 1.'));
assert.ok(!m.cumle(D3, m.ozet(D3, {}, 'a'), 'a').includes('Planlanan'));
assert.deepStrictEqual(m.dogrula(D3), []);

console.log('istirak_inceleme_test: tamam');
