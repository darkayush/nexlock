// Copy a secret and wipe it from the clipboard after a delay, so passwords do
// not sit in the clipboard (or clipboard history sync) indefinitely.
const CLEAR_AFTER_MS = 30_000;
let clearTimer: ReturnType<typeof setTimeout> | null = null;

export async function copySecret(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);

  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(async () => {
    clearTimer = null;
    try {
      // Only clear if the clipboard still holds our secret (reading may be denied)
      const current = await navigator.clipboard.readText().catch(() => value);
      if (current === value) await navigator.clipboard.writeText('');
    } catch {
      // Clipboard writes fail when the page is not focused; nothing else to do
    }
  }, CLEAR_AFTER_MS);
}
