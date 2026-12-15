import { expect, it } from 'vitest';
import { createHeadlessBrowser, findBrowser } from './headless-browser.ts';
import { clickExpression, fillExpression, locateExpression, locateFieldExpression, STATE_EXPRESSION, unmarkExpression } from './web-browse-session.ts';

// Runs where a Chromium is installed (CI); skipped elsewhere. The page is built in place, nothing is fetched.
const PAGE = `(() => {
  document.body.innerHTML = '<button>Ara</button><div id="open"></div><div id="closed"></div><iframe id="same"></iframe><iframe id="other" sandbox="allow-scripts" srcdoc="<button>Yabancı</button>"></iframe>';
  const open = document.getElementById('open').attachShadow({ mode: 'open' });
  open.innerHTML = '<p id="out">gölge metni</p><label for="city">Şehir</label><input id="city"><button id="send">Gönder sonucu</button>';
  open.getElementById('send').addEventListener('click', () => { open.getElementById('out').textContent = 'gölgede tıklandı ' + open.getElementById('city').value; });
  document.getElementById('closed').attachShadow({ mode: 'closed' }).innerHTML = '<button>Gizli</button>';
  const doc = document.getElementById('same').contentDocument;
  doc.body.innerHTML = '<p>çerçeve metni</p><button>Çerçeve düğmesi</button>';
  doc.querySelector('button').addEventListener('click', () => { doc.querySelector('p').textContent = 'çerçevede tıklandı'; });
  return true;
})()`;

it.skipIf(!findBrowser())('finds, fills and clicks inside open shadow roots and same-origin frames, never closed roots or other origins', async () => {
  const browser = createHeadlessBrowser({ idleMs: 1000 });
  const page = await browser.openPage({ guardNetwork: true });
  let step = 'build';
  const run = async <T,>(name: string, expression: string) => { step = name; return page.evaluate<T>(expression); };
  try {
    expect(await run<boolean>('s1', PAGE)).toBe(true);
    expect(await run<unknown>('s2', locateFieldExpression('Şehir', 'f1'))).toMatchObject({ found: 1, tag: 'input' });
    expect(await run<boolean>('s3', fillExpression('f1', 'Ankara'))).toBe(true);
    expect(await run<unknown>('s4', locateExpression('Gönder sonucu', 'button', 'c1'))).toMatchObject({ found: 1, tag: 'button' });
    expect(await run<boolean>('s5', clickExpression('c1'))).toBe(true);
    expect(await run<unknown>('s6', locateExpression('Çerçeve düğmesi', 'button', 'c2'))).toMatchObject({ found: 1 });
    expect(await run<boolean>('s7', clickExpression('c2'))).toBe(true);
    expect(await run<unknown>('s8', locateExpression('Gizli', 'button', 'c3'))).toEqual({ found: 0 });
    expect(await run<unknown>('s9', locateExpression('Yabancı', 'button', 'c4'))).toEqual({ found: 0 });
    expect(await run<unknown>('s10', locateExpression('Ara', 'button', 'c5'))).toMatchObject({ found: 1 });
    expect(await run<boolean>('s11', unmarkExpression('c5'))).toBe(true);
    const state = await run<{ text: string }>('s12', STATE_EXPRESSION);
    expect(state.text).toContain('gölgede tıklandı Ankara');
    expect(state.text).toContain('çerçevede tıklandı');
    expect(state.text).not.toContain('Gizli');
    expect(state.text).not.toContain('Yabancı');
  } catch (error) { throw new Error('failed at ' + step + ': ' + String((error as Error)?.message || error)); } finally { await page.close(); browser.shutdown(); }
}, 60000);
