// In Docker the frontend is served by nginx which proxies /api to the backend;
// locally (npm run dev) it falls back to the direct backend URL.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

// Helper to make API requests
async function request(endpoint, options = {}) {
  const token = localStorage.getItem('gojulex_jwt_token') || localStorage.getItem('chronos_jwt_token');

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers
  };

  const config = {
    ...options,
    headers
  };

  try {
    const res = await fetch(`${API_BASE_URL}${endpoint}`, config);
    let data = {};
    try { data = await res.json(); } catch { /* non-JSON body (proxy error page etc.) */ }
    // Status rides along so callers can react to 401/403/429 specifically.
    return { ...data, status: res.status };
  } catch (error) {
    console.error(`API error on ${endpoint}:`, error);
    return { success: false, message: error.message || 'Network connection error.' };
  }
}

export const api = {
  // Auth endpoints
  auth: {
    login: (email, password) =>
      request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      }),
    signupStore: (payload) =>
      request('/auth/signup-store', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),
    sendOtp: (email) => request('/auth/otp/send', { method: 'POST', body: JSON.stringify({ email }) }),
    verifyOtp: (email, code) => request('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
    forgotPassword: (email) => request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
    resetPassword: (email, code, newPassword) =>
      request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ email, code, newPassword }) }),
    setup2fa: () => request('/auth/2fa/setup', { method: 'POST', body: JSON.stringify({}) }),
    enable2fa: (code) => request('/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) }),
    disable2fa: (code) => request('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ code }) }),
    login2fa: (twoFactorToken, code) => request('/auth/2fa/login', { method: 'POST', body: JSON.stringify({ twoFactorToken, code }) }),
    register: (userData) =>
      request('/auth/register', {
        method: 'POST',
        body: JSON.stringify(userData)
      }),
    firebaseGoogle: (idToken) =>
      request('/auth/oauth/firebase-google', {
        method: 'POST',
        body: JSON.stringify({ idToken })
      }),
    oauthLogin: (provider) => 
      request(`/auth/oauth/${provider}`, {
        method: 'POST',
        body: JSON.stringify({})
      }),
    me: () => request('/auth/me'),
    requestDeleteCode: () => request('/auth/delete-account/request', { method: 'POST', body: JSON.stringify({}) }),
    confirmDeleteAccount: (code) => request('/auth/delete-account/confirm', { method: 'POST', body: JSON.stringify({ code }) }),
    impersonate: (tenantId) =>
      request('/auth/impersonate', {
        method: 'POST',
        body: JSON.stringify({ tenantId })
      }),
    stopImpersonate: () =>
      request('/auth/stop-impersonate', {
        method: 'POST'
      }),
    updateProfile: (profileData) =>
      request('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(profileData)
      }),
    changePassword: (currentPassword, newPassword) =>
      request('/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword })
      }),
    getUsers: () => request('/auth/users')
  },

  // Super Admin Master Invoices
  superAdmin: {
    getInvoices: () => request('/super-admin/invoices'),
    createInvoiceTemplate: (templateData) =>
      request('/super-admin/invoices', {
        method: 'POST',
        body: JSON.stringify(templateData)
      }),
    updateInvoiceTemplate: (id, templateData) =>
      request(`/super-admin/invoices/${id}`, {
        method: 'PUT',
        body: JSON.stringify(templateData)
      }),
    deleteInvoiceTemplate: (id) =>
      request(`/super-admin/invoices/${id}`, {
        method: 'DELETE'
      })
  },

  // Merchant Invoices
  merchant: {
    getInvoiceConfig: (tenantId) => request(`/merchant/invoice-config${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`),
    updateInvoiceConfig: (configData) =>
      request('/merchant/invoice-config', {
        method: 'PUT',
        body: JSON.stringify(configData)
      }),
    renderInvoice: (orderId) => request(`/merchant/invoices/render/${orderId}`)
  },

  // Theme Catalog (public read; super-admin writes) — shared by both dashboards
  plans: {
    list: () => request('/plans'),
    select: (planId) => request('/plans/select', { method: 'POST', body: JSON.stringify({ planId }) }),
    paymentPending: () => request('/plans/payment-pending', { method: 'POST', body: JSON.stringify({}) }),
    mySubscription: () => request('/plans/subscription/me'),
    createPlan: (payload) => request('/plans', { method: 'POST', body: JSON.stringify(payload) }),
    updatePlan: (id, payload) => request(`/plans/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
    deletePlan: (id) => request(`/plans/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },
  // Plan billing (Razorpay). The tenant is always taken from the session on the server.
  payments: {
    config: () => request('/payments/config'),
    createOrder: (planId) => request('/payments/create-order', { method: 'POST', body: JSON.stringify({ planId }) }),
    verify: (payload) => request('/payments/verify', { method: 'POST', body: JSON.stringify(payload) })
  },
  storeStatus: {
    get: () => request('/store/status'),
    saveProfile: (payload) => request('/store/profile', { method: 'PUT', body: JSON.stringify(payload) }),
    publish: () => request('/store/publish', { method: 'POST', body: JSON.stringify({}) }),
    restrict: (tenantId, reason) => request('/store/super-admin/restrict', { method: 'POST', body: JSON.stringify({ tenantId, reason }) }),
    restore: (tenantId) => request('/store/super-admin/restore', { method: 'POST', body: JSON.stringify({ tenantId }) })
  },
  storePublicStatus: (subdomain) => request(`/store/public-status/${encodeURIComponent(subdomain)}`),
  storeSubscribe: (subdomain, email) => request('/store/subscribe', { method: 'POST', body: JSON.stringify({ subdomain, email }) }),
  domains: {
    checkSlug: (slug) => request(`/domains/check?slug=${encodeURIComponent(slug)}`),
    // Public (no login): is this store handle free? Used by the landing claim bar.
    checkHandle: (slug) => request(`/handles/check?slug=${encodeURIComponent(slug)}`),
    setSubdomain: (payload) => request('/domains/subdomain', { method: 'PUT', body: JSON.stringify(payload) }),
    // Custom domain (tenant comes from the signed-in session, never from the client)
    customStatus: () => request('/domains/custom/status'),
    addCustom: (domain) => request('/domains/custom', { method: 'POST', body: JSON.stringify({ domain }) }),
    verifyCustom: () => request('/domains/custom/verify', { method: 'POST', body: JSON.stringify({}) }),
    removeCustom: () => request('/domains/custom', { method: 'DELETE' }),
    // Public: which store does this (verified custom) hostname serve? -> { success, data: { slug } }
    resolveHost: (host) => request(`/domains/resolve?host=${encodeURIComponent(host)}`)
  },
  themes: {
    getOverrides: () => request('/themes'),
    saveConfig: (config, subdomain) =>
      request('/themes/config', {
        method: 'PUT',
        body: JSON.stringify({ config, subdomain })
      }),
    publishTheme: (payload) => request('/themes/publish', { method: 'POST', body: JSON.stringify(payload || {}) }),
    discardTheme: () => request('/themes/discard', { method: 'POST', body: JSON.stringify({}) }),
    getDraftConfig: (subdomain) => request(`/themes/draft/${encodeURIComponent(subdomain)}`),
    getPublicConfig: (subdomain) =>
      request(`/themes/public/${encodeURIComponent(subdomain)}`),
    updateOverride: (id, patch) =>
      request(`/themes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch)
      }),
    deleteOverride: (id) =>
      request(`/themes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    resetOverrides: () => request('/themes/reset', { method: 'POST' }),
    assign: (tenantId, themeId) =>
      request('/themes/assign', {
        method: 'POST',
        body: JSON.stringify({ tenantId, themeId })
      })
  },

  // Store Invoice (public — used by customer checkout invoice preview)
  invoices: {
    getStoreConfig: (tenantId) => request(`/invoices/store-config/${encodeURIComponent(tenantId)}`)
  },

  // Upload Media
  upload: {
    file: (uploadPayload) =>
      request('/upload', {
        method: 'POST',
        body: JSON.stringify(uploadPayload)
      })
  },

  // Products endpoints
  products: {
    getAll: (params = {}) => {
      const query = new URLSearchParams();
      if (params.tenantId) query.append('tenantId', params.tenantId);
      if (params.search) query.append('search', params.search);
      if (params.brand) query.append('brand', params.brand);
      if (params.category) query.append('category', params.category);
      if (params.discount) query.append('discount', params.discount);
      if (params.minPrice) query.append('minPrice', params.minPrice);
      if (params.maxPrice) query.append('maxPrice', params.maxPrice);
      if (params.inStock) query.append('inStock', params.inStock);
      if (params.isFeatured) query.append('isFeatured', params.isFeatured);
      if (params.isNewArrival) query.append('isNewArrival', params.isNewArrival);
      if (params.isBestSeller) query.append('isBestSeller', params.isBestSeller);
      if (params.sort) query.append('sort', params.sort);
      const qs = query.toString();
      return request(`/products${qs ? `?${qs}` : ''}`);
    },
    getCategories: () => request('/products/categories'),
    getFeatured: () => request('/products/featured'),
    getById: (id) => request(`/products/${id}`),
    create: (productData) =>
      request('/products', {
        method: 'POST',
        body: JSON.stringify(productData)
      }),
    update: (id, productData) =>
      request(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(productData)
      }),
    updatePricing: (id, price, discountPercent) =>
      request(`/products/${id}/pricing`, {
        method: 'PATCH',
        body: JSON.stringify({ price, discountPercent })
      }),
    updateStock: (id, stock) =>
      request(`/products/${id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ stock })
      }),
    delete: (id) =>
      request(`/products/${id}`, {
        method: 'DELETE'
      }),
    getReviews: (id) => request(`/products/${id}/reviews`),
    addReview: (id, reviewData) =>
      request(`/products/${id}/reviews`, {
        method: 'POST',
        body: JSON.stringify(typeof reviewData === 'object' ? reviewData : { rating: reviewData })
      })
  },

  // Brands endpoints
  brands: {
    getAll: (details = false) => request(`/brands${details ? '?details=true' : ''}`),
    create: (name) =>
      request('/brands', {
        method: 'POST',
        body: JSON.stringify({ name })
      }),
    rename: (name, newName) =>
      request(`/brands/${encodeURIComponent(name)}`, {
        method: 'PUT',
        body: JSON.stringify({ newName })
      }),
    delete: (name) =>
      request(`/brands/${encodeURIComponent(name)}`, {
        method: 'DELETE'
      })
  },

  // Orders endpoints
  orders: {
    getAll: (params = {}) => {
      const query = new URLSearchParams();
      if (params.tenantId) query.append('tenantId', params.tenantId);
      if (params.status) query.append('status', params.status);
      if (params.search) query.append('search', params.search);
      const qs = query.toString();
      return request(`/orders${qs ? `?${qs}` : ''}`);
    },
    getById: (id) => request(`/orders/${encodeURIComponent(id)}`),
    getUserOrders: (email) => request(`/orders/user/${encodeURIComponent(email)}`),
    create: (orderData) =>
      request('/orders', {
        method: 'POST',
        body: JSON.stringify(orderData)
      }),
    updateStatus: (id, status, trackingNumber, notes) =>
      request(`/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, trackingNumber, notes })
      }),
    collectCod: (id) => request(`/orders/${encodeURIComponent(id)}/collect-cod`, { method: 'PATCH' }),
    delete: (id) =>
      request(`/orders/${id}`, {
        method: 'DELETE'
      })
  },

  // Coupons endpoints
  coupons: {
    getActive: (subdomain) => request(`/coupons${subdomain ? `?subdomain=${encodeURIComponent(subdomain)}` : ''}`),
    update: (code, patch) =>
      request(`/coupons/${encodeURIComponent(code)}`, {
        method: 'PUT',
        body: JSON.stringify(patch)
      }),
    validate: (code, cartTotal, subdomain) =>
      request('/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code, cartTotal, subdomain })
      }),
    publicForStore: (subdomain) =>
      request(`/coupons/public/${encodeURIComponent(subdomain)}`),
    getAll: () => request('/coupons/all'),
    create: (couponData) =>
      request('/coupons', {
        method: 'POST',
        body: JSON.stringify(couponData)
      }),
    update: (id, couponData) =>
      request(`/coupons/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(couponData)
      }),
    delete: (id) =>
      request(`/coupons/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      })
    // (validate(code, cartTotal, subdomain) is defined above; a duplicate key
    // here used to silently drop the subdomain, which the server now requires)
  },

  // Admin endpoints
  admin: {
    getKPIs: () => request('/admin/kpis'),
    getRecentActivity: () => request('/admin/recent-activity'),
    getAnalytics: () => request('/admin/analytics'),
    getDiscounts: () => request('/admin/discounts'),
    reset: () =>
      request('/admin/reset', {
        method: 'POST'
      })
  },

  // Customers endpoints
  customers: {
    // Real customer directory derived from a store's orders
    forStore: (subdomain) => request(`/customers/store/${encodeURIComponent(subdomain)}`),
    getAll: (params = {}) => {
      const query = new URLSearchParams();
      if (params.search) query.append('search', params.search);
      const qs = query.toString();
      return request(`/customers${qs ? `?${qs}` : ''}`);
    },
    getById: (id) => request(`/customers/${id}`),
    update: (id, data) =>
      request(`/customers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      }),
    delete: (id) =>
      request(`/customers/${id}`, {
        method: 'DELETE'
      })
  },

  // Extended Super Admin endpoints
  superAdmin: {
    // Account activity notifications (merchant signups & deletions)
    getAdminNotifications: () => request('/super-admin/admin-notifications'),
    markAdminNotificationRead: (id) => request(`/super-admin/admin-notifications/${id}/read`, { method: 'POST', body: JSON.stringify({}) }),
    markAllAdminNotificationsRead: () => request('/super-admin/admin-notifications/read-all', { method: 'POST', body: JSON.stringify({}) }),
    // Invoice Templates
    getInvoices: () => request('/super-admin/invoices'),
    createInvoiceTemplate: (templateData) =>
      request('/super-admin/invoices', {
        method: 'POST',
        body: JSON.stringify(templateData)
      }),
    updateInvoiceTemplate: (id, templateData) =>
      request(`/super-admin/invoices/${id}`, {
        method: 'PUT',
        body: JSON.stringify(templateData)
      }),
    deleteInvoiceTemplate: (id) =>
      request(`/super-admin/invoices/${id}`, {
        method: 'DELETE'
      }),
    // Tenants
    getTenants: (params = {}) => {
      const query = new URLSearchParams();
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.plan) query.append('plan', params.plan);
      const qs = query.toString();
      return request(`/super-admin/tenants${qs ? `?${qs}` : ''}`);
    },
    getTenantById: (id) => request(`/super-admin/tenants/${id}`),
    createTenant: (data) =>
      request('/super-admin/tenants', {
        method: 'POST',
        body: JSON.stringify(data)
      }),
    updateTenantStatus: (id, data) =>
      request(`/super-admin/tenants/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      }),
    // Platform Metrics
    getMetrics: () => request('/super-admin/metrics'),
    // Audit Logs
    getAuditLogs: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      if (params.tenantId) query.append('tenantId', params.tenantId);
      if (params.action) query.append('action', params.action);
      const qs = query.toString();
      return request(`/super-admin/audit-logs${qs ? `?${qs}` : ''}`);
    },
    // Merchants
    getMerchants: (params = {}) => {
      const query = new URLSearchParams();
      if (params.search) query.append('search', params.search);
      const qs = query.toString();
      return request(`/super-admin/merchants${qs ? `?${qs}` : ''}`);
    },
    // Broadcast
    sendBroadcast: (data) =>
      request('/super-admin/broadcast', {
        method: 'POST',
        body: JSON.stringify(data)
      })
  }
};

export default api;
