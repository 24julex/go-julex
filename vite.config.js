import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const projectDir = path.resolve();

// The Gojulex landing page is the site root: nginx serves /landing.html at "/"
// (location = / in nginx.conf). Mirror that in the dev and preview servers:
// "/" serves the landing; every other extensionless, HTML-seeking route falls
// through to the SPA shell (app.html) so React Router keeps working. In prod
// nginx does the same with try_files (fallback /app.html).
// React Router top-level prefixes (see src/App.jsx). These must reach the SPA
// shell even when a later segment contains dots — e.g. /store/:subdomain takes
// values like ramstshirt.gojulex.com, which would otherwise look like a file.
const SPA_PREFIXES = [
  '/store', '/cart', '/catalog', '/checkout', '/login', '/onboarding',
  '/orders', '/plans', '/pricing', '/product', '/wishlist',
  '/admin', '/super-admin', '/auth',
];

function landingAtRoot() {
  const rewrite = (req) => {
    const pathname = (req.url || '/').split('?')[0];
    const lastSegment = pathname.substring(pathname.lastIndexOf('/') + 1);
    const isSpaRoute =
      SPA_PREFIXES.some((pfx) => pathname === pfx || pathname.startsWith(pfx + '/')) ||
      pathname === '/app.html';
    const isAsset =
      !isSpaRoute &&
      (lastSegment.includes('.') ||
        pathname.startsWith('/@') ||
        pathname.startsWith('/node_modules') ||
        pathname.startsWith('/src'));
    const wantsHtml = (req.headers.accept || '').includes('text/html');
    if (pathname === '/') {
      req.url = '/landing.html';
    } else if (isSpaRoute || (!isAsset && wantsHtml)) {
      req.url = '/app.html';
    }
  };
  const middleware = (req, res, next) => { rewrite(req); next(); };
  return {
    name: 'landing-at-root',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  root: projectDir,
  plugins: [react(), landingAtRoot()],
  // Minified (esbuild) builds are verified working with route-level code
  // splitting in App.jsx (landing, storefront, admin, theme builder and
  // super-admin all load without the old "before initialization" TDZ error).
  build: {
    minify: 'esbuild',
    chunkSizeWarningLimit: 900,
    // The SPA entry is app.html (root index.html is the static landing).
    // Input key "index" so the bundle still emits dist/index.html for the
    // nginx SPA fallback.
    rollupOptions: {
      input: {
        index: path.resolve(projectDir, 'app.html'),
      },
    },
  },

  resolve: {
    preserveSymlinks: true,
    alias: {
      '@': path.resolve(projectDir, 'src'),
    },
  },
  server: {
    port: 3000,
    open: false,
    host: true,
    fs: {
      strict: false,
      allow: [projectDir]
    }
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'lucide-react',
      'recharts',
      'clsx',
      'tailwind-merge',
      'canvas-confetti'
    ]
  }
});
