// Go Julex production web server (PM2-friendly, zero dependencies).
// Replaces the nginx container when running under PM2:
//   * serves the built SPA from ./dist
//   * "/" on the platform host  -> landing.html (marketing landing)
//   * "/" on {slug}.go.julex.shop -> app.html (SPA); src/main.jsx then maps
//     the URL to /store/{slug} so the merchant's storefront renders
//   * proxies /api/* to the backend (default http://127.0.0.1:5000)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.env.WEB_PORT || process.env.PORT, 10) || 3000;
const API_HOST = process.env.API_HOST || '127.0.0.1';
const API_PORT = parseInt(process.env.API_PORT, 10) || 5000;
const DIST = path.resolve(__dirname, 'dist');

const MIME = {
  '.html': 'text/html; charset=UTF-8', '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8', '.mjs': 'application/javascript; charset=UTF-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=UTF-8', '.map': 'application/json'
};

// {slug}.go.julex.shop (but not go. / www.) => store host
const storeSlugFromHost = (hostHeader) => {
  const host = String(hostHeader || '').toLowerCase().split(':')[0];
  const m = /^([a-z0-9]+)\.go\.julex\.shop$/.exec(host);
  return m && !['go', 'www'].includes(m[1]) ? m[1] : null;
};

// React Router top-level prefixes (src/App.jsx). These must reach the SPA
// even when a later segment contains a dot — /store/:subdomain takes values
// like ramstshirt.gojulex.com, which would otherwise look like a missing file.
const SPA_PREFIXES = [
  '/store', '/cart', '/catalog', '/checkout', '/login', '/onboarding',
  '/orders', '/plans', '/pricing', '/product', '/wishlist',
  '/admin', '/super-admin', '/auth',
];
const isSpaRoute = (pathname) =>
  SPA_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));

const sendFile = (res, file, extraHeaders = {}) => {
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', ...extraHeaders });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
};

const proxyApi = (req, res) => {
  const upstream = http.request({
    host: API_HOST, port: API_PORT, method: req.method, path: req.url,
    headers: {
      ...req.headers,
      'x-forwarded-host': req.headers.host,
      'x-forwarded-for': [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', '),
      'x-forwarded-proto': req.headers['x-forwarded-proto'] || 'http'
    }
  }, (up) => {
    res.writeHead(up.statusCode, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, message: 'API unavailable.' }));
  });
  req.pipe(upstream);
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) {
    res.writeHead(400); return res.end('Bad request');
  }

  if (pathname === '/api' || pathname.startsWith('/api/')) return proxyApi(req, res);

  const noCache = { 'Cache-Control': 'no-cache, must-revalidate' };

  if (pathname === '/') {
    return sendFile(res, path.join(DIST, storeSlugFromHost(req.headers.host) ? 'app.html' : 'landing.html'), noCache);
  }

  const file = path.normalize(path.join(DIST, pathname));
  if (file !== DIST && !file.startsWith(DIST + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) {
      const longCache = pathname.startsWith('/assets/') ? { 'Cache-Control': 'public, max-age=2592000, immutable' } : noCache;
      return sendFile(res, file, longCache);
    }
    // A missing asset must be a real 404 (not HTML), otherwise the browser
    // reports "Unexpected token '<'". SPA routes — including dotted ones like
    // /store/<slug>.gojulex.com — fall through to the app shell instead.
    if (!isSpaRoute(pathname) && path.extname(pathname)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    sendFile(res, path.join(DIST, 'app.html'), noCache);   // SPA fallback
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Go Julex web on :${PORT} (dist=${DIST}, api=${API_HOST}:${API_PORT})`);
});
