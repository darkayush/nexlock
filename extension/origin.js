// Shared origin check for the popup and the content script.
// A saved login may fill a page only when the page is served over HTTPS (or is
// localhost) and its hostname equals the saved hostname or is a subdomain of it.
// Lookalike domains (paypa1.com, github.com.evil.io) never match.
var NexLockOrigin = (function () {
  function parse(url) {
    try {
      return new URL(url);
    } catch (e) {
      return null;
    }
  }

  function isLocalhost(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  }

  function matches(savedUrl, pageUrl) {
    var saved = parse(savedUrl);
    var page = parse(pageUrl);
    if (!saved || !page) return false;

    var secure = page.protocol === 'https:' || (page.protocol === 'http:' && isLocalhost(page.hostname));
    if (!secure) return false;

    var savedHost = saved.hostname.toLowerCase().replace(/^www\./, '');
    var pageHost = page.hostname.toLowerCase();

    return pageHost === savedHost || pageHost === 'www.' + savedHost || pageHost.endsWith('.' + savedHost);
  }

  return { matches: matches };
})();
