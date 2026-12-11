/* Şifreli veri kaynağı: AES-GCM + PBKDF2 ile şifreli dosyalar (ör. elektrik.enc.json) iki yerden gelebilir:
 *   1) Supabase `sifreli_veri` tablosu (araclar/elektrik-yukle.html "Yayına al"; GitHub'a gitmeden; supabase/sifreli_veri.sql)
 *   2) GitHub Pages'teki data/<ad>.enc.json (eski yol, yedek)
 * Her iki kaynak da parolayla çözülür; `olusturma` damgası DAHA YENİ olan kullanılır (eşitse Supabase). Çözülen veri hiçbir yere yazılmaz.
 * Okuma anon anahtarla yapılır (şifreli zarf zaten herkese açıktır; parolasız açılmaz). Supabase ayarsız/ulaşılamazsa yalnız GitHub dosyası kullanılır.
 */
(function () {
  const b64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  async function ac(zarf, parola) {
    const m = await crypto.subtle.importKey('raw', new TextEncoder().encode(parola), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(zarf.salt), iterations: zarf.iter, hash: 'SHA-256' }, m, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const ham = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(zarf.iv) }, k, b64(zarf.data));
    // z: 'gzip' → şifrelemeden önce sıkıştırılmış (osos.enc.json; büyük dosya Supabase 3 MB sınırına sığsın). Alan yoksa eski biçim.
    const metin = zarf.z === 'gzip' ? await new Response(new Blob([ham]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(ham);
    return JSON.parse(metin);
  }
  async function githubZarf(yol, getir) {
    try {
      if (getir) return (await getir(yol)) || null;
      const r = await fetch(yol + '?t=' + Date.now(), { cache: 'no-store' });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }
  async function supabaseZarf(ad) {
    const s = window.SUPABASE;
    if (!s || !s.url || !s.anonKey) return null;
    const k = new AbortController(), t = setTimeout(() => k.abort(), 7000);
    try {
      const r = await fetch(s.url.replace(/\/$/, '') + '/rest/v1/sifreli_veri?select=icerik,guncelleme&ad=eq.' + encodeURIComponent(ad),   // dikkat: PostgREST bilinmeyen sorgu parametrelerini sütun süzgeci sayar (&t=... 400 verir); önbellek cache:'no-store' ile atlanır
        { cache: 'no-store', signal: k.signal, headers: { apikey: s.anonKey } });
      if (!r.ok) return null;
      const l = await r.json();
      return Array.isArray(l) && l[0] ? JSON.parse(l[0].icerik) : null;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }

  const zarfOnb = {}, cozOnb = {};
  /** İki kaynağın şifreli zarfları ({github, supabase}); sayfa ömrü boyunca bir kez alınır. */
  function zarflar(ad, yol, getir) { return (zarfOnb[ad] = zarfOnb[ad] || Promise.all([githubZarf(yol, getir), supabaseZarf(ad)]).then(([github, supabase]) => ({ github, supabase }))); }
  /** Herhangi bir kaynakta şifreli veri var mı (parola istemek için). */
  async function var_(ad, yol, getir) { const z = await zarflar(ad, yol, getir); return !!(z.github || z.supabase); }
  /** Parolayla çözer; iki kaynak da çözülürse `olusturma` değeri yeni olan seçilir. Yanlış parolada hata verir. */
  function coz(ad, yol, parola, getir) {
    const anahtar = ad + '\u0000' + parola;
    if (!cozOnb[anahtar]) {
      cozOnb[anahtar] = (async () => {
        const z = await zarflar(ad, yol, getir), aday = [];
        for (const [kaynak, zarf] of [['supabase', z.supabase], ['github', z.github]]) {
          if (!zarf) continue;
          try { aday.push({ kaynak, veri: await ac(zarf, parola) }); } catch (e) { /* bu kaynak çözülemedi */ }
        }
        if (!aday.length) throw new Error('Parola yanlış ya da veri çözülemedi.');
        aday.sort((a, b) => String(b.veri.olusturma || '').localeCompare(String(a.veri.olusturma || '')));   // sıralama kararlı: eşitse Supabase önde
        Object.defineProperty(aday[0].veri, '_kaynak', { value: aday[0].kaynak, enumerable: false });
        return aday[0].veri;
      })();
      cozOnb[anahtar].catch(() => { delete cozOnb[anahtar]; });
    }
    return cozOnb[anahtar];
  }
  /** Önbelleği temizler (yeni dosya yayınlandıktan sonra). */
  function sifirla() { Object.keys(zarfOnb).forEach((k) => delete zarfOnb[k]); Object.keys(cozOnb).forEach((k) => delete cozOnb[k]); }
  window.SifreliVeri = { zarflar, var: var_, coz, ac, sifirla };
})();
