import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ProductProvider } from './context/ProductContext';
import { CartProvider } from './context/CartContext';
import App from './App';
import { api } from './services/api';
import './styles/index.css';

// Store-subdomain host routing: visiting https://{slug}.go.julex.shop/
// renders that merchant's storefront. nginx already proxies the request to
// /store/{slug} server-side; this maps the client route before React boots.
(() => {
  try {
    const m = /^([a-z0-9]+)\.go\.julex\.shop$/.exec(window.location.hostname);
    if (m && m[1] !== 'go') {
      // Platform-only routes (admin console, super-admin portal, signup) make
      // no sense on a merchant's storefront host — and auth tokens live on the
      // platform origin's localStorage. Send them to the platform host instead
      // of rendering the marketing landing under the store's URL.
      if (/^\/(admin|super-admin|signup|onboarding|plans|pricing|login)(\/|$)/.test(window.location.pathname)) {
        window.location.replace(`https://go.julex.shop${window.location.pathname}${window.location.search}`);
        return;
      }
      if (window.location.pathname === '/') {
        window.history.replaceState({}, '', `/store/${m[1]}`);
      }
    }
  } catch (e) {}
})();

// Verified custom-domain host routing: https://shop.brand.com/ renders that merchant's storefront
// ONLY when the API says the hostname is a VERIFIED custom domain (exact match, plan active).
// Unknown / unverified hosts get a 404 here and the app boots normally.
const PLATFORM_HOST_RE = /(^|\.)(go\.julex\.shop|julex\.shop|gojulex\.shop|gojulex\.com)$/;
const resolveCustomDomainHost = async () => {
  try {
    const host = window.location.hostname.toLowerCase();
    if (window.location.pathname !== '/') return;
    if (host === 'localhost' || !host.includes('.') || /^[\d.]+$/.test(host) || PLATFORM_HOST_RE.test(host)) return;
    const res = await Promise.race([api.domains.resolveHost(host), new Promise((r) => setTimeout(() => r(null), 3000))]);
    if (res?.success && res.data?.slug) window.history.replaceState({}, '', `/store/${res.data.slug}`);
  } catch (e) {}
};

const renderApp = () => ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <ProductProvider>
            <CartProvider>
              <App />
            </CartProvider>
          </ProductProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);

resolveCustomDomainHost().finally(renderApp);
