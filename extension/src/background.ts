// Background service worker: timers only. It never sees passwords.
//   - Auto-lock: wipes the unlocked keys after the chosen idle time, and when
//     the computer locks or sleeps.
//   - Clipboard: clears a copied password after 30 seconds.

import { ALARM_AUTOLOCK, ALARM_CLEAR_CLIPBOARD } from './lib/alarms.js';

async function lockVault() {
  const { accessToken } = await chrome.storage.session.get('accessToken');
  await chrome.storage.session.clear();
  if (accessToken) await chrome.storage.session.set({ accessToken });
}

async function clearClipboard() {
  // A service worker has no clipboard; a hidden offscreen page does the write
  const url = chrome.runtime.getURL('offscreen.html');
  const existing = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (!existing.some(c => c.documentUrl === url)) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.CLIPBOARD],
      justification: 'Clear a copied password from the clipboard after 30 seconds',
    });
  }
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'clear-clipboard' });
  await chrome.offscreen.closeDocument();
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_AUTOLOCK) void lockVault();
  if (alarm.name === ALARM_CLEAR_CLIPBOARD) void clearClipboard().catch(() => {});
});

// Lock when the screen locks (the idle threshold itself is handled by the alarm)
chrome.idle.onStateChanged.addListener(state => {
  if (state === 'locked') void lockVault();
});
