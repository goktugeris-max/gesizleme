#!/usr/bin/env python3
"""Laboratuvara yeni araç iskeleti kurar (çalışan küçük bir örnekle gelir).

Kullanım:
  python3 scripts/lab_yeni_arac.py <kimlik> "<Araç adı>" "<kısa açıklama>"
  örnek: python3 scripts/lab_yeni_arac.py ornek "PTF aylık özet" "Son 30 günün PTF'si, önceki 30 günle"

Oluşturur (kimlik yalnız a-z, 0-9 ve alt çizgi):
  collector/lab_<kimlik>.py            hesap (lab_ortak ile açık veriyi okur, data/lab/<kimlik>.json yazar)
  laboratuvar/<kimlik>.js              sayfa bölümü (window.LabAraclari.<kimlik>.ciz)
  scripts/lab_<kimlik>_sayfa_test.js   sayfa duman testi
  laboratuvar/notlar/<kimlik>.md       araç notu (kaynak, yöntem, sınırlar)
  .github/workflows/lab-<kimlik>.yml   Actions (elle + günlük; PR'da yalnız sınama)
Sonra ekrana laboratuvar.js ARACLAR listesine eklenecek satırı yazar (dosyaya dokunmaz: her araç ayrı PR'da gelirken çakışma çıkmasın).
Deneme: python3 scripts/lab_dene.py <kimlik>
"""
import os
import re
import sys

KOK = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

PY = '''"""Laboratuvar: @AD@ → data/lab/@KIMLIK@.json.

Ne yapar: (buraya bir iki cümle: hangi açık veriyi okur, ne hesaplar, hangi açık kaynak kütüphaneyi kullanır.)
Bu iskeletteki örnek: PTF günlük ortalamasının son 30 gününü önceki 30 günle kıyaslar. Kendi hesabınızla değiştirin.
Yalnız ŞİFRESİZ veri (lab_ortak.veri şifreli dosyayı okumaz). Tahmin/hesap karar için değil, fikir içindir.
Kullanım: python3 collector/lab_@KIMLIK@.py      (deneme: python3 scripts/lab_dene.py @KIMLIK@)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab_ortak  # noqa: E402


def hesapla():
    ptf = lab_ortak.veri("ptf.json")
    gun = sorted((k, float(v)) for k, v in ptf["gunluk"].items() if v is not None)
    if len(gun) < 60:
        raise SystemExit("PTF günlük verisi 60 günden kısa")
    son, onceki = [v for _, v in gun[-30:]], [v for _, v in gun[-60:-30]]
    ort = lambda a: sum(a) / len(a)  # noqa: E731
    return {
        "arac": {"ad": "@AD@", "kaynak": "ptf.json (EPİAŞ PTF)", "lisans": "-"},
        "donem": {"bas": gun[-30][0], "bit": gun[-1][0]},
        "son30": round(ort(son), 1), "onceki30": round(ort(onceki), 1),
        "degisim_yuzde": round((ort(son) / ort(onceki) - 1) * 100, 1),
        "gunluk": [{"t": k, "v": round(v, 1)} for k, v in gun[-60:]],
    }


def main():
    sonuc = hesapla()
    yol = lab_ortak.yaz("@KIMLIK@.json", sonuc)
    print(f"@KIMLIK@: son 30 gün {sonuc['son30']} TL/MWh, değişim %{sonuc['degisim_yuzde']} → {yol}")


if __name__ == "__main__":
    main()
'''

JS = '''/* Laboratuvar aracı: @AD@.
 * Veri: ../data/lab/@KIMLIK@.json (Actions "Laboratuvar: @AD@" → collector/lab_@KIMLIK@.py). */
(function (kok, fabrika) {
  const m = fabrika();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { kok.LabAraclari = kok.LabAraclari || {}; kok.LabAraclari.@KIMLIK@ = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const sayi = (v, n = 0) => {
    if (v == null || !isFinite(v)) return '–';
    const k = 10 ** n, r = Math.round(Number(v) * k) / k;
    return (r === 0 ? 0 : r).toLocaleString('tr-TR', { minimumFractionDigits: n, maximumFractionDigits: n });
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const renk = ad => (typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement).getPropertyValue(ad).trim() : '') || '#555';
  let grafik = null;

  async function ciz(el) {
    el.innerHTML = '<p class="iskelet">Yükleniyor…</p>';
    let V;
    try {
      const r = await fetch('../data/lab/@KIMLIK@.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      V = await r.json();
    } catch (e) {
      el.innerHTML = '<p class="not">Sonuç dosyası henüz yok. Actions sekmesinden "Laboratuvar: @AD@" iş akışını çalıştırın.</p>';
      return;
    }
    el.innerHTML = `
      <section class="panel">
        <h2>@AD@</h2>
        <p class="aciklama">@ALT@</p>
        <div class="olcum-seridi" style="--sutun:3">
          <div><div class="et">Son 30 gün ortalaması</div><div class="dg">${sayi(V.son30)} <small>TL/MWh</small></div><div class="al">${esc(V.donem.bas)} – ${esc(V.donem.bit)}</div></div>
          <div><div class="et">Önceki 30 gün</div><div class="dg">${sayi(V.onceki30)} <small>TL/MWh</small></div></div>
          <div><div class="et">Değişim</div><div class="dg">%${sayi(V.degisim_yuzde, 1)}</div></div>
        </div>
        <div class="grafik"><canvas id="lab@KIMLIK@"></canvas></div>
        <p class="kucuk">Kaynak: ${esc(V.arac.kaynak)}. Güncelleme: ${esc(V.guncelleme)}.</p>
      </section>`;
    if (typeof Chart === 'undefined') return;
    if (grafik) grafik.destroy();
    Chart.defaults.font.family = "'IBM Plex Sans', sans-serif";
    Chart.defaults.color = renk('--yazi-3');
    Chart.defaults.borderColor = renk('--cizgi');
    grafik = new Chart(document.getElementById('lab@KIMLIK@'), {
      type: 'line',
      data: { labels: V.gunluk.map(x => x.t.slice(5)), datasets: [{ label: 'PTF', data: V.gunluk.map(x => x.v), borderColor: renk('--vurgu'), borderWidth: 2, pointRadius: 0 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 8, maxRotation: 0 } } } },
    });
  }

  return { ciz, sayi };
});
'''

TEST = '''// Laboratuvar @AD@ sayfası için duman testi (tarayıcısız, sahte DOM).
// Kullanım: python3 scripts/lab_dene.py @KIMLIK@   (ya da elle: node scripts/lab_@KIMLIK@_sayfa_test.js <sonuç.json>)
'use strict';
const fs = require('fs');
const path = require('path');
const veri = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dosya = path.join(__dirname, '..', 'laboratuvar', '@KIMLIK@.js');
const hata = [];
if (!veri.gunluk || !veri.gunluk.length) hata.push('sonuçta günlük seri yok');
global.self = global; global.window = global;
global.document = { documentElement: {}, getElementById: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.fetch = async () => ({ ok: true, json: async () => veri });
new Function('self', 'module', fs.readFileSync(dosya, 'utf8'))(global, undefined);
const el = { innerHTML: '', querySelectorAll: () => [] };
global.LabAraclari.@KIMLIK@.ciz(el).then(() => {
  const h = el.innerHTML;
  for (const b of ['@AD@', 'lab@KIMLIK@', 'Değişim']) if (!h.includes(b)) hata.push(`sayfada yok: ${b}`);
  if (/undefined|NaN/.test(h)) hata.push('sayfada undefined/NaN var');
  if (hata.length) { console.error('BAŞARISIZ: ' + hata.join('; ')); process.exit(1); }
  console.log('TAMAM (sayfa ' + h.length + ' karakter)');
}).catch(e => { console.error('BAŞARISIZ:', e); process.exit(1); });
'''

NOT = '''# @AD@ (@TARIH@, taslak)

- Amaç: @ALT@
- Hesap: `collector/lab_@KIMLIK@.py`, iş akışı `lab-@KIMLIK@.yml` ("Laboratuvar: @AD@"; elle, her gün; betik main'de değişince; PR'da yalnız sınama), çıktı `data/lab/@KIMLIK@.json` (bot yazar, elle commit etmeyin), sayfa `laboratuvar/@KIMLIK@.js` (kimlik `@KIMLIK@`).
- Veri: yalnız ŞİFRESİZ açık veri (`collector/lab_ortak.py` şifreli dosyayı okumaz). Kaynak, yöntem ve KÜTÜPHANE LİSANSI buraya yazılır.
- Sınırlar: (varsayımlar, neyi bilmediği, hangi kararda kullanılmaması gerektiği)
- Sınama: `python3 scripts/lab_dene.py @KIMLIK@` (çıktı depoya yazılmaz).
- `laboratuvar.js` `ARACLAR` listesine eklenecek satır:
  `{ id: '@KIMLIK@', dosya: '@KIMLIK@.js', ad: '@AD@', alt: '@ALT@' },`
'''

YML = '''name: 'Laboratuvar: @AD@'

# Laboratuvar aracı: @ALT@ → data/lab/@KIMLIK@.json (laboratuvar/ sayfası gösterir). Secret gerekmez.
on:
  workflow_dispatch:         # Actions sekmesinden elle çalıştırma
  schedule:
    - cron: '30 19 * * *'    # her gün 22:30 (TSİ); ihtiyaca göre değiştirin
  push:
    branches: [main]
    paths: ['collector/lab_@KIMLIK@.py', 'collector/lab_ortak.py']
  pull_request:              # PR'da yalnız sınama: hesaplar, sonucu kaydetmez
    paths: ['collector/lab_@KIMLIK@.py', 'collector/lab_ortak.py', '.github/workflows/lab-@KIMLIK@.yml']

permissions:
  contents: write
  actions: write             # sonuçtan sonra siteyi yeniden yayınlamak için (Pages iş akışını başlatır)

concurrency:
  group: lab-@KIMLIK@
  cancel-in-progress: false

jobs:
  hesapla:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v6

      - uses: actions/setup-python@v6
        with:
          python-version: '3.12'

      # Gerekli kütüphaneyi SABİT sürümle kurun, ör.: run: pip install "paket==1.2.3"

      - name: Hesapla
        run: python collector/lab_@KIMLIK@.py
        timeout-minutes: 20

      - name: Sonucu kaydet
        id: kaydet
        if: github.event_name != 'pull_request'
        run: |
          [ -f data/lab/@KIMLIK@.json ] || { echo "Sonuç dosyası oluşmadı"; exit 1; }
          git config user.name "ges-bot"
          git config user.email "ges-bot@users.noreply.github.com"
          git add data/lab/@KIMLIK@.json
          if git diff --staged --quiet; then echo "degisti=hayir" >> "$GITHUB_OUTPUT"; exit 0; fi
          git commit -m "Laboratuvar @AD@ güncellendi"
          git pull --rebase origin main
          git push
          echo "degisti=evet" >> "$GITHUB_OUTPUT"

      - name: Siteyi yeniden yayınla
        # Botun commit'i Pages iş akışını kendiliğinden tetiklemez; elle başlatılır
        if: steps.kaydet.outputs.degisti == 'evet'
        env:
          GH_TOKEN: ${{ github.token }}
        run: gh workflow run static.yml --ref main
'''


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    kimlik, ad = sys.argv[1], sys.argv[2]
    alt = sys.argv[3] if len(sys.argv) > 3 else ad
    if not re.fullmatch(r"[a-z][a-z0-9_]{1,30}", kimlik):
        sys.exit("Kimlik küçük harf, rakam ve alt çizgiden oluşmalı (ör. ptf_ozet)")
    if "'" in ad or "'" in alt or "@" in ad + alt:
        sys.exit("Ad ve açıklamada tek tırnak ya da @ kullanmayın (betik/iş akışı metnini bozar)")
    from datetime import date
    dosyalar = {
        f"collector/lab_{kimlik}.py": PY, f"laboratuvar/{kimlik}.js": JS,
        f"scripts/lab_{kimlik}_sayfa_test.js": TEST, f"laboratuvar/notlar/{kimlik}.md": NOT,
        f".github/workflows/lab-{kimlik}.yml": YML,
    }
    var = [y for y in dosyalar if os.path.exists(os.path.join(KOK, y))]
    if var:
        sys.exit("Zaten var, üzerine yazılmadı: " + ", ".join(var))
    tarih = date.today().strftime("%-d.%-m.%Y")
    for yol, sablon in dosyalar.items():
        icerik = sablon.replace("@KIMLIK@", kimlik).replace("@AD@", ad).replace("@ALT@", alt).replace("@TARIH@", tarih)
        tam = os.path.join(KOK, yol)
        os.makedirs(os.path.dirname(tam), exist_ok=True)
        with open(tam, "w", encoding="utf-8") as f:
            f.write(icerik)
        print("oluşturuldu:", yol)
    print("\nlaboratuvar/laboratuvar.js ARACLAR listesine şu satırı ekleyin:")
    print(f"    {{ id: '{kimlik}', dosya: '{kimlik}.js', ad: '{ad}', alt: '{alt}' }},")
    print(f"\nDeneme: python3 scripts/lab_dene.py {kimlik}")


if __name__ == "__main__":
    main()
