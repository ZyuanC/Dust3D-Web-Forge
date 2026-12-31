// One editor tab per browser: autosave keeps a single session in IndexedDB, so two tabs
// editing at once would overwrite each other's work.
//
// On load, a tab asks over a BroadcastChannel whether another tab is already editing:
//   - no answer within a moment: this tab becomes the editor and the app starts;
//   - an editor answers: the app is NOT started here. A small page says Dust3D is open
//     in another tab, asks that tab to come forward (browsers may refuse to move focus
//     without a click, so the page never relies on it) and offers:
//       * "Go to that tab": asks the editor to focus itself, then tries to close this
//         tab (only works when the browser lets a page close it) — either way this tab
//         stays paused and never writes the session;
//       * "Continue in this tab": takes over: the editor tab stops the controller,
//         flushes its autosave and goes dormant; this tab then starts the app.
// A dormant tab can take the editing back the same way (it then reloads).

const CHANNEL = 'dust3d-tabs';
const WINDOW_NAME = 'dust3d-web';

type Message =
  | { type: 'ping'; from: string }
  | { type: 'pong'; from: string; to: string }
  | { type: 'claim'; from: string }
  | { type: 'released'; from: string; to: string }
  | { type: 'focus'; from: string };

let myId = '';
let active = false;
let done = false;
let gotPong = false;
let channel: BroadcastChannel | undefined;
let overlay: HTMLElement | undefined;
let startApp: (() => void) | undefined;
let releasedWaiter: (() => void) | undefined;

/** Resolves true once this tab is the editor and the app may mount. */
export function guardTab(): Promise<boolean> {
  return new Promise((resolve) => {
    startApp = () => {
      if (done) return;
      done = true;
      resolve(true);
    };
    myId = crypto.randomUUID();
    if (typeof BroadcastChannel === 'undefined') return becomeActive();
    try {
      channel = new BroadcastChannel(CHANNEL);
    } catch {
      return becomeActive();
    }
    channel.onmessage = (event: MessageEvent<Message>) => onMessage(event.data);
    if (import.meta.hot) import.meta.hot.dispose(() => channel?.close());
    channel.postMessage({ type: 'ping', from: myId } satisfies Message);
    // no editor answered: we are it (a moment's grace, so a busy editor tab can reply)
    window.setTimeout(() => {
      if (!active && !gotPong) becomeActive();
    }, 320);
  });
}

function becomeActive() {
  active = true;
  window.name = WINDOW_NAME;
  removeOverlay();
  startApp?.();
}

function onMessage(msg: Message | undefined) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'ping') {
    if (active) channel?.postMessage({ type: 'pong', from: myId, to: msg.from } satisfies Message);
  } else if (msg.type === 'pong') {
    if (msg.to !== myId || active) return;
    gotPong = true;
    // another tab is editing: stay out of its way, try to bring it forward, and show
    // the pause page in case the browser did not switch tabs
    showOverlay('elsewhere');
    channel?.postMessage({ type: 'focus', from: myId } satisfies Message);
  } else if (msg.type === 'claim') {
    if (active) void releaseTo(msg.from);
  } else if (msg.type === 'released') {
    if (msg.to === myId) {
      releasedWaiter?.();
      releasedWaiter = undefined;
    }
  } else if (msg.type === 'focus') {
    if (active) window.focus();
  }
}

/** Asks the current editor to stop and waits until it says its autosave is flushed. */
function takeOver(timeoutMs = 1500): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      releasedWaiter = undefined;
      resolve();
    }, timeoutMs);
    releasedWaiter = () => {
      window.clearTimeout(timer);
      resolve();
    };
    channel?.postMessage({ type: 'claim', from: myId } satisfies Message);
  });
}

/** This tab was the editor and another tab asked for the editing. */
async function releaseTo(otherId: string) {
  if (!active) return;
  active = false; // from here on answer no pings: the other tab is the editor
  if (window.name === WINDOW_NAME) window.name = '';
  try {
    const { stopController, flushAutosave } = await import('./controller.ts');
    stopController();
    await flushAutosave();
  } catch {
    // (best effort: the other tab can still start, it just may load a slightly older save)
  }
  channel?.postMessage({ type: 'released', from: myId, to: otherId } satisfies Message);
  showOverlay('moved');
}

// ---------------------------------------------------------------------------------
// The pause page (plain DOM: the Vue app is not mounted in a dormant tab)

function showOverlay(kind: 'elsewhere' | 'moved') {
  removeOverlay();
  const root = document.createElement('div');
  root.className = 'tab-guard';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const title = kind === 'elsewhere' ? 'Dust3D is already open in another tab' : 'Editing moved to another tab';
  const text =
    kind === 'elsewhere'
      ? 'This tab is paused so the two tabs cannot overwrite each other’s autosave.'
      : 'This tab is paused so the two tabs cannot overwrite each other’s autosave. Your work is saved.';
  root.innerHTML =
    `<div class="card"><h2></h2><p class="body"></p>` +
    `<div class="actions"><button type="button" class="primary" data-act="go"></button><button type="button" data-act="take"></button></div>` +
    `<p class="note" aria-live="polite"></p></div>`;
  root.querySelector('h2')!.textContent = title;
  root.querySelector('.body')!.textContent = text;
  const go = root.querySelector<HTMLButtonElement>('[data-act="go"]')!;
  const take = root.querySelector<HTMLButtonElement>('[data-act="take"]')!;
  const note = root.querySelector<HTMLParagraphElement>('.note')!;
  go.textContent = 'Go to that tab';
  take.textContent = kind === 'elsewhere' ? 'Continue in this tab' : 'Continue in this tab';
  go.addEventListener('click', () => {
    channel?.postMessage({ type: 'focus', from: myId } satisfies Message);
    note.textContent = 'Switched to the other tab. If nothing happened, switch to it yourself; this page stays paused.';
    // closes only a tab that script opened; a tab the user opened must be closed by hand
    window.setTimeout(() => window.close(), 60);
  });
  take.addEventListener('click', async () => {
    go.disabled = true;
    take.disabled = true;
    note.textContent = 'Taking over…';
    await takeOver();
    if (!done) {
      // this tab never started the app: start it now
      becomeActive();
      return;
    }
    // this tab ran the app before it went dormant: reload into a fresh editor
    location.reload();
  });
  overlay = root;
  document.body.appendChild(root);
}

function removeOverlay() {
  overlay?.remove();
  overlay = undefined;
}
