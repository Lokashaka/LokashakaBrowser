// Lokashaka (Chrome, Edge, Brave): account, character on/off, browser events, and the bridge to the desktop app.
// No AI and no chat here. Nothing about your browsing is sent anywhere; events stay on this computer.
const API = 'https://lokashaka.id';
const PACKAGED = ['nina', 'wulan', 'putri', 'mika', 'sena', 'reza', 'adit']; // characters bundled with this extension
const NAMES = { nina: 'Nina', wulan: 'Wulan', putri: 'Putri', mika: 'Mika', sena: 'Sena', reza: 'Reza', adit: 'Adit' };
const DESKTOP_PORTS = [47400, 47401, 47402, 47403, 47404, 47405, 47406, 47407];
const OFFLINE_DAYS = 30;
const MANY_TABS = 25;
// outfit: 'normal', 'batik' or 'natal'; empty until chosen, then the older `natal` switch still counts
// power: the popup's main switch (off = no character and no reactions). character: 'auto' follows the desktop app, or a fixed owned id
const DEFAULTS = { mode: 'auto', scale: 0.7, disabledSites: [], reactions: true, mute: false, language: 'en', outfit: '', natal: false, power: true, character: 'auto' };
const ACCOUNT_KEYS = ['token', 'email', 'installId', 'owned', 'ownedAt'];

// The sign-in token stays out of reach of content scripts; pages only ever see the "view" published below.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {});
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });

const getJson = (file) => fetch(chrome.runtime.getURL(file)).then((r) => r.json());
const charCache = {};
const loadChar = (id) => (charCache[id] ??= (async () => {
  const [char, linesEn] = await Promise.all([getJson(`characters/${id}/character.json`), getJson(`characters/${id}/reactions_en.json`)]);
  return { ...char, id, linesEn, sheet: `characters/${id}/spritesheet.webp` };
})());

async function settings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

async function account() {
  return chrome.storage.local.get(ACCOUNT_KEYS);
}

function ownedNow(acc) {
  const fresh = acc.ownedAt && Date.now() - acc.ownedAt < OFFLINE_DAYS * 86400000;
  return acc.token && fresh ? acc.owned || [] : [];
}

/** Characters that may show here: none when switched off, the chosen one, or every owned one in automatic mode. */
async function candidates() {
  const [s, acc] = await Promise.all([settings(), account()]);
  if (!s.power) return [];
  const owned = PACKAGED.filter((id) => ownedNow(acc).includes(id));
  return owned.includes(s.character) ? [s.character] : owned;
}

/** The character running in the desktop app when there is one, otherwise the first candidate. */
async function activeCharacter() {
  const [list, { desktopChar }] = await Promise.all([candidates(), chrome.storage.session.get('desktopChar')]);
  return list.includes(desktopChar) ? desktopChar : list[0] ?? null;
}

/** What pages are allowed to know: which character to show and how. Never the token or email. */
async function publish() {
  const s = await settings();
  await chrome.storage.session.set({
    view: {
      active: await activeCharacter(),
      mode: s.mode, scale: s.scale, disabledSites: s.disabledSites, mute: s.mute, language: s.language,
      outfit: s.outfit || (s.natal ? 'natal' : 'normal'),
    },
  });
}

// ---------- account ----------

function browserName() {
  if (navigator.brave) return 'brave';
  return navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
}

async function api(path, { method = 'GET', body, token } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.message || `Error ${r.status}`), { status: r.status });
  return data;
}

async function refreshAccount() {
  const acc = await account();
  if (!acc.token) return publish();
  try {
    const { data } = await api('/api/v1/me', { token: acc.token });
    await chrome.storage.local.set({ owned: data.characters, ownedAt: Date.now(), email: data.email });
  } catch (e) {
    if (e.status === 401) await chrome.storage.local.remove(['token', 'owned', 'ownedAt']); // signed out elsewhere
  }
  return publish();
}

async function signIn(email, password) {
  let { installId } = await account();
  if (!installId) {
    installId = crypto.randomUUID();
    await chrome.storage.local.set({ installId });
  }
  const res = await api('/api/v1/extension/login', {
    method: 'POST',
    body: { email, password, client: browserName(), install_id: installId },
  });
  await chrome.storage.local.set({ token: res.token, email: res.email });
  await refreshAccount();
  checkDesktop();
}

async function signOut() {
  const { token } = await account();
  if (token) await api('/api/v1/logout', { method: 'POST', token }).catch(() => {});
  await chrome.storage.local.remove(['token', 'email', 'owned', 'ownedAt']);
  await publish();
  checkDesktop();
}

// ---------- desktop app ----------

async function checkDesktop() {
  const list = await candidates();
  const running = [];
  await Promise.all(DESKTOP_PORTS.map(async (port) => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/ping`, { signal: AbortSignal.timeout(800) });
      const info = await r.json();
      const id = PACKAGED.find((c) => NAMES[c] === info.name);
      if (r.ok && id) running.push({ port, id });
    } catch {
      // not running on this port
    }
  }));
  running.sort((a, b) => a.port - b.port);
  // only the same character counts as "on the desktop"; a different one there leaves this one on the page
  const chosen = running.find((c) => list.includes(c.id));
  const before = await activeCharacter();
  await chrome.storage.session.set({ desktopChar: chosen?.id ?? null });
  if ((await activeCharacter()) !== before) await publish();
  // client=chrome tells the app this extension can take over
  const query = chosen ? '?client=chrome' : '';
  let found = { desktopAlive: false, desktopFollowsChrome: false, desktopMute: false, desktopPort: 0 };
  for (const port of chosen ? [chosen.port] : []) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/ping${query}`, { signal: AbortSignal.timeout(800) });
      const info = await r.json();
      if (r.ok) {
        found = { desktopAlive: true, desktopFollowsChrome: info.follow_chrome === true, desktopMute: info.mute === true, desktopPort: port };
        break;
      }
    } catch {
      // not running on this port
    }
  }
  await chrome.storage.session.set(found);
  return found.desktopAlive;
}

let focusTimer = null;
async function updateFocus() {
  const win = await chrome.windows.getLastFocused().catch(() => null);
  await chrome.storage.session.set({ chromeFocused: !!win?.focused });
}
chrome.windows.onFocusChanged.addListener((id) => {
  clearTimeout(focusTimer);
  if (id === chrome.windows.WINDOW_ID_NONE) {
    focusTimer = setTimeout(updateFocus, 300); // switching between browser windows passes through NONE for a moment
  } else {
    chrome.storage.session.set({ chromeFocused: true });
    checkDesktop();
  }
});

/** Is the character showing on the page right now (rather than on the desktop)? */
async function onPage(s) {
  const { desktopAlive, desktopFollowsChrome, chromeFocused } = await chrome.storage.session.get(
    ['desktopAlive', 'desktopFollowsChrome', 'chromeFocused']);
  if (s.mode === 'page') return true;
  if (s.mode === 'desktop') return false;
  return !desktopAlive || !!(desktopFollowsChrome && chromeFocused);
}

async function toDesktop(event) {
  const { desktopPort } = await chrome.storage.session.get('desktopPort');
  if (!desktopPort) return;
  try {
    await fetch(`http://127.0.0.1:${desktopPort}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lokashaka': '1' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(800),
    });
  } catch {
    await chrome.storage.session.set({ desktopAlive: false });
  }
}

// ---------- events ----------

const pending = new Map(); // events a page was not ready to receive yet (a 404 page still loading, for example)

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id;
}

async function emit(event, tabId) {
  if (!(await activeCharacter())) return;
  const s = await settings();
  if (!s.reactions && !['sleep', 'wake'].includes(event.type)) return;
  const { desktopAlive } = await chrome.storage.session.get('desktopAlive');
  const page = await onPage(s);
  if (!page && desktopAlive && event.type !== 'sleep') toDesktop(event);
  if (!page) return;
  const target = tabId ?? (await activeTabId());
  if (target === undefined) return;
  try {
    await chrome.tabs.sendMessage(target, { cmd: 'event', event });
  } catch {
    pending.set(target, { event, at: Date.now() });
  }
}

chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state) return;
  const [item] = await chrome.downloads.search({ id: delta.id });
  const file = item?.filename?.split(/[\\/]/).pop() || 'The file';
  if (delta.state.current === 'complete') emit({ type: 'download-done', file });
  else if (delta.state.current === 'interrupted' && item?.error !== 'USER_CANCELED') emit({ type: 'download-failed', file });
});

chrome.webNavigation.onErrorOccurred.addListener((d) => {
  if (d.frameId !== 0 || /ERR_ABORTED|ERR_BLOCKED/.test(d.error)) return;
  let url;
  try {
    url = new URL(d.url);
  } catch {
    return;
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) emit({ type: 'localhost-down', host: url.host }, d.tabId);
  else emit({ type: 'page-error', host: url.host, code: d.error.replace('net::', '') }, d.tabId);
});

chrome.webRequest.onCompleted.addListener((d) => {
  if (d.statusCode >= 400 && d.tabId >= 0) emit({ type: 'http-error', code: d.statusCode, host: new URL(d.url).host }, d.tabId);
}, { urls: ['<all_urls>'], types: ['main_frame'] });

chrome.tabs.onCreated.addListener(async () => {
  const count = (await chrome.tabs.query({})).length;
  const { tabsNaggedAt = 0 } = await chrome.storage.session.get('tabsNaggedAt');
  if (count >= MANY_TABS && Date.now() - tabsNaggedAt > 30 * 60000) {
    await chrome.storage.session.set({ tabsNaggedAt: Date.now() });
    emit({ type: 'many-tabs', count });
  }
});

async function lateNight() {
  const hour = new Date().getHours();
  const { lateNaggedAt = 0 } = await chrome.storage.session.get('lateNaggedAt');
  if ((hour >= 23 || hour < 4) && Date.now() - lateNaggedAt > 60 * 60000 && (await chrome.idle.queryState(300)) === 'active') {
    await chrome.storage.session.set({ lateNaggedAt: Date.now() });
    emit({ type: 'late-night' });
  }
}

chrome.idle.setDetectionInterval(300);
chrome.idle.onStateChanged.addListener((state) => emit({ type: state === 'active' ? 'wake' : 'sleep' }));

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'desktop') checkDesktop();
  else if (alarm.name === 'late-night') lateNight();
  else if (alarm.name === 'account') refreshAccount();
});

async function setup() {
  chrome.alarms.create('desktop', { periodInMinutes: 0.5 });
  chrome.alarms.create('late-night', { periodInMinutes: 30 });
  chrome.alarms.create('account', { periodInMinutes: 360 });
  await refreshAccount();
  checkDesktop();
  updateFocus();
}
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some((k) => k in DEFAULTS || ACCOUNT_KEYS.includes(k))) publish();
});

// ---------- messages from pages and the popup ----------

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // sign-in and account messages are only accepted from this extension's own popup, never from a page
  const fromPopup = sender.id === chrome.runtime.id && !sender.tab;
  if (msg.cmd === 'ready' && sender.tab) {
    const p = pending.get(sender.tab.id);
    pending.delete(sender.tab.id);
    reply({ event: p && Date.now() - p.at < 8000 ? p.event : null });
  } else if (msg.cmd === 'char') {
    activeCharacter().then((id) => loadChar(id ?? PACKAGED[0])).then(reply);
    return true;
  } else if (msg.cmd === 'signin' && fromPopup) {
    signIn(msg.email, msg.password).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message, offline: !e.status }));
    return true;
  } else if (msg.cmd === 'signout' && fromPopup) {
    signOut().then(() => reply({ ok: true }));
    return true;
  } else if (msg.cmd === 'refresh' && fromPopup) {
    Promise.all([refreshAccount(), checkDesktop()]).then(([, desktop]) => reply({ desktop }));
    return true;
  }
  return false;
});
