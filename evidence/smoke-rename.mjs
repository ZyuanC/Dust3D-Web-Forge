// Rename + Save filename smoke test (headless Chrome via CDP).
const port = process.argv[2] ?? '9222';
const url = process.argv[3] ?? 'http://localhost:4173/';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dlDir = resolve('.workbuddy/dl-test');
rmSync(dlDir, { recursive: true, force: true });
mkdirSync(dlDir, { recursive: true });

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}

async function newTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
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
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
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

// Close stale tabs from earlier runs (an active one would pause the new tab).
for (const t of await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) {
  if (t.type === 'page') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
}
await sleep(300);
const tab = await newTab('about:blank');
const cdp = await connect(tab);
await cdp.send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb,localstorage' }).catch(() => {});
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }).catch(() => {});
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir }).catch(() => {});
await cdp.send('Page.navigate', { url });
await waitFor(cdp, `!!document.querySelector('.doc-title') && !document.querySelector('.tab-guard')`);
await sleep(2500);

const titleText = () => cdp.eval(`document.querySelector('.doc-title')?.textContent ?? null`);

async function setInput(value) {
  await cdp.eval(`(() => {
    const el = document.querySelector('.doc-title-edit');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}
async function pressEnter() {
  const p = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...p });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  await sleep(120);
}
async function pressEsc() {
  const p = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...p });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  await sleep(120);
}
async function openEditor() {
  // real left click on the title
  const box = await cdp.eval(`(() => { const r = document.querySelector('.doc-title').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(150);
}

check('initial title is untitled.ds3', (await titleText()) === 'untitled.ds3', String(await titleText()));

await openEditor();
const edit = await cdp.eval(`(() => { const el = document.querySelector('.doc-title-edit'); return el ? { focused: document.activeElement === el, value: el.value, sel: el.selectionStart + ':' + el.selectionEnd } : null; })()`);
check('left click opens an inline editor with the base name selected', edit && edit.focused && edit.value === 'untitled' && edit.sel === '0:8', JSON.stringify(edit));

await setInput('my model');
await pressEnter();
check('Enter commits the new name (shown as my model.ds3)', (await titleText()) === 'my model.ds3', String(await titleText()));
check('document.title follows the rename', (await cdp.eval(`document.title`)).includes('my model.ds3'));

await openEditor();
await setInput('should not stick');
await pressEsc();
check('Esc cancels the rename', (await titleText()) === 'my model.ds3' && !(await cdp.eval(`!!document.querySelector('.doc-title-edit')`)), String(await titleText()));

await openEditor();
await setInput('  bad/name:*?"<>|x.ds3  ');
await pressEnter();
check('name is sanitised (no path/illegal chars, one .ds3)', /^bad-name-+x\.ds3$/.test(await titleText()), String(await titleText()));

await openEditor();
await setInput('   ');
await pressEnter();
check('empty name falls back to untitled.ds3', (await titleText()) === 'untitled.ds3', String(await titleText()));

await openEditor();
await setInput('final name');
await pressEnter();
check('rename to final name', (await titleText()) === 'final name.ds3', String(await titleText()));

// Save twice: each download carries the name plus a millisecond timestamp.
const clickSave = () => cdp.eval(`(() => { [...document.querySelectorAll('.bar button')].find((b) => b.textContent.trim() === 'Save').click(); return true; })()`);
await clickSave();
await sleep(400);
await clickSave();
await sleep(900);
const files = readdirSync(dlDir);
const ds3 = files.filter((f) => /^final name_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}\.ds3$/.test(f)).sort();
check('Save downloads <name>_<YYYY-MM-DD_HH-MM-SS-SSS>.ds3 twice with distinct timestamps', ds3.length === 2, JSON.stringify(files));
for (const f of ds3) {
  const buf = readFileSync(resolve(dlDir, f));
  const isDs3 = buf[0] === 0xd3 && buf[1] === 0x3d && buf.toString('latin1').includes('<model name="model.xml"');
  check(`${f} is a real .ds3 file`, isDs3 && buf.length > 200, `${buf.length} bytes, magic=${buf[0].toString(16)}${buf[1].toString(16)}`);
}

// Autosaved session keeps the renamed title across reloads.
await cdp.send('Page.navigate', { url });
await waitFor(cdp, `!!document.querySelector('.doc-title') && !document.querySelector('.doc-title-edit')`);
await sleep(1200);
check('rename survives a reload (autosaved)', (await titleText()) === 'final name.ds3', String(await titleText()));

// --- Export .glb uses the same name + millisecond timestamp convention ---
await sleep(1500);
const canvases = await cdp.eval(`[...document.querySelectorAll('canvas')].map((c) => { const r = c.getBoundingClientRect(); return { cls: c.className, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })`);
const skel = canvases.find((c) => /skeleton/i.test(c.cls)) ?? canvases[0];
const cx = Math.round(skel.x + skel.w * 0.4);
const cy = Math.round(skel.y + skel.h * 0.45);
const clickAt = async (x, y) => {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(120);
};
const pressKey = async (key, code, vk) => {
  const p = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...p });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  await sleep(100);
};
await clickAt(cx, cy); // focus canvas
await pressKey('a', 'KeyA', 65);
await clickAt(cx, cy);
await clickAt(cx + 60, cy + 20);
await pressKey('Escape', 'Escape', 27);
await sleep(2500);
const rows = await cdp.eval(`document.querySelectorAll('.parts-list li.part-row:not(.group-row)').length`);
check('a part can be added for export', rows >= 1, `rows=${rows}`);
await cdp.eval(`(() => { [...document.querySelectorAll('.bar button')].find((b) => b.textContent.trim() === 'Export .glb').click(); return true; })()`);
await sleep(1800);
const glbs = readdirSync(dlDir).filter((f) => /^final name_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}\.glb$/.test(f));
check('Export .glb downloads <name>_<YYYY-MM-DD_HH-MM-SS-SSS>.glb', glbs.length === 1, JSON.stringify(readdirSync(dlDir)));
if (glbs.length) {
  const b = readFileSync(resolve(dlDir, glbs[0]));
  check('exported file is a real .glb', b.toString('latin1', 0, 4) === 'glTF', `${b.length} bytes, magic=${b.toString('latin1', 0, 4)}`);
}

const exceptions = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
check('no uncaught exceptions', exceptions.length === 0, `${exceptions.length}`);

await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`);
rmSync(dlDir, { recursive: true, force: true });
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
