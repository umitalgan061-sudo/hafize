// Local test pages, served from memory by the test's own route handler under a reserved test
// host (.test is never resolved on the public internet). Nothing here reaches a real site.
export const ORIGIN = 'https://fixtures.hafize.test';

const page = (title, body, script = '') => `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:sans-serif} .uzun{height:3000px}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;

export const FIXTURES = {
  '/': page('Hafize test sayfası', `
<h1>Hoş geldin</h1>
<p id="sayac">Sayaç: 0</p>
<button type="button" onclick="document.getElementById('sayac').textContent='Sayaç: '+(++window.n)">Sayacı artır</button>
<p><a href="/ikinci">İkinci sayfa</a></p>
<p><a href="/sekme" target="_blank" rel="noopener">Yeni sekmede aç</a></p>
<p><a href="/indir.txt" download>Raporu indir</a></p>
<div id="kabuk"></div>
<form method="post" action="/kaydet">
  <label>Ad <input name="ad" type="text"></label>
  <label>Şehir <select name="sehir"><option value="">Seç</option><option>Ankara</option><option>İzmir</option></select></label>
  <label>Parola <input name="parola" type="password"></label>
  <button type="submit">Gönder</button>
</form>
<div class="uzun"></div>
<p id="alt">Sayfanın sonu</p>`, `window.n=0;const host=document.getElementById('kabuk');host.attachShadow({mode:'open'}).innerHTML='<p>Gölge içerik</p>';`),
  '/ikinci': page('İkinci sayfa', '<h1>İkinci sayfa içeriği</h1><p><a href="/">Ana sayfa</a></p>'),
  '/sekme': page('Yeni sekme', '<h1>Yeni sekme içeriği</h1>'),
  '/gec': page('Geç yüklenen', '<p id="durum">Yükleniyor</p>', "setTimeout(()=>{document.getElementById('durum').textContent='Hazır sonuç'},700)")
};

export const DOWNLOAD_BODY = 'Hafize indirme testi\n';
