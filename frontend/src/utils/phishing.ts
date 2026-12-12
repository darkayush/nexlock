// Typosquatting / homograph phishing detector utility

const POPULAR_DOMAINS = [
  'google.com',
  'paypal.com',
  'github.com',
  'microsoft.com',
  'amazon.com',
  'apple.com',
  'netflix.com',
  'facebook.com',
  'twitter.com',
  'linkedin.com',
  'bankofamerica.com',
  'chase.com',
  'wellsfargo.com',
  'binance.com',
  'coinbase.com',
];

const SENSITIVE_KEYWORDS = [
  'signin',
  'login',
  'secure',
  'verify',
  'billing',
  'update',
  'support',
  'account',
  'banking',
  'credential',
];

// Helper: Levenshtein distance
function getLevenshteinDistance(a: string, b: string): number {
  const tmp = [];
  let i, j, val;
  for (i = 0; i <= a.length; i++) {
    tmp.push([i]);
  }
  for (j = 0; j <= b.length; j++) {
    tmp[0][j] = j;
  }
  for (i = 1; i <= a.length; i++) {
    for (j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        val = 0;
      } else {
        val = 1;
      }
      tmp[i][j] = Math.min(
        tmp[i - 1][j] + 1,
        tmp[i][j - 1] + 1,
        tmp[i - 1][j - 1] + val
      );
    }
  }
  return tmp[a.length][b.length];
}

interface PhishingAnalysis {
  isSuspicious: boolean;
  score: number; // 0 to 100
  reasons: string[];
}

export function analyzeUrlForPhishing(urlString: string): PhishingAnalysis {
  const reasons: string[] = [];
  let score = 0;

  if (!urlString) {
    return { isSuspicious: false, score: 0, reasons };
  }

  // Prepend protocol if missing
  let formattedUrl = urlString.trim();
  if (!/^https?:\/\//i.test(formattedUrl)) {
    formattedUrl = 'https://' + formattedUrl;
  }

  try {
    const parsed = new URL(formattedUrl);
    const hostname = parsed.hostname.toLowerCase();

    // 1. Homograph Check (Punycode detection)
    if (hostname.startsWith('xn--')) {
      score += 50;
      reasons.push('Homograph detection: Domain uses international Cyrillic character spoofing (Punycode)');
    }

    // 2. Subdomain Flooding
    const parts = hostname.split('.');
    if (parts.length > 4) {
      score += 25;
      reasons.push('Subdomain abuse: Hostname contains excessive subdomains (often hides target domain)');
    }

    // 3. Sensitive Keywords in Subdomain or Path
    const sensitiveFound = SENSITIVE_KEYWORDS.filter(kw => {
      // Is keyword present but not the actual domain itself
      const inHostname = hostname.includes(kw);
      const isActualDomain = parts.slice(-2).join('.').includes(kw);
      return inHostname && !isActualDomain;
    });

    if (sensitiveFound.length > 0) {
      score += 30;
      reasons.push(`Sensitive keyword spoofing: URL contains "${sensitiveFound.join(', ')}" in subdomains`);
    }

    // 4. Typosquatting (Levenshtein distance comparison)
    const baseDomain = parts.slice(-2).join('.'); // e.g. goggle.com
    for (const pop of POPULAR_DOMAINS) {
      if (baseDomain === pop) continue;

      const dist = getLevenshteinDistance(baseDomain, pop);
      if (dist === 1 || dist === 2) {
        score += 40;
        reasons.push(`Typosquatting warning: Domain resembles popular site "${pop}" (difference of ${dist} char)`);
        break;
      }
    }

    // 5. Plain IP Hostnames
    const isIpAddress = /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(hostname);
    if (isIpAddress) {
      score += 35;
      reasons.push('Raw IP address: Site uses numeric IP hostname instead of standard domain');
    }

    return {
      isSuspicious: score >= 40,
      score: Math.min(100, score),
      reasons,
    };
  } catch (e) {
    return {
      isSuspicious: false,
      score: 0,
      reasons: ['Invalid URL format'],
    };
  }
}
