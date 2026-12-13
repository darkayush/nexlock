// Decides whether a saved login may be filled on a page. Used twice: by the
// popup before it sends anything, and again inside the page itself, because
// the tab may have navigated in between.
//
// A login may fill a page only when:
// - the page is served over HTTPS (or is localhost, for development), and
// - the page's hostname is the saved hostname or a subdomain of it.
// Lookalike domains (paypa1.com, github.com.evil.io) never match.

const LOCALHOST = new Set(['localhost', '127.0.0.1', '[::1]']);

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** A saved address, accepting entries typed without a scheme ("github.com"). */
export function parseSavedUrl(saved: string | undefined): URL | null {
  const value = (saved || '').trim();
  if (!value) return null;
  return parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
}

export function siteMatches(savedUrl: string | undefined, pageUrl: string | undefined): boolean {
  const saved = parseSavedUrl(savedUrl);
  const page = parse(pageUrl || '');
  if (!saved || !page) return false;

  const secure = page.protocol === 'https:' || (page.protocol === 'http:' && LOCALHOST.has(page.hostname));
  if (!secure) return false;

  const savedHost = saved.hostname.toLowerCase().replace(/^www\./, '');
  const pageHost = page.hostname.toLowerCase();
  if (!savedHost) return false;

  return pageHost === savedHost || pageHost.endsWith('.' + savedHost);
}

/** Short hostname for display ("github.com"), or the raw text if it is not a URL. */
export function displayHost(url: string | undefined): string {
  const parsed = parseSavedUrl(url);
  return parsed ? parsed.hostname.replace(/^www\./, '') : (url || '').trim();
}
