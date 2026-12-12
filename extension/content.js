// NexLock content script: fills one login form, only on the site the login was saved for.
// NexLockOrigin comes from origin.js, loaded before this file (see manifest.json).

function isVisible(field) {
  if (field.disabled || field.readOnly) return false;
  const style = window.getComputedStyle(field);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = field.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function markFilled(field) {
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  // Provide visual indicator
  field.style.border = '2px solid #10b981';
}

// Listen for autofill messages from the popup script
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.action !== 'autofill') return;

  // Accept messages only from this extension
  if (sender.id !== chrome.runtime.id) return;

  // Only the top-level page, never an embedded (possibly third-party) frame
  if (window.top !== window) return;

  // Re-check the origin here: the page may have navigated since the popup checked
  if (!NexLockOrigin.matches(message.url, window.location.href)) {
    console.warn('NexLock: autofill blocked, page does not match the saved login');
    return;
  }

  const { username, password } = message;

  // Fill a single visible password field, not every password input on the page
  const passwordField = Array.from(document.querySelectorAll('input[type="password"]')).find(isVisible);
  if (!passwordField) return;

  passwordField.value = password;
  markFilled(passwordField);

  // Fill the username field in the same form (or the nearest one before the password field)
  const scope = passwordField.form || document;
  const candidates = Array.from(
    scope.querySelectorAll('input[type="email"], input[type="text"], input:not([type])')
  ).filter(field => {
    if (!isVisible(field)) return false;
    const label = `${field.name} ${field.id} ${field.autocomplete}`.toLowerCase();
    if (label.includes('search')) return false;
    // Only fields that come before the password field in the document
    return field.compareDocumentPosition(passwordField) & Node.DOCUMENT_POSITION_FOLLOWING;
  });

  const usernameField = candidates[candidates.length - 1];
  if (usernameField) {
    usernameField.value = username;
    markFilled(usernameField);
  }
});
