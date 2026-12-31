// Smoke test: single-tab guard across two real tabs via Chrome DevTools Protocol.
// Usage: node evidence/smoke-multitab.mjs <port>   (Chrome must be running with --remote-debugging-port)
const port = process.argv[2] ?? '9222';
const url = process.argv[3] ?? 'http://localhost:4173/';

async function listTargets() {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return res.json();
}

async function newTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  if (!res.ok) throw new Error('new tab failed: ' + res.status + ' ' + (await res.text()));
  return res.json();
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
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
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  return cdp;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cdp, expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      if (await cdp.eval(expression)) return true;
    } catch {}
    await sleep(150);
  }
  return false;
}

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}

// --- tab 1: fresh, should become the editor ---
const tab1 = await newTab(url);
const c1 = await connect(tab1);
const mounted1 = await waitFor(c1, `!!document.querySelector('#app canvas') && !document.querySelector('.tab-guard')`);
check('tab1 mounts the editor', mounted1);
const title1 = await c1.eval(`document.title`);
check('tab1 has document title', title1.length > 0, title1);

// --- tab 2: same app url, should be paused ---
const tab2 = await newTab(url);
const c2 = await connect(tab2);
const paused2 = await waitFor(c2, `!!document.querySelector('.tab-guard')`);
check('tab2 shows the pause page', paused2);
const guardText = await c2.eval(`document.querySelector('.tab-guard h2')?.textContent ?? ''`);
check('tab2 pause title', /already open in another tab/i.test(guardText), guardText);
const tab2Mounted = await c2.eval(`!!document.querySelector('#app canvas')`);
check('tab2 does not mount the editor', !tab2Mounted);
const tab2Name = await c2.eval(`window.name`);
check('tab2 leaves window.name empty', tab2Name === '', tab2Name);

// --- tab 2 takes over ---
await c2.eval(`document.querySelector('.tab-guard [data-act="take"]').click()`);
const moved1 = await waitFor(c1, `!!document.querySelector('.tab-guard')`, 8000);
check('tab1 goes dormant with the moved page', moved1);
const movedTitle = await c1.eval(`document.querySelector('.tab-guard h2')?.textContent ?? ''`);
check('tab1 moved title', /moved to another tab/i.test(movedTitle), movedTitle);
const mounted2 = await waitFor(c2, `!!document.querySelector('#app canvas') && !document.querySelector('.tab-guard')`, 8000);
check('tab2 mounts the editor after taking over', mounted2);
const tab1Name = await c1.eval(`window.name`);
check('tab1 cleared window.name on release', tab1Name === '', tab1Name);

// --- original tab takes back ---
await c1.eval(`document.querySelector('.tab-guard [data-act="take"]').click()`);
const mounted1Again = await waitFor(c1, `!!document.querySelector('#app canvas') && !document.querySelector('.tab-guard')`, 8000);
check('tab1 can take editing back', mounted1Again);
const moved2 = await waitFor(c2, `!!document.querySelector('.tab-guard')`, 8000);
check('tab2 goes dormant again', moved2);

// --- no uncaught page errors on the active tab ---
const errors = c1.events.filter((e) => e.method === 'Runtime.exceptionThrown');
check('no uncaught exceptions in tab1', errors.length === 0, errors.map((e) => e.params.exceptionDetails?.text).join('; '));

for (const t of [tab1, tab2]) {
  try { await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); } catch {}
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
