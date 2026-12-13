// The NexLock popup: connect -> log in -> (locked <-> unlocked).
// Everything is rendered with textContent, never innerHTML, so a login's name
// or URL can never inject markup into the popup.
import { local, DEFAULT_AUTO_LOCK_MINUTES } from './lib/storage.js';
import { SessionEndedError } from './lib/api.js';
import { login, unlock, lock, logout, isUnlocked, loadVault, type Login, type VaultView } from './lib/vault.js';
import { siteMatches, displayHost } from './lib/origin.js';
import { askPhone } from './lib/approval.js';
import { scheduleAutoLock, cancelAutoLock, scheduleClipboardClear, CLIPBOARD_CLEAR_SECONDS } from './lib/alarms.js';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const views = ['connect', 'login', 'unlock', 'vault'] as const;
type View = (typeof views)[number];

/* ------------------------------ helpers ------------------------------ */

function show(view: View) {
  for (const v of views) $(`view-${v}`).hidden = v !== view;
  $('lock-btn').hidden = view !== 'vault';
  $('status').hidden = view !== 'vault';
  hideError();
}

function showError(message: string) {
  const el = $('error');
  el.textContent = message;
  el.hidden = false;
  setTimeout(() => (el.hidden = true), 6000);
}
function hideError() {
  $('error').hidden = true;
}

let toastTimer: number | undefined;
function toast(message: string) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), 2600);
}

async function busy<T>(text: string, task: () => Promise<T>): Promise<T> {
  $('busy-text').textContent = text;
  $('busy').hidden = false;
  try {
    return await task();
  } finally {
    $('busy').hidden = true;
  }
}

function svgIcon(paths: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths.split('|')) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}
const ICON_USER = 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2|M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z';
const ICON_KEY = 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4';

async function serverOrThrow(): Promise<string> {
  const { server } = await local.get();
  if (!server) throw new Error('No server configured.');
  return server;
}

async function autoLockMinutes() {
  return (await local.get()).autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES;
}

// Any use of the unlocked popup restarts the auto-lock countdown
async function touch() {
  await scheduleAutoLock(await autoLockMinutes());
}

function handleFailure(err: unknown) {
  if (err instanceof SessionEndedError) {
    void openLogin(err.message);
    return;
  }
  showError(err instanceof Error ? err.message : 'Something went wrong.');
}

/* ------------------------------ connect ------------------------------ */

function normalizeServer(input: string): string | null {
  try {
    const url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

$('connect-form').addEventListener('submit', e => {
  e.preventDefault();
  const server = normalizeServer($<HTMLInputElement>('server').value);
  if (!server) {
    showError('Use an https:// address (http:// is only allowed for localhost).');
    return;
  }
  // Must be called straight from the click, before any await, or Chrome refuses
  chrome.permissions.request({ origins: [`${server}/*`] }, async granted => {
    if (!granted) {
      showError('NexLock needs permission to talk to your server.');
      return;
    }
    try {
      await busy('Checking the server…', async () => {
        const res = await fetch(`${server}/health`, { credentials: 'omit' }).catch(() => null);
        if (!res?.ok) throw new Error(`No NexLock server answered at ${server}.`);
      });
      await local.set({ server });
      await openLogin();
    } catch (err) {
      handleFailure(err);
    }
  });
});

/* ------------------------------- login ------------------------------- */

async function openLogin(message?: string) {
  const { server, account } = await local.get();
  if (!server) return show('connect');
  $('login-server').textContent = new URL(server).host;
  $<HTMLInputElement>('email').value = account?.email || '';
  $('code-row').hidden = true;
  $<HTMLInputElement>('code').value = '';
  show('login');
  if (message) showError(message);
  ($<HTMLInputElement>(account?.email ? 'password' : 'email')).focus();
}

$('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $<HTMLInputElement>('email').value.trim().toLowerCase();
  const passwordInput = $<HTMLInputElement>('password');
  const code = $<HTMLInputElement>('code').value.trim();
  try {
    const server = await serverOrThrow();
    const result = await busy('Deriving keys (this takes a moment)…', () =>
      login(server, email, passwordInput.value, code || undefined)
    );
    if (!result.ok) {
      $('code-row').hidden = false;
      $<HTMLInputElement>('code').focus();
      toast('Enter the 6-digit code from your authenticator app.');
      return;
    }
    passwordInput.value = '';
    await openVault();
  } catch (err) {
    handleFailure(err);
  }
});

$('change-server').addEventListener('click', async () => {
  await local.remove(['server', 'account', 'refreshToken']);
  show('connect');
});

/* ------------------------------- unlock ------------------------------ */

async function openUnlock() {
  const { account } = await local.get();
  $('unlock-email').textContent = account?.email || '';
  show('unlock');
  $<HTMLInputElement>('unlock-password').focus();
}

$('unlock-form').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $<HTMLInputElement>('unlock-password');
  const ok = await busy('Unlocking…', () => unlock(input.value));
  input.value = '';
  if (!ok) {
    showError('Wrong master password.');
    input.focus();
    return;
  }
  await openVault();
});

async function doLogout() {
  try {
    await busy('Logging out…', async () => logout(await serverOrThrow()));
  } finally {
    await cancelAutoLock();
    await openLogin();
  }
}
$('logout-locked').addEventListener('click', doLogout);
$('logout').addEventListener('click', doLogout);

$('lock-btn').addEventListener('click', async () => {
  await lock();
  await cancelAutoLock();
  await openUnlock();
});

/* -------------------------------- vault ------------------------------ */

let vault: VaultView | null = null;
let tab: chrome.tabs.Tab | undefined;

async function openVault() {
  show('vault');
  const server = await serverOrThrow();
  $<HTMLAnchorElement>('open-web').href = server;
  $<HTMLSelectElement>('autolock').value = String(await autoLockMinutes());
  await touch();

  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    vault = await busy('Decrypting your vault…', () => loadVault(server));
  } catch (err) {
    handleFailure(err);
    return;
  }
  renderIntegrity();
  render();
  $<HTMLInputElement>('search').focus();
}

function renderIntegrity() {
  if (!vault) return;
  const { integrity, skipped } = vault;
  const status = $('status');
  const banner = $('integrity');
  status.className = 'status ' + (integrity.status === 'verified' ? 'ok' : integrity.status === 'failed' ? 'bad' : 'warn');
  status.textContent = integrity.status === 'verified' ? 'Verified' : integrity.status === 'failed' ? 'Check failed' : 'Not checked';
  status.title = integrity.detail;

  const notes = [];
  if (integrity.status !== 'verified') notes.push(integrity.detail);
  if (skipped > 0) notes.push(`${skipped} item(s) could not be decrypted and are hidden.`);
  banner.hidden = notes.length === 0;
  banner.className = 'integrity ' + (integrity.status === 'failed' ? 'bad' : 'warn');
  banner.textContent = notes.join(' ');
}

function render() {
  if (!vault) return;
  const query = $<HTMLInputElement>('search').value.trim().toLowerCase();
  const lists = $('lists');
  lists.replaceChildren();

  const pageUrl = tab?.url;
  const matches = (l: Login) => siteMatches(l.url, pageUrl);
  const searchHit = (l: Login) =>
    !query || [l.name, l.username, displayHost(l.url)].some(v => v.toLowerCase().includes(query));

  const forSite = vault.logins.filter(l => matches(l) && searchHit(l));
  const others = vault.logins.filter(l => !matches(l) && searchHit(l));

  if (pageUrl && /^https?:/.test(pageUrl)) {
    lists.append(groupTitle('On this site', displayHost(pageUrl)));
    if (forSite.length) forSite.forEach(l => lists.append(row(l, true)));
    else lists.append(emptyNote(query ? 'No match on this site.' : 'No saved login for this site.'));
  }
  lists.append(groupTitle(query ? 'Search results' : 'All logins', String(others.length)));
  if (others.length) others.forEach(l => lists.append(row(l, false)));
  else lists.append(emptyNote(vault.logins.length ? 'Nothing else matches.' : 'No logins yet. Add them in the web vault.'));
}

function groupTitle(text: string, aside: string) {
  const el = document.createElement('div');
  el.className = 'group-title';
  const a = document.createElement('span');
  a.textContent = text;
  const b = document.createElement('span');
  b.className = 'site';
  b.textContent = aside;
  el.append(a, b);
  return el;
}

function emptyNote(text: string) {
  const el = document.createElement('div');
  el.className = 'empty';
  el.textContent = text;
  return el;
}

function row(l: Login, canFill: boolean) {
  const el = document.createElement('div');
  el.className = 'row';

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = (l.name || displayHost(l.url) || '?').trim().charAt(0).toUpperCase();

  const info = document.createElement('div');
  info.className = 'info';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = (l.favorite ? '★ ' : '') + l.name;
  const sub = document.createElement('span');
  sub.className = 'sub';
  sub.textContent = [l.username, displayHost(l.url)].filter(Boolean).join(' · ');
  if (l.sealed) {
    const badge = document.createElement('span');
    badge.className = 'phone-badge';
    badge.textContent = 'Phone approval · ';
    sub.prepend(badge);
    sub.title = 'Needs approval on your phone';
  }
  info.append(name, sub);

  const actions = document.createElement('div');
  actions.className = 'actions';
  if (canFill) {
    const fillBtn = document.createElement('button');
    fillBtn.className = 'fill';
    fillBtn.textContent = 'Fill';
    fillBtn.title = `Fill on ${displayHost(tab?.url)}`;
    fillBtn.addEventListener('click', () => void fill(l));
    actions.append(fillBtn);
  }
  actions.append(
    iconButton(ICON_USER, 'Copy username', () => copy(l.username, false)),
    iconButton(ICON_KEY, 'Copy password', () => void copyPassword(l))
  );

  el.append(avatar, info, actions);
  return el;
}

function iconButton(icon: string, label: string, onClick: () => void) {
  const b = document.createElement('button');
  b.className = 'icon-btn';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.append(svgIcon(icon));
  b.addEventListener('click', onClick);
  return b;
}

async function copy(value: string, secret: boolean) {
  if (!value) {
    toast('Nothing to copy.');
    return;
  }
  await touch();
  await navigator.clipboard.writeText(value);
  if (secret) {
    await scheduleClipboardClear();
    toast(`Password copied. Clipboard clears in ${CLIPBOARD_CLEAR_SECONDS} s.`);
  } else {
    toast('Username copied.');
  }
}

// Protected logins: ask the phone, show the code to compare, wait for the answer
let pendingCancel: (() => void) | null = null;

async function passwordFor(l: Login): Promise<string | null> {
  if (!l.sealed) return l.password;
  let pending;
  try {
    pending = await busy('Asking your phone…', async () =>
      askPhone(await serverOrThrow(), { id: l.id, name: l.name, url: l.url, sealed: l.sealed! })
    );
  } catch (err) {
    handleFailure(err);
    return null;
  }
  $('approval-item').textContent = l.name;
  $('approval-code').textContent = `${pending.code.slice(0, 3)} ${pending.code.slice(3)}`;
  const tick = () => {
    const left = Math.max(0, Math.round((pending.expiresAt - Date.now()) / 1000));
    $('approval-text').textContent = `Open NexLock on your phone and approve. ${left}s left.`;
  };
  tick();
  const timer = window.setInterval(tick, 1000);
  $('approval').hidden = false;
  pendingCancel = pending.cancel;
  try {
    return await pending.result;
  } catch (err) {
    if (!(err instanceof Error && err.message === 'Cancelled.')) handleFailure(err);
    return null;
  } finally {
    clearInterval(timer);
    pendingCancel = null;
    $('approval').hidden = true;
    await touch();
  }
}

$('approval-cancel').addEventListener('click', () => pendingCancel?.());

async function copyPassword(l: Login) {
  const password = await passwordFor(l);
  if (password !== null) await copy(password, true);
}

async function fill(l: Login) {
  await touch();
  if (!tab?.id || !siteMatches(l.url, tab.url)) {
    showError('This login is not for the current page.');
    return;
  }
  const password = await passwordFor(l);
  if (password === null) return;
  try {
    // Injected only now, only into this tab's top frame (activeTab)
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    const result = await chrome.tabs.sendMessage(
      tab.id,
      { action: 'nexlock-fill', url: l.url, username: l.username, password },
      { frameId: 0 }
    );
    if (result?.filled && !result.reason) window.close();
    else if (result?.filled) toast(result.reason);
    else showError(result?.reason || 'Could not fill this page.');
  } catch {
    showError("NexLock can't fill this page (browser pages and the Web Store are off-limits).");
  }
}

$('search').addEventListener('input', () => {
  void touch();
  render();
});

// Enter fills the first login for this site
$('search').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !vault) return;
  const first = vault.logins.find(l => siteMatches(l.url, tab?.url));
  if (first) void fill(first);
});

$('autolock').addEventListener('change', async () => {
  const minutes = Number($<HTMLSelectElement>('autolock').value);
  await local.set({ autoLockMinutes: minutes });
  await scheduleAutoLock(minutes);
  toast(`Locks after ${minutes >= 60 ? minutes / 60 + ' h' : minutes + ' min'} without use.`);
});

/* -------------------------------- start ------------------------------ */

(async () => {
  const { server, account, refreshToken } = await local.get();
  if (!server) return show('connect');
  if (!account || !refreshToken) return openLogin();
  if (!(await isUnlocked())) return openUnlock();
  return openVault();
})().catch(handleFailure);
