/* Ortak takip (Supabase public.ortak_takip; kurulum: supabase/ortak_takip.sql). veridb.js'ten SONRA yüklenir.
 * İştirak önlem takibi, etüt önlem takibi ve Canlı Durum saha notları eskiden yalnız tarayıcıda (localStorage) tutuluyordu.
 * Giriş yapılmışsa (Veri Girişi hesabı) bu kayıtlar ekip arasında paylaşılır; yerel kopya önbellek olarak kalır.
 * Giriş yoksa ya da tablo kurulmamışsa modüller eskisi gibi yalnız tarayıcıda çalışır.
 * Birleştirme: sunucudaki kayıt geçerlidir; yalnız bu tarayıcıda olan kayıtlar (yazma yetkisi varsa) bir kez sunucuya taşınır.
 */
(function () {
  const durum = { acik: false, yazabilir: false, mesaj: '' };
  let rolSoz = null;
  const oturumVar = () => !!(window.VeriDB && VeriDB.hazir() && VeriDB.oturum());
  const rolAl = () => rolSoz || (rolSoz = VeriDB.rol().then((r) => { durum.yazabilir = !!(r && (r.rol === 'girisci' || r.rol === 'yonetici')); return r; }));
  const dolu = (v) => v && typeof v === 'object' && Object.keys(v).length > 0;

  async function oku(modul) {
    if (!oturumVar()) { durum.acik = false; return null; }
    try {
      await rolAl();
      const l = await VeriDB.istek(`/rest/v1/ortak_takip?select=anahtar,veri&modul=eq.${encodeURIComponent(modul)}&limit=5000`);
      const o = {};
      (l || []).forEach((r) => { if (dolu(r.veri)) o[r.anahtar] = r.veri; });
      durum.acik = true; durum.mesaj = '';
      return o;
    } catch (e) {
      durum.acik = false;
      durum.mesaj = e.durum === 404 || /ortak_takip/.test(e.message || '') ? 'ortak takip tablosu henüz kurulmamış' : 'ortak takip okunamadı';
      return null;
    }
  }

  async function yaz(modul, anahtar, veri) {
    if (!durum.acik || !durum.yazabilir || !oturumVar()) return false;
    try {
      if (dolu(veri)) {
        await VeriDB.istek('/rest/v1/ortak_takip?on_conflict=modul,anahtar', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [{ modul, anahtar: String(anahtar), veri }] });
      } else {
        await VeriDB.istek(`/rest/v1/ortak_takip?modul=eq.${encodeURIComponent(modul)}&anahtar=eq.${encodeURIComponent(anahtar)}`, { method: 'DELETE', prefer: 'return=minimal' });
      }
      return true;
    } catch (e) { durum.mesaj = 'son değişiklik ortak takibe yazılamadı'; return false; }
  }

  async function birlestir(modul, yerel) {
    const sunucu = await oku(modul);
    if (!sunucu) return null;
    if (durum.yazabilir) {
      for (const [k, v] of Object.entries(yerel || {})) {
        if (!(k in sunucu) && dolu(v) && (await yaz(modul, k, v))) sunucu[k] = v;
      }
    }
    return sunucu;
  }

  // Modüllerin altındaki kısa açıklama: takibin nerede tutulduğunu söyler
  function notMetni() {
    if (durum.acik) return `Durumlar ekip için ortak tutulur${durum.yazabilir ? '' : ' (bu hesap yalnız okuyabilir)'}${durum.mesaj ? `; ${durum.mesaj}` : ''}.`;
    return `Durumlar yalnız bu tarayıcıda tutulur${durum.mesaj ? ` (${durum.mesaj})` : '; ekiple paylaşmak için Veri Girişi hesabıyla giriş yapın'}.`;
  }

  // Canlı Durum (index.html) kendi verisi yüklenince window.canliOrtakSenkron() ile bunu kullanır
  window.OrtakTakip = { oku, yaz, birlestir, notMetni, durum: () => durum };
})();
