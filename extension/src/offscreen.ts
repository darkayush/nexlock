// Hidden page used only to empty the clipboard (service workers have no clipboard).
chrome.runtime.onMessage.addListener(message => {
  if (message?.target !== 'offscreen' || message.type !== 'clear-clipboard') return;
  const onCopy = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/plain', '');
    e.preventDefault();
  };
  document.addEventListener('copy', onCopy);
  document.execCommand('copy');
  document.removeEventListener('copy', onCopy);
});
