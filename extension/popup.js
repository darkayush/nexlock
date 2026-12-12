document.addEventListener('DOMContentLoaded', () => {
  const searchInput = document.getElementById('search');
  const loginsContainer = document.getElementById('logins');
  const lockBtn = document.getElementById('lock-btn');

  // Search filtering
  searchInput.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase();
    const items = loginsContainer.querySelectorAll('.login-item');

    items.forEach((item) => {
      const name = item.querySelector('.name').textContent.toLowerCase();
      const user = item.querySelector('.user').textContent.toLowerCase();

      if (name.includes(query) || user.includes(query)) {
        item.style.display = 'flex';
      } else {
        item.style.display = 'none';
      }
    });
  });

  // Autofill button click handler
  loginsContainer.addEventListener('click', async (e) => {
    if (e.target.classList.contains('autofill-btn')) {
      const item = e.target.closest('.login-item');
      const username = item.getAttribute('data-username');
      const password = item.getAttribute('data-password');
      const savedUrl = item.getAttribute('data-url');

      // Query active browser tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;

      // Refuse to fill a site that does not match the saved login: this is
      // what stops a phishing or lookalike domain from receiving the password.
      if (!NexLockOrigin.matches(savedUrl, tab.url)) {
        alert(`NexLock will not autofill here.\n\nThis login is saved for ${savedUrl}, but this page is ${tab.url ? new URL(tab.url).hostname : 'unknown'}.`);
        return;
      }

      // Send autofill message to content script; it re-checks the origin itself
      chrome.tabs.sendMessage(tab.id, {
        action: 'autofill',
        url: savedUrl,
        username,
        password
      });
      window.close(); // Close popup
    }
  });

  // Simulating lock state
  lockBtn.addEventListener('click', () => {
    alert('Vault Locked. Sign in on the NexLock Web Application to unlock.');
  });
});
