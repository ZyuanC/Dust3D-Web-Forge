// UI smoke test: add a part, duplicate, undo/redo, copy + paste through the clipboard,
// toasts, filter focus, undo tooltip. Needs the preview server and Chrome with CDP.
const port = process.argv[2] ?? '9222';
const url = process.argv[3] ?? 'http://localhost:4173/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  if (!res.ok) throw new Error('new tab failed: ' + res.status);
  return res.json();
}
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) this.events.push(msg);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result.value;
  }
}
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  return cdp;
}
async function waitFor(cdp, expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await cdp.eval(expression)) return true; } catch {}
    await sleep(150);
  }
  return false;
}

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}

const tab = await newTab('about:blank');
const cdp = await connect(tab);
await cdp.send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb,localstorage' }).catch(() => {});
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
// capture what the app writes to the system clipboard (headless may deny the read side)
await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    (() => {
      const clip = navigator.clipboard;
      const captured = { text: null, err: null };
      Object.defineProperty(clip, '__captured', { value: captured });
      if (clip && clip.writeText) {
        const orig = clip.writeText.bind(clip);
        Object.defineProperty(clip, 'writeText', {
          configurable: true, writable: true,
          value: (text) => { captured.text = text; return orig(text).catch((e) => { captured.err = e.message; throw e; }); },
        });
      }
    })();
  `,
});
await cdp.send('Page.navigate', { url });
const mounted = await waitFor(cdp, `!!document.querySelector('#app canvas') && !document.querySelector('.tab-guard')`);
check('app mounts', mounted);
await sleep(3500); // engine warm-up + controller listeners
await key('Escape'); // headless drops the very first key after a navigation; this one is harmless
await sleep(250);

const canvases = await cdp.eval(`
  [...document.querySelectorAll('canvas')].map((c, i) => {
    const r = c.getBoundingClientRect();
    return { i, cls: c.className, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  })
`);
console.log('canvases:', JSON.stringify(canvases));

async function key(k, { code, vk, modifiers = 0 } = {}) {
  const params = {
    key: k, code: code ?? (k.length === 1 ? 'Key' + k.toUpperCase() : k),
    windowsVirtualKeyCode: vk ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : undefined),
    nativeVirtualKeyCode: vk ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : undefined),
    modifiers,
  };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...params });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  await sleep(90);
}
async function clickAt(x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(130);
}

const skel = canvases.find((c) => /skeleton/i.test(c.cls)) ?? canvases[0];
const ROW = `document.querySelectorAll('.parts-list li.part-row:not(.group-row)').length`;
const rowCount = () => cdp.eval(ROW);
const readState = () => cdp.eval(`({
  toast: document.querySelector('.toast')?.textContent ?? '',
  status: document.querySelector('.status')?.textContent ?? '',
  filter: !!document.querySelector('.parts-filter input'),
  undoTitle: [...document.querySelectorAll('button')].find(b => /undo/i.test(b.textContent))?.title ?? '',
  redoTitle: [...document.querySelectorAll('button')].find(b => /redo/i.test(b.textContent))?.title ?? '',
})`);

// Headless Chrome swallows Ctrl+C from CDP after a navigation (browser copy accelerator),
// so send that one as a synthetic KeyboardEvent on window (same path the app listens to).
const press = (k, { ctrl = false, shift = false } = {}) =>
  cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ctrlKey: ${ctrl}, shiftKey: ${shift}, bubbles: true, cancelable: true })), new Promise(r => setTimeout(r, 150))`);

// --- no-selection shortcuts show a toast ---
await press('c', { ctrl: true });
let s = await readState();
check('Ctrl+C with no selection shows a toast', /select a part to copy/i.test(s.toast), s.toast);
await sleep(1700);
await key('d', { modifiers: 2 });
s = await readState();
check('Ctrl+D with no selection shows a toast', /select a part to duplicate/i.test(s.toast), s.toast);
await sleep(1700);
await key('h');
s = await readState();
check('H with no selection shows a toast', /select a part first/i.test(s.toast), s.toast);
await sleep(1700);

// --- add a two-node part in the skeleton canvas ---
const cx = Math.round(skel.x + skel.w * 0.4);
const cy = Math.round(skel.y + skel.h * 0.45);
await clickAt(cx, cy); // focus canvas
await key('a');
await clickAt(cx, cy);
await clickAt(cx + 60, cy + 20);
await key('Escape');
await sleep(400);
s = await readState();
check('parts filter appears once a part exists', s.filter);
check('one part row after adding', (await rowCount()) === 1, `rows=${await rowCount()}`);

// --- select all + duplicate ---
await key('a', { modifiers: 2 });
await sleep(120);
await key('d', { modifiers: 2 });
await sleep(500);
s = await readState();
check('Ctrl+D duplicates the selected part', (await rowCount()) === 2, `rows=${await rowCount()}`);
check('undo tooltip carries the label', /Undo: Duplicate parts/i.test(s.undoTitle), s.undoTitle);

// --- undo / redo keep labels ---
await key('z', { modifiers: 2 });
await sleep(400);
s = await readState();
check('Ctrl+Z undoes the duplicate', (await rowCount()) === 1, `rows=${await rowCount()}`);
check('redo tooltip carries the label', /Redo: Duplicate parts/i.test(s.redoTitle), s.redoTitle);
await key('z', { modifiers: 10 }); // Ctrl+Shift
await sleep(400);
check('Ctrl+Shift+Z redoes the duplicate', (await rowCount()) === 2, `rows=${await rowCount()}`);

// --- copy through the real clipboard, then paste via a paste event ---
// Capture what the app writes: headless may deny the read side, and writeText may reject
// without a user gesture, so record the call itself.
const hook = await cdp.eval(`(() => {
  window.__clip = { text: null, err: null };
  const c = navigator.clipboard;
  if (!c || !c.writeText) return 'no clipboard api';
  const orig = c.writeText.bind(c);
  Object.defineProperty(c, 'writeText', {
    configurable: true,
    value: (t) => { window.__clip.text = t; return orig(t).catch((e) => { window.__clip.err = e.message; throw e; }); },
  });
  return 'hooked';
})()`);
await key('a', { modifiers: 2 }); // undo/redo may prune the selection: select everything again
await sleep(150);
await press('c', { ctrl: true });
await sleep(300);
const captured = await cdp.eval(`window.__clip ?? null`);
const clipText = captured?.text ?? '';
const clipOk = typeof clipText === 'string' && clipText.includes('dust3d-parts');
check('Ctrl+C writes parts JSON to the clipboard', clipOk, clipOk ? `${clipText.length} chars (${hook}), write error: ${captured.err ?? 'none'}` : `${hook}: ` + JSON.stringify(captured));
if (clipOk) {
  const beforePaste = await rowCount();
  const copiedParts = (clipText.match(/"kind":"part"/g) ?? []).length;
  await cdp.eval(`(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', ${JSON.stringify(clipText)});
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
  await sleep(500);
  const afterPaste = await rowCount();
  check('paste event adds the copied parts', copiedParts === 2 && afterPaste === beforePaste + copiedParts, `rows ${beforePaste} → ${afterPaste}, copied parts ${copiedParts}`);
  s = await readState();
  check('undo tooltip says Paste parts', /Undo: Paste parts/i.test(s.undoTitle), s.undoTitle);
  await key('z', { modifiers: 2 });
  await sleep(400);
  check('one undo removes the pasted parts', (await rowCount()) === 2, `rows=${await rowCount()}`);
  // undo restore tooltip back to Duplicate parts
  s = await readState();
  check('after undoing the paste, undo label is Duplicate parts', /Undo: Duplicate parts/i.test(s.undoTitle), s.undoTitle);
}

// --- pasting plain non-Dust3D text does nothing ---
const before = await rowCount();
await cdp.eval(`(() => {
  const dt = new DataTransfer();
  dt.setData('text/plain', 'just some text');
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return true;
})()`);
await sleep(300);
check('foreign clipboard text is ignored', (await rowCount()) === before, `rows=${await rowCount()}`);

// --- parts filter: Ctrl+F focuses it, typing filters, Esc clears ---
await key('f', { modifiers: 2 });
await sleep(150);
const focused = await cdp.eval(`document.activeElement === document.querySelector('.parts-filter input')`);
check('Ctrl+F focuses the parts filter', focused);
await cdp.send('Input.insertText', { text: 'zzz-no-such-part' });
await sleep(250);
const emptyText = await cdp.eval(`document.querySelector('.parts-list .parts-empty')?.textContent ?? ''`);
check('filter hides non-matching parts', /No matching parts/i.test(emptyText), emptyText);
await key('Escape');
await sleep(200);
const cleared = await cdp.eval(`(() => { const i = document.querySelector('.parts-filter input'); return !i || i.value === ''; })()`);
check('Esc clears the filter', cleared);
check('rows visible again after clearing filter', (await rowCount()) === before, `rows=${await rowCount()}`);

// --- no uncaught exceptions ---
const errors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails?.exception?.description ?? e.params.exceptionDetails?.text);
check('no uncaught exceptions', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 300));

try { await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`); } catch {}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
