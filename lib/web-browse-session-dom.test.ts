import { describe, expect, it } from 'vitest';
import { createHeadlessBrowser, findBrowser } from './headless-browser.ts';
import { clickExpression, fillExpression, locateExpression, locateFieldExpression, STATE_EXPRESSION, unmarkExpression } from './web-browse-session.ts';

// Runs where a Chromium is installed (CI); skipped elsewhere. Each page is built in place, nothing is fetched.
async function withPage(build: string, steps: (run: <T>(name: string, expression: string) => Promise<T>) => Promise<void>): Promise<void> {
  const browser = createHeadlessBrowser({ idleMs: 1000 });
  const page = await browser.openPage({ guardNetwork: true });
  let step = 'build';
  const run = async <T,>(name: string, expression: string) => { step = name; return page.evaluate<T>(expression); };
  try {
    expect(await run<boolean>('build', build)).toBe(true);
    await steps(run);
  } catch (error) { throw new Error('failed at ' + step + ': ' + String((error as Error)?.message || error)); } finally { await page.close(); browser.shutdown(); }
}

const SHADOW = `(() => {
  document.body.innerHTML = '<button>Ara</button><div id="open"></div><div id="closed"></div>';
  const open = document.getElementById('open').attachShadow({ mode: 'open' });
  open.innerHTML = '<p id="out">gölge metni</p><label for="city">Şehir</label><input id="city"><button id="send">Gönder sonucu</button>';
  open.getElementById('send').addEventListener('click', () => { open.getElementById('out').textContent = 'gölgede tıklandı ' + open.getElementById('city').value; });
  document.getElementById('closed').attachShadow({ mode: 'closed' }).innerHTML = '<button>Gizli</button>';
  return true;
})()`;

const SAME_FRAME = `(() => {
  document.body.innerHTML = '<p>ana sayfa</p><iframe id="same"></iframe>';
  const doc = document.getElementById('same').contentDocument;
  doc.body.innerHTML = '<p>çerçeve metni</p><button>Çerçeve düğmesi</button>';
  doc.querySelector('button').addEventListener('click', () => { doc.querySelector('p').textContent = 'çerçevede tıklandı'; });
  return true;
})()`;

const OTHER_FRAME = `new Promise(resolve => {
  document.body.innerHTML = '<p>ana sayfa</p><iframe id="other" sandbox="allow-scripts" srcdoc="<button>Yabancı</button>"></iframe>';
  document.getElementById('other').addEventListener('load', () => resolve(true), { once: true });
  setTimeout(() => resolve(true), 2000);
})`;

const PROBES: Record<string, string> = {
  sandboxedSrcdoc: '<iframe sandbox="allow-scripts" srcdoc="<button>Yabancı</button>"></iframe>',
  sandboxedEmpty: '<iframe sandbox="allow-scripts"></iframe>',
  plainSrcdoc: '<iframe srcdoc="<button>Yabancı</button>"></iframe>',
  dataUrl: '<iframe src="data:text/html,<button>Yabancı</button>"></iframe>',
};
describe.skipIf(!findBrowser())('diagnostic: which frame kinds the lean browser survives', () => {
  for (const [name, html] of Object.entries(PROBES)) it(name, async () => {
    const browser = createHeadlessBrowser({ idleMs: 1000 });
    const page = await browser.openPage({ guardNetwork: true });
    let outcome = 'ok';
    try {
      await page.evaluate(`new Promise(r => { document.body.innerHTML = ${JSON.stringify(html)}; const f = document.querySelector('iframe'); f.addEventListener('load', () => r(true), { once: true }); setTimeout(() => r(true), 2000); })`);
      outcome = 'ok ' + JSON.stringify(await page.evaluate(locateExpression('Yabancı', 'button', 'p1')));
    } catch (error) { outcome = 'error ' + String((error as Error)?.message || error); } finally { await page.close(); browser.shutdown(); }
    console.log('FRAME_PROBE ' + name + ' ' + outcome);
  }, 60000);
});

describe.skipIf(!findBrowser())('page actions reach open shadow roots and same-origin frames only', () => {
  it('finds, fills and clicks inside an open shadow root, never a closed one', async () => {
    await withPage(SHADOW, async run => {
      expect(await run<unknown>('field', locateFieldExpression('Şehir', 'f1'))).toMatchObject({ found: 1, tag: 'input' });
      expect(await run<boolean>('fill', fillExpression('f1', 'Ankara'))).toBe(true);
      expect(await run<unknown>('locate', locateExpression('Gönder sonucu', 'button', 'c1'))).toMatchObject({ found: 1, tag: 'button' });
      expect(await run<boolean>('click', clickExpression('c1'))).toBe(true);
      expect(await run<unknown>('closed', locateExpression('Gizli', 'button', 'c3'))).toEqual({ found: 0 });
      expect(await run<unknown>('light', locateExpression('Ara', 'button', 'c5'))).toMatchObject({ found: 1 });
      expect(await run<boolean>('unmark', unmarkExpression('c5'))).toBe(true);
      const state = await run<{ text: string }>('state', STATE_EXPRESSION);
      expect(state.text).toContain('gölgede tıklandı Ankara');
      expect(state.text).not.toContain('Gizli');
    });
  }, 60000);

  it('finds and clicks inside a same-origin frame', async () => {
    await withPage(SAME_FRAME, async run => {
      expect(await run<unknown>('locate', locateExpression('Çerçeve düğmesi', 'button', 'c2'))).toMatchObject({ found: 1 });
      expect(await run<boolean>('click', clickExpression('c2'))).toBe(true);
      expect((await run<{ text: string }>('state', STATE_EXPRESSION)).text).toContain('çerçevede tıklandı');
    });
  }, 60000);

  it('never reaches into a frame of another origin', async () => {
    await withPage(OTHER_FRAME, async run => {
      expect(await run<unknown>('locate', locateExpression('Yabancı', 'button', 'c4'))).toEqual({ found: 0 });
      expect((await run<{ text: string }>('state', STATE_EXPRESSION)).text).not.toContain('Yabancı');
    });
  }, 60000);
});
