// Injected into the current tab only when you press Fill (activeTab), never
// into every page. Fills one login form, and only if this page really belongs
// to the site the login was saved for.
import { siteMatches } from './lib/origin.js';

interface FillMessage {
  action: 'nexlock-fill';
  url: string;
  username: string;
  password: string;
}

type FillResult = { filled: boolean; reason?: string };

declare global {
  interface Window {
    __nexlockFillReady?: boolean;
  }
}

function isVisible(field: HTMLInputElement): boolean {
  if (field.disabled || field.readOnly) return false;
  const style = getComputedStyle(field);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = field.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

// Set the value the way typing would, so frameworks (React, Vue...) notice it
function setValue(field: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  field.focus();
  if (setter) setter.call(field, value);
  else field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));

  // Brief green outline so you can see what was filled
  const previous = field.style.outline;
  field.style.outline = '2px solid #00E65B';
  setTimeout(() => (field.style.outline = previous), 1500);
}

const USERNAME_SELECTOR =
  'input[type="email"], input[type="text"], input[type="tel"], input:not([type]), input[autocomplete="username"]';

function looksLikeUsername(field: HTMLInputElement): boolean {
  const hint = `${field.name} ${field.id} ${field.autocomplete} ${field.placeholder} ${field.getAttribute('aria-label') || ''}`.toLowerCase();
  if (/search|query|coupon|promo|otp|code/.test(hint)) return false;
  return true;
}

function fill({ username, password }: FillMessage): FillResult {
  const passwordField = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="password"]')).find(isVisible);

  if (passwordField) {
    setValue(passwordField, password);
    // The username field in the same form, nearest before the password field
    const scope: ParentNode = passwordField.form || document;
    const before = Array.from(scope.querySelectorAll<HTMLInputElement>(USERNAME_SELECTOR)).filter(
      f => isVisible(f) && looksLikeUsername(f) && !!(f.compareDocumentPosition(passwordField) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    const usernameField = before[before.length - 1];
    if (usernameField && username) setValue(usernameField, username);
    return { filled: true };
  }

  // Two-step sign-in pages (username first, password on the next screen)
  const usernameField = Array.from(document.querySelectorAll<HTMLInputElement>(USERNAME_SELECTOR)).find(
    f => isVisible(f) && looksLikeUsername(f)
  );
  if (usernameField && username) {
    setValue(usernameField, username);
    return { filled: true, reason: 'Filled the username. Press Fill again on the password step.' };
  }
  return { filled: false, reason: 'No login form found on this page.' };
}

if (!window.__nexlockFillReady) {
  window.__nexlockFillReady = true;

  chrome.runtime.onMessage.addListener((message: FillMessage, sender, sendResponse: (r: FillResult) => void) => {
    if (message?.action !== 'nexlock-fill') return;
    // Only from this extension, and only in the top page (never an embedded frame)
    if (sender.id !== chrome.runtime.id || window.top !== window) return;

    // Re-check here: the page may have navigated since the popup checked
    if (!siteMatches(message.url, location.href)) {
      sendResponse({ filled: false, reason: 'Blocked: this page is not the site the login was saved for.' });
      return;
    }
    sendResponse(fill(message));
  });
}
