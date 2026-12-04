const app = require('../testeclinica/backend/app');

module.exports = (req, res) => {
  if (req && req.url) {
    const urlObj = new URL(req.url, 'http://localhost');
    if (urlObj.searchParams.has('__api_path')) {
      const apiPath = urlObj.searchParams.get('__api_path') || '';
      urlObj.searchParams.delete('__api_path');
      const qs = urlObj.searchParams.toString();
      const cleanPath = apiPath.replace(/^\/+/, '');
      req.url = `/api${cleanPath ? `/${cleanPath}` : ''}${qs ? `?${qs}` : ''}`;
    } else if (!urlObj.pathname.startsWith('/api')) {
      req.url = `/api${urlObj.pathname.startsWith('/') ? '' : '/'}${urlObj.pathname}${urlObj.search}`;
    }
    req.originalUrl = req.url;
  }
  return app(req, res);
};
