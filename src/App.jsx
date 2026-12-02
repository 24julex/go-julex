import { ErrorBoundary } from './components/common/ErrorBoundary';
import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Navbar } from './components/common/Navbar';
import { Footer } from './components/common/Footer';
import { Toast } from './components/common/Toast';
import { PlatformLandingPage } from './pages/PlatformLandingPage';

// Merchant Admin Context & Pages
import { MerchantAdminProvider } from './context/MerchantAdminContext';

// Super Admin Master Portal
import { SuperAdminProvider } from './context/SuperAdminContext';
import { useAuth } from './context/AuthContext';

// Route-level code splitting: each portal/page loads on demand instead of one 3 MB bundle
const HomePage = lazy(() => import('./pages/customer/HomePage').then((m) => ({ default: m.HomePage })));
const CatalogPage = lazy(() => import('./pages/customer/CatalogPage').then((m) => ({ default: m.CatalogPage })));
const ProductDetailPage = lazy(() => import('./pages/customer/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })));
const CartPage = lazy(() => import('./pages/customer/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/customer/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const WishlistPage = lazy(() => import('./pages/customer/WishlistPage').then((m) => ({ default: m.WishlistPage })));
const MerchantPlansPage = lazy(() => import('./pages/customer/MerchantPlansPage').then((m) => ({ default: m.MerchantPlansPage })));
const DynamicStorefrontPage = lazy(() => import('./pages/customer/DynamicStorefrontPage').then((m) => ({ default: m.DynamicStorefrontPage })));
const StoreOnboardingPage = lazy(() => import('./pages/customer/StoreOnboardingPage').then((m) => ({ default: m.StoreOnboardingPage })));
const AdminBilling = lazy(() => import('./pages/admin/AdminBilling').then((m) => ({ default: m.AdminBilling })));
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
const AdminLayout = lazy(() => import('./components/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminProducts = lazy(() => import('./pages/admin/AdminProducts').then((m) => ({ default: m.AdminProducts })));
const AdminAddProduct = lazy(() => import('./pages/admin/AdminAddProduct').then((m) => ({ default: m.AdminAddProduct })));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders').then((m) => ({ default: m.AdminOrders })));
const AdminCustomers = lazy(() => import('./pages/admin/AdminCustomers').then((m) => ({ default: m.AdminCustomers })));
const AdminDiscounts = lazy(() => import('./pages/admin/AdminDiscounts').then((m) => ({ default: m.AdminDiscounts })));
const AdminAnalytics = lazy(() => import('./pages/admin/AdminAnalytics').then((m) => ({ default: m.AdminAnalytics })));
const AdminChannels = lazy(() => import('./pages/admin/AdminChannels').then((m) => ({ default: m.AdminChannels })));
const AdminThemes = lazy(() => import('./pages/admin/channels/AdminThemes').then((m) => ({ default: m.AdminThemes })));
const AdminThemeBuilder = lazy(() => import('./pages/admin/channels/AdminThemeBuilder').then((m) => ({ default: m.AdminThemeBuilder })));
const AdminDomains = lazy(() => import('./pages/admin/channels/AdminDomains').then((m) => ({ default: m.AdminDomains })));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings').then((m) => ({ default: m.AdminSettings })));
const AdminInvoiceSettings = lazy(() => import('./pages/admin/AdminInvoiceSettings').then((m) => ({ default: m.AdminInvoiceSettings })));
const SuperAdminLayout = lazy(() => import('./components/super-admin/SuperAdminLayout').then((m) => ({ default: m.SuperAdminLayout })));
const OverviewPage = lazy(() => import('./pages/super-admin/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const TenantsPage = lazy(() => import('./pages/super-admin/TenantsPage').then((m) => ({ default: m.TenantsPage })));
const PlansPage = lazy(() => import('./pages/super-admin/PlansPage').then((m) => ({ default: m.PlansPage })));
const RevenuePage = lazy(() => import('./pages/super-admin/RevenuePage').then((m) => ({ default: m.RevenuePage })));
const ThemesPage = lazy(() => import('./pages/super-admin/ThemesPage').then((m) => ({ default: m.ThemesPage })));
const InvoiceTemplatesPage = lazy(() => import('./pages/super-admin/InvoiceTemplatesPage').then((m) => ({ default: m.InvoiceTemplatesPage })));
const AnalyticsPage = lazy(() => import('./pages/super-admin/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const GMVPage = lazy(() => import('./pages/super-admin/GMVPage').then((m) => ({ default: m.GMVPage })));
const AuditLogsPage = lazy(() => import('./pages/super-admin/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));
const MerchantsPage = lazy(() => import('./pages/super-admin/MerchantsPage').then((m) => ({ default: m.MerchantsPage })));
const NotificationsPage = lazy(() => import('./pages/super-admin/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => import('./pages/super-admin/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const RouteFallback = () => (
  <div className="min-h-[40vh] flex items-center justify-center text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>Loading…</div>
);

// Protected Admin Route (Merchant Console) — customers (role USER) never
// enter the console; they go back to the storefront.
const ProtectedAdminRoute = ({ children }) => {
  const { currentUser } = useAuth();
  if (!currentUser) {
    return <Navigate to="/admin/login" replace />;
  }
  if (currentUser.role === 'USER') {
    return <Navigate to="/" replace />;
  }
  return children;
};

// /admin/login for someone who is already signed in (e.g. they clicked the
// landing CTA again): skip the login page and go straight to their console.
const AdminLoginRoute = () => {
  const { currentUser } = useAuth();
  if (currentUser) {
    return <Navigate to={currentUser.role === 'SUPER_ADMIN' ? '/super-admin' : '/admin'} replace />;
  }
  return <AdminLoginPage />;
};

// The product catalog exists ONLY inside a store (its subdomain or the
// /store/:subdomain route). The merchants-only platform home has none.
const CatalogRouteGate = () => {
  try {
    const host = window.location.hostname.toLowerCase();
    const isStoreHost = host.endsWith('.go.julex.shop') && host !== 'go.julex.shop';
    if (isStoreHost) return <CatalogPage />;
  } catch (e) {}
  return <Navigate to="/" replace />;
};

// Protected Super Admin Route (Restricted strictly to Master Super Admin)
const ProtectedSuperAdminRoute = ({ children }) => {
  const { currentUser, isSuperAdmin } = useAuth();
  if (!currentUser || !isSuperAdmin) {
    return <Navigate to="/admin/login" replace />;
  }
  return children;
};

export const App = () => {
  const location = useLocation();
  const isSuperAdminPath = location.pathname.startsWith('/super-admin');
  const isAdminPath = location.pathname.startsWith('/admin') && !isSuperAdminPath;
  const isStorefrontRoute = location.pathname.startsWith('/store');
  const isCheckoutRoute = location.pathname.includes('/checkout');
  const isDedicatedConsole = isSuperAdminPath || isAdminPath || isStorefrontRoute || isCheckoutRoute;
  // The login/landing page (also at "/") renders its own header — hide the shared Navbar there
  const isAdminLoginPage = location.pathname === '/' || location.pathname === '/admin/login';

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF5] text-[#0F172A] font-sans selection:bg-[#A87A00]/20 selection:text-[#6B4D00]">
      {/* Customer Storefront Navbar */}
      {!isDedicatedConsole && !isAdminLoginPage && <Navbar />}
      <Toast />

      <main className="flex-1">
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Dynamic Merchant Storefront (Internal Dynamic Route) */}
          <Route path="/store/:subdomain" element={<ErrorBoundary><DynamicStorefrontPage /></ErrorBoundary>} />
          <Route path="/store/:subdomain/catalog" element={<CatalogPage />} />
          <Route path="/store/:subdomain/product/:id" element={<ProductDetailPage />} />
          <Route path="/store/:subdomain/cart" element={<ErrorBoundary><CartPage /></ErrorBoundary>} />
          <Route path="/store/:subdomain/checkout" element={<ErrorBoundary><CheckoutPage /></ErrorBoundary>} />

          {/* Customer / D2C Platform Routes */}
          <Route path="/" element={<PlatformLandingPage />} />
          {/* go.julex.shop is a merchants-only platform — there is NO platform
              product catalog. /catalog renders ONLY on a store subdomain
              (that store's own catalog); anywhere else it goes home. */}
          <Route path="/catalog" element={<CatalogRouteGate />} />
          <Route path="/product/:id" element={<ProductDetailPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<ErrorBoundary><CheckoutPage /></ErrorBoundary>} />
          <Route path="/wishlist" element={<WishlistPage />} />
          {/* Platform users are merchants only — end-customers sign in on their own store subdomain */}
          <Route path="/orders" element={<Navigate to="/" replace />} />
          <Route path="/pricing" element={<MerchantPlansPage />} />
          <Route path="/plans" element={<MerchantPlansPage />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/onboarding" element={<StoreOnboardingPage />} />

          {/* Admin / Merchant Console Authentication (same home page, Sign In tab open) */}
          <Route path="/admin/login" element={<AdminLoginRoute />} />

          {/* Protected Merchant Console Portal (All 8 Core Modules) */}
          <Route
            path="/admin"
            element={
              <ProtectedAdminRoute>
                <ErrorBoundary>
                  <MerchantAdminProvider>
                    <AdminLayout />
                  </MerchantAdminProvider>
                </ErrorBoundary>
              </ProtectedAdminRoute>
            }
          >
            <Route index element={<AdminDashboard />} />
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="products/new" element={<AdminAddProduct />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="discounts" element={<AdminDiscounts />} />
            <Route path="coupons" element={<AdminDiscounts />} />
            <Route path="analytics" element={<AdminAnalytics />} />
            <Route path="channels" element={<AdminChannels />} />
            <Route path="themes" element={<AdminThemes />} />
            <Route path="themes/builder" element={<AdminThemeBuilder />} />
            <Route path="channels/online-store/themes" element={<AdminThemes />} />
            <Route path="channels/themes" element={<AdminThemes />} />
            <Route path="channels/online-store/themes/builder" element={<AdminThemeBuilder />} />
            <Route path="channels/themes/builder" element={<AdminThemeBuilder />} />
            <Route path="channels/online-store/domains" element={<AdminDomains />} />
            <Route path="channels/domains" element={<AdminDomains />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="settings/invoices" element={<AdminInvoiceSettings />} />
            <Route path="invoices" element={<AdminInvoiceSettings />} />
            <Route path="billing" element={<AdminBilling />} />
          </Route>

          {/* Super Admin Master Portal (11 Modules) — STRICTLY RESTRICTED */}
          <Route
            path="/super-admin"
            element={
              <ProtectedSuperAdminRoute>
                <ErrorBoundary>
                  <SuperAdminProvider>
                    <SuperAdminLayout />
                  </SuperAdminProvider>
                </ErrorBoundary>
              </ProtectedSuperAdminRoute>
            }
          >
            <Route index element={<OverviewPage />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="tenants" element={<TenantsPage />} />
            <Route path="plans" element={<PlansPage />} />
            <Route path="revenue" element={<RevenuePage />} />
            <Route path="themes" element={<ThemesPage />} />
            <Route path="invoices" element={<InvoiceTemplatesPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="gmv" element={<GMVPage />} />
            <Route path="audit-logs" element={<AuditLogsPage />} />
            <Route path="merchants" element={<MerchantsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          {/* 404 Fallback */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </main>

      {/* Customer Storefront Footer — the landing page ships its own footer,
          so the shared one must not be appended below it (looked like extra
          sections on mobile) */}
      {!isDedicatedConsole && !isAdminLoginPage && <Footer />}
    </div>
  );
};

export default App;
