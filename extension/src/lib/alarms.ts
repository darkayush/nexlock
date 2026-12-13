// Timers that keep running after the popup closes (handled in background.ts).
export const ALARM_AUTOLOCK = 'nexlock-autolock';
export const ALARM_CLEAR_CLIPBOARD = 'nexlock-clear-clipboard';
export const CLIPBOARD_CLEAR_SECONDS = 30;

/** (Re)starts the auto-lock countdown; called whenever the popup is used. */
export function scheduleAutoLock(minutes: number) {
  return chrome.alarms.create(ALARM_AUTOLOCK, { delayInMinutes: minutes });
}

export function cancelAutoLock() {
  return chrome.alarms.clear(ALARM_AUTOLOCK);
}

export function scheduleClipboardClear() {
  return chrome.alarms.create(ALARM_CLEAR_CLIPBOARD, { delayInMinutes: CLIPBOARD_CLEAR_SECONDS / 60 });
}
