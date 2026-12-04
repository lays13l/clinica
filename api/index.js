const app = require('../testeclinica/backend/app');

function extractOriginalApiPath(req, urlObj) {
  if (urlObj.searchParams.has('__api_path')) {
    const raw = urlObj.searchParams.get('__api_path') || '';
    urlObj.searchParams.delete('__api_path');
    return raw;
  }

  const pathname = urlObj.pathname || '/';
  if (!/^\/(?:api\/)?index(?:\.js)?\/?$/i.test(pathname)) {
    return pathname;
  }

  const headers = (req && req.headers) || {};
  const candidateHeaders = [
    headers['x-vercel-original-url'],
    headers['x-forwarded-uri'],
    headers['x-rewrite-url'],
    headers['x-invoke-path']
  ];
  for (const candidate of candidateHeaders) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const parsed = new URL(candidate, 'http://localhost');
      if (!/^\/(?:api\/)?index(?:\.js)?\/?$/i.test(parsed.pathname)) {
        return parsed.pathname;
      }
    }
  }

  const routeMatches = headers['x-now-route-matches'];
  if (typeof routeMatches === 'string' && routeMatches.trim()) {
    const matchParams = new URLSearchParams(routeMatches);
    const matched = matchParams.get('path') || matchParams.get('1') || '';
    if (matched) return matched;
  }

  return 'health';
}

module.exports = (req, res) => {
  if (req && req.url) {
    const urlObj = new URL(req.url, 'http://localhost');
    const extracted = extractOriginalApiPath(req, urlObj);
    const clean = String(extracted || '')
      .trim()
      .replace(/^\/+/, '')
      .replace(/^api(?:\/+|$)/i, '');
    const qs = urlObj.searchParams.toString();
    req.url = `/api${clean ? `/${clean}` : ''}${qs ? `?${qs}` : ''}`;
    req.originalUrl = req.url;
  }
  return app(req, res);
};
