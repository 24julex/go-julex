// Tenant-isolation & auth-hardening security test for the Go Julex API.
//
//   cd server && PORT=5051 AUTH_RATE_LIMIT_MAX=1000 node src/index.js &   # your own instance
//   (AUTH_RATE_LIMIT_MAX lifts the coarse per-IP /api/auth cap so this script's many auth calls
//    do not trip it; the dedicated login brute-force limiter is still what the script tests)
//   node test-tenant-isolation.mjs                  # TEST_API_BASE defaults to http://localhost:5051/api
//
// Safety: every mutation targets data this script creates itself. It provisions
// two throw-away merchant stores through the public OTP + signup-store flow
// (needs ALLOW_DEV_OTP=1 on the target so the OTP is echoed back). If that is not
// possible it falls back to two seeded merchants of different tenants and then
// SKIPs every check that would have modified a seeded store. Seeded users,
// tenants and products are never modified or deleted. Created rows are removed
// at the end (best effort, via Prisma, only when the DB is local).
//
// Exit code is 1 if any check FAILs.
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import jwt from 'jsonwebtoken';

const BASE = (process.env.TEST_API_BASE || 'http://localhost:5051/api').replace(/\/$/, '');
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN = randomBytes(3).toString('hex');
const PW = 'Passw0rd!' + RUN;               // 8+ chars, meets any sane policy
const SEEDED_PW = 'admin123';

let passed = 0;
let failed = 0;
let skipped = 0;
const failures = [];
const log = (s = '') => console.log(s);
const section = (s) => log(`\n== ${s} ==`);
const check = (name, ok, detail = '') => {
  if (ok) { passed++; log(`  PASS  ${name}`); }
  else { failed++; failures.push(name); log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); }
};
const skip = (name, why) => { skipped++; log(`  SKIP  ${name}  (${why})`); };

const call = async (method, p, { token, body, headers, raw, base = BASE } = {}) => {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: {
      ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body === undefined ? undefined : (raw ? body : JSON.stringify(body))
  });
  let json = null;
  const text = await res.text();
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text, headers: res.headers };
};
const denied = (r) => r.status === 401 || r.status === 403 || r.status === 404;
const ok2xx = (r) => r.status >= 200 && r.status < 300;

// bookkeeping for cleanup
const created = { emails: [], tenantIds: [], orderIds: [], couponIds: [], productIds: [], uploadFiles: [] };

const login = async (email, password) => {
  const r = await call('POST', '/auth/login', { body: { email, password } });
  if (!r.json?.token) return null;
  return { email, token: r.json.token, user: r.json.user, tenantId: r.json.user?.tenantId, subdomain: r.json.user?.tenant?.subdomain };
};

// Provision a fresh merchant + store via the public flow (needs dev OTP echo).
const provision = async (label) => {
  const email = `iso-${label.toLowerCase()}-${RUN}@example.test`;
  const send = await call('POST', '/auth/otp/send', { body: { email } });
  if (!send.json?.devCode) return null;
  created.emails.push(email);
  const ver = await call('POST', '/auth/otp/verify', { body: { email, code: send.json.devCode } });
  if (!ver.json?.success) return null;
  const su = await call('POST', '/auth/signup-store', { body: { name: `Iso ${label}`, email, password: PW, storeName: `Iso Test ${label} ${RUN}`, category: 'Test', signupTicket: ver.json.signupTicket } });
  if (!su.json?.token) return null;
  created.tenantIds.push(su.json.user.tenantId);
  return { email, password: PW, token: su.json.token, user: su.json.user, tenantId: su.json.user.tenantId, subdomain: su.json.store.subdomain, fresh: true };
};

// Make a fresh (DRAFT) store active so it can take orders: merchant picks a plan,
// a super admin records the activation. Both only touch the throw-away store.
const activate = async (m, sa) => {
  if (!sa) return false;
  const plans = await call('GET', '/plans');
  const planId = plans.json?.data?.[0]?.id;
  if (!planId) return false;
  const sel = await call('POST', '/plans/select', { token: m.token, body: { planId } });
  if (!sel.json?.success) return false;
  const act = await call('POST', '/store/super-admin/activate', { token: sa.token, body: { tenantId: m.tenantId, planId } });
  return Boolean(act.json?.success);
};

const pngDataUrl = (extraBytes = 0) => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return 'data:image/png;base64,' + Buffer.concat([sig, Buffer.alloc(extraBytes, 1)]).toString('base64');
};

async function waitHealthy(base, ms = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// ----------------------------------------------------------------------------
async function main() {
  log(`Target: ${BASE}`);
  if (!(await waitHealthy(BASE, 5000))) { log('API not reachable - start it first.'); process.exit(2); }

  // ---- setup -------------------------------------------------------------
  section('Setup');
  const sa = await login('admin@gojulex.com', SEEDED_PW);
  check('super admin login works (seeded account)', Boolean(sa), 'cannot run super-admin-dependent checks');

  let A = await provision('A');
  let B = await provision('B');
  let fresh = Boolean(A && B);
  if (!fresh) {
    log('  note: could not provision throw-away stores (dev OTP not echoed?) - falling back to seeded merchants, mutating own-store checks will be SKIPped');
    A = await login('merchant@gojulex.com', SEEDED_PW);          // store_ramstshirt
    B = await login('owner@luxestudio.gojulex.com', SEEDED_PW);  // store_luxestudio
    if (A) A.fresh = false; if (B) B.fresh = false;
  }
  check('two merchants of different tenants available', Boolean(A && B && A.tenantId && B.tenantId && A.tenantId !== B.tenantId),
    `A=${A?.tenantId} B=${B?.tenantId}`);
  if (!(A && B)) { summary(); return; }
  log(`  A tenant=${A.tenantId}  B tenant=${B.tenantId}  (fresh=${fresh})`);

  let bActive = !fresh; // seeded luxestudio is ACTIVE
  if (fresh) bActive = await activate(B, sa);

  // customer account for role/upload checks
  const custEmail = `iso-cust-${RUN}@example.test`;
  const reg = await call('POST', '/auth/register', { body: { name: 'Iso Customer', email: custEmail, password: PW } });
  created.emails.push(custEmail);
  const cust = reg.json?.token ? { token: reg.json.token, user: reg.json.user } : null;

  // ---- data owned by B (victim) -------------------------------------------
  const bProd = await call('POST', '/products', { token: B.token, body: { name: `ISO-B-Product-${RUN}`, price: 500, stockQuantity: 7, sku: `ISO-B-${RUN}` } });
  const bProductId = bProd.json?.data?.id;
  if (bProductId) created.productIds.push(bProductId);
  check('setup: B can create its own product', Boolean(bProductId), JSON.stringify(bProd.json));
  const bCoupon = await call('POST', '/coupons', { token: B.token, body: { code: `ISOB${RUN}`.toUpperCase(), description: 'iso test', discountType: 'PERCENT', discountValue: 10 } });
  const bCouponId = bCoupon.json?.data?.id;
  if (bCouponId) created.couponIds.push(bCouponId);
  check('setup: B can create its own coupon', Boolean(bCouponId), JSON.stringify(bCoupon.json));
  const bCouponCode = bCoupon.json?.data?.code;

  let bOrder = null;
  const bCustomerEmail = `iso-buyer-${RUN}@example.test`;
  if (bActive && bProductId) {
    const o = await call('POST', '/orders', { body: {
      customerName: 'Iso Buyer', customerEmail: bCustomerEmail, customerPhone: '9876543210', tenantId: B.tenantId,
      items: [{ id: bProductId, quantity: 1 }],
      shippingAddress: { street: '1 Test St', city: 'Bengaluru', state: 'KA', zipCode: '560001' },
      paymentMethod: 'Cash on Delivery', checkoutKey: `iso-${RUN}-${randomBytes(4).toString('hex')}`
    } });
    bOrder = o.json?.data || null;
    if (bOrder?.dbId) created.orderIds.push(bOrder.dbId);
  }
  check('setup: B has an order (public checkout)', Boolean(bOrder?.dbId), bActive ? 'order creation failed' : 'B store not active');

  // ---- 1. PRODUCTS --------------------------------------------------------
  section('Products (A attacks B)');
  if (bProductId) {
    const bBefore = (await call('GET', `/products/${bProductId}`)).json?.data;
    let r = await call('PUT', `/products/${bProductId}`, { token: A.token, body: { name: 'HACKED', price: 1 } });
    check('A cannot PUT B product', denied(r), `status ${r.status}`);
    r = await call('PATCH', `/products/${bProductId}/pricing`, { token: A.token, body: { price: 1 } });
    check('A cannot PATCH B product pricing', denied(r), `status ${r.status}`);
    r = await call('PATCH', `/products/${bProductId}/stock`, { token: A.token, body: { stock: 0 } });
    check('A cannot PATCH B product stock', denied(r), `status ${r.status}`);
    r = await call('DELETE', `/products/${bProductId}`, { token: A.token });
    check('A cannot DELETE B product', denied(r), `status ${r.status}`);
    r = await call('DELETE', `/products/${encodeURIComponent(`ISO-B-${RUN}`)}`, { token: A.token });
    check('A cannot DELETE B product by SKU', denied(r), `status ${r.status}`);
    r = await call('PUT', `/products/${bProductId}`, { body: { name: 'x' } });
    check('unauthenticated PUT product -> 401', r.status === 401, `status ${r.status}`);
    r = await call('DELETE', `/products/${bProductId}`);
    check('unauthenticated DELETE product -> 401', r.status === 401, `status ${r.status}`);
    const after = await call('GET', `/products/${bProductId}`);
    check('B product unchanged after attacks', after.json?.data?.name === bBefore?.name && after.json.data.price === bBefore?.price && after.json.data.stock === bBefore?.stock && after.json.data.discountPercent === bBefore?.discountPercent,
      JSON.stringify(after.json?.data && { n: after.json.data.name, p: after.json.data.price, s: after.json.data.stock }));

    // create-side tampering: client supplied tenantId / id
    r = await call('POST', '/products', { token: A.token, body: { name: `ISO-A-spoof-${RUN}`, price: 1, tenantId: B.tenantId } });
    if (r.json?.data?.id) created.productIds.push(r.json.data.id);
    check('A cannot create a product with tenantId=B', denied(r) && !(r.json?.data?.tenantId === B.tenantId), `status ${r.status} tenant ${r.json?.data?.tenantId}`);
    r = await call('POST', '/products', { token: A.token, body: { id: bProductId, name: 'overwrite', price: 1 } });
    check('A cannot re-use/overwrite B product id on create', r.status === 409 || denied(r), `status ${r.status}`);
    const after2 = await call('GET', `/products/${bProductId}`);
    check('B product still intact after id-collision create', after2.json?.data?.name === `ISO-B-Product-${RUN}`, after2.json?.data?.name);
    r = await call('POST', '/products', { token: A.token, body: { name: `ISO-A-own-${RUN}`, price: 10, stockQuantity: 1 } });
    const aProdId = r.json?.data?.id;
    if (aProdId) created.productIds.push(aProdId);
    check('A product lands in A tenant (token-derived)', r.json?.data?.tenantId === A.tenantId, `tenant ${r.json?.data?.tenantId}`);
    if (aProdId) {
      r = await call('PUT', `/products/${aProdId}`, { token: A.token, body: { tenantId: B.tenantId } });
      check('A cannot move own product into tenant B', !(ok2xx(r) && r.json?.data?.tenantId === B.tenantId), `status ${r.status}`);
    }
    r = await call('POST', '/products', { body: { name: 'anon' } });
    check('unauthenticated POST product -> 401', r.status === 401, `status ${r.status}`);
  } else skip('product cross-tenant checks', 'no B product');

  // ---- 2. ORDERS ----------------------------------------------------------
  section('Orders');
  let r = await call('GET', '/orders');
  check('unauthenticated GET /orders -> 401', r.status === 401);
  r = await call('GET', `/orders?tenantId=${encodeURIComponent(B.tenantId)}`, { token: A.token });
  check('A GET /orders?tenantId=B denied', denied(r), `status ${r.status}`);
  r = await call('GET', '/orders?tenantId[not]=zzz', { token: A.token });
  check('A GET /orders with operator-object tenantId does not leak B', !(r.json?.data || []).some((o) => o.tenantId === B.tenantId), `status ${r.status}`);
  r = await call('GET', '/orders', { token: A.token });
  check('A GET /orders contains no B orders', ok2xx(r) && !(r.json?.data || []).some((o) => o.tenantId === B.tenantId));
  if (bOrder) {
    const ident = bOrder.dbId;
    r = await call('GET', `/orders/${ident}`, { token: A.token });
    check('A cannot GET B order by id', denied(r), `status ${r.status}`);
    r = await call('GET', `/orders/${bOrder.orderNumber}`, { token: A.token });
    check('A cannot GET B order by orderNumber', denied(r), `status ${r.status}`);
    r = await call('GET', `/orders/${ident}`);
    check('unauthenticated GET order -> 401', r.status === 401, `status ${r.status}`);
    r = await call('PATCH', `/orders/${ident}/status`, { token: A.token, body: { status: 'CANCELLED' } });
    check('A cannot change B order status', denied(r), `status ${r.status}`);
    r = await call('PATCH', `/orders/${ident}/collect-cod`, { token: A.token, body: {} });
    check('A cannot collect COD on B order', denied(r), `status ${r.status}`);
    r = await call('DELETE', `/orders/${ident}`, { token: A.token });
    check('A cannot DELETE B order', denied(r), `status ${r.status}`);
    r = await call('GET', `/orders/user/${encodeURIComponent(bCustomerEmail)}`, { token: A.token });
    check("A cannot read B customer's orders by email", denied(r), `status ${r.status}`);
    if (cust) {
      r = await call('GET', `/orders/${ident}`, { token: cust.token });
      check('unrelated customer cannot GET B order', denied(r), `status ${r.status}`);
      r = await call('PATCH', `/orders/${ident}/status`, { token: cust.token, body: { status: 'CANCELLED' } });
      check('customer cannot change order status', denied(r), `status ${r.status}`);
    }
    r = await call('GET', `/orders/${ident}`, { token: B.token });
    check('B still reads own order', ok2xx(r) && r.json?.data?.fulfillmentStatus === 'PROCESSING', `status ${r.status} ${r.json?.data?.fulfillmentStatus}`);
    r = await call('GET', `/merchant/invoices/render/${ident}`, { token: A.token });
    check('A cannot render invoice for B order', denied(r), `status ${r.status}`);
  } else skip('order cross-tenant checks', 'no B order');

  // ---- 3. CUSTOMERS / ADMIN KPIs -----------------------------------------
  section('Customers & admin dashboards');
  r = await call('GET', '/customers');
  check('unauthenticated GET /customers -> 401', r.status === 401);
  r = await call('GET', `/customers/store/${encodeURIComponent(B.subdomain || B.tenantId)}`, { token: A.token });
  check('A cannot GET B customer directory (by subdomain)', denied(r), `status ${r.status}`);
  r = await call('GET', `/customers/store/${encodeURIComponent(B.tenantId)}`, { token: A.token });
  check('A cannot GET B customer directory (by tenant id)', denied(r), `status ${r.status}`);
  r = await call('GET', '/customers', { token: A.token });
  check('A GET /customers has no B buyer', ok2xx(r) && !JSON.stringify(r.json).includes(bCustomerEmail));
  r = await call('GET', '/customers/some-nonexistent-id', { token: A.token });
  check('A GET /customers/:id (unknown) -> 404', r.status === 404, `status ${r.status}`);
  r = await call('PATCH', '/customers/nonexistent-id', { token: A.token, body: { name: 'x' } });
  check('merchant cannot PATCH customers (super admin only)', r.status === 403, `status ${r.status}`);
  r = await call('DELETE', '/customers/nonexistent-id', { token: A.token });
  check('merchant cannot DELETE customers (super admin only)', r.status === 403, `status ${r.status}`);
  r = await call('GET', '/admin/kpis', { token: A.token });
  check('A KPIs scoped to A (no B order counted)', ok2xx(r) && (!bOrder || r.json?.data?.totalOrdersCount === 0 || !fresh), `orders=${r.json?.data?.totalOrdersCount}`);
  r = await call('GET', '/admin/recent-activity', { token: A.token });
  check('A recent-activity has no B data', ok2xx(r) && !JSON.stringify(r.json).includes(bCustomerEmail));
  r = await call('GET', '/admin/kpis');
  check('unauthenticated /admin/kpis -> 401', r.status === 401);
  r = await call('GET', '/admin/analytics?tenantId=' + B.tenantId, { token: A.token });
  check('A analytics ignores tenantId=B', ok2xx(r) && !JSON.stringify(r.json).includes('ISO-B-Product'));
  // NOTE: POST /api/admin/reset (wipes the DB) is deliberately NOT exercised here;
  // it is guarded by requireSuperAdmin (verified by code review only).

  // ---- 4. COUPONS --------------------------------------------------------
  section('Coupons');
  r = await call('GET', '/coupons/all');
  check('unauthenticated GET /coupons/all -> 401', r.status === 401);
  if (bCouponId) {
    r = await call('PUT', `/coupons/${bCouponId}`, { token: A.token, body: { isActive: false, discountValue: 90 } });
    check('A cannot PUT B coupon by id', denied(r), `status ${r.status}`);
    r = await call('PUT', `/coupons/${bCouponCode}`, { token: A.token, body: { isActive: false } });
    check('A cannot PUT B coupon by code', denied(r), `status ${r.status}`);
    r = await call('DELETE', `/coupons/${bCouponId}`, { token: A.token });
    check('A cannot DELETE B coupon by id', denied(r), `status ${r.status}`);
    r = await call('DELETE', `/coupons/${bCouponCode}`, { token: A.token });
    check('A cannot DELETE B coupon by code', denied(r), `status ${r.status}`);
    r = await call('GET', '/coupons/all', { token: A.token });
    check('A /coupons/all hides B coupon', ok2xx(r) && !JSON.stringify(r.json).includes(bCouponCode));
    r = await call('GET', '/admin/discounts', { token: A.token });
    check('A /admin/discounts hides B coupon', ok2xx(r) && !JSON.stringify(r.json).includes(bCouponCode));
    r = await call('GET', '/coupons', { token: A.token });
    check('A /coupons (token scope) hides B coupon', ok2xx(r) && !JSON.stringify(r.json).includes(bCouponCode));
    r = await call('GET', '/coupons/all', { token: B.token });
    const still = (r.json?.data || []).find((c) => c.id === bCouponId);
    check('B coupon unchanged after attacks', Boolean(still) && still.isActive === true && still.discountValue === 10, JSON.stringify(still));
    r = await call('POST', '/coupons', { token: A.token, body: { code: `ISOA${RUN}`.toUpperCase(), description: 'x', discountType: 'PERCENT', discountValue: 5, tenantId: B.tenantId } });
    if (r.json?.data?.id) created.couponIds.push(r.json.data.id);
    check('coupon created by A is bound to A, not body tenantId', ok2xx(r) && r.json?.data?.tenantId === A.tenantId, `tenant ${r.json?.data?.tenantId}`);
    r = await call('POST', '/coupons', { body: { code: 'ANON', description: 'x', discountValue: 5 } });
    check('unauthenticated POST /coupons -> 401', r.status === 401);
  } else skip('coupon cross-tenant checks', 'no B coupon');

  // ---- 5. INVOICE CONFIG --------------------------------------------------
  section('Invoice config');
  r = await call('GET', '/merchant/invoice-config');
  check('unauthenticated GET invoice-config -> 401', r.status === 401);
  r = await call('GET', `/merchant/invoice-config?tenantId=${encodeURIComponent(B.tenantId)}`, { token: A.token });
  check('A invoice-config?tenantId=B returns A config, not B', ok2xx(r) && r.json?.data?.config?.tenantId === A.tenantId, `tenant ${r.json?.data?.config?.tenantId}`);
  const bCfgBefore = await call('GET', '/merchant/invoice-config', { token: B.token });
  if (fresh) {
    r = await call('PUT', '/merchant/invoice-config', { token: A.token, body: { tenantId: B.tenantId, storeTradeName: `HACKED-${RUN}`, storeLegalName: `HACKED-${RUN}`, customStyles: {} } });
    const bCfgAfter = await call('GET', '/merchant/invoice-config', { token: B.token });
    check('A PUT invoice-config with body tenantId=B does not touch B', bCfgAfter.json?.data?.config?.storeTradeName === bCfgBefore.json?.data?.config?.storeTradeName
      && !JSON.stringify(bCfgAfter.json).includes('HACKED'), `status ${r.status}`);
  } else skip('invoice-config write with spoofed tenantId', 'would modify seeded store config');
  r = await call('GET', `/invoices/store-config/${encodeURIComponent(B.tenantId)}`);
  const pubTenant = r.json?.data?.config?.tenant || {};
  const leaky = ['themeConfig', 'themeDraftConfig', 'ownerPhone', 'planTier', 'status', 'whatsappNumber', 'users', 'passwordHash'].filter((k) => k in pubTenant);
  check('public store-config does not expose internal tenant columns', ok2xx(r) && leaky.length === 0, `leaks: ${leaky.join(',')}`);
  r = await call('GET', '/super-admin/invoices', { token: A.token });
  check('merchant cannot list master invoice templates', r.status === 403, `status ${r.status}`);
  r = await call('POST', '/super-admin/invoices', { token: A.token, body: { name: 'x', slug: `iso-${RUN}` } });
  check('merchant cannot create master invoice template', r.status === 403, `status ${r.status}`);

  // ---- 6. STORE STATUS / PROFILE -----------------------------------------
  section('Store status & profile');
  r = await call('GET', '/store/status');
  check('unauthenticated /store/status -> 401', r.status === 401);
  r = await call('GET', `/store/status?subdomain=${encodeURIComponent(B.subdomain || B.tenantId)}`, { token: A.token });
  check('A /store/status?subdomain=B returns A store', ok2xx(r) && r.json?.data?.subdomain === A.subdomain, `subdomain ${r.json?.data?.subdomain}`);
  r = await call('POST', '/store/super-admin/activate', { token: A.token, body: { tenantId: 'iso-no-such-tenant', planId: 'x' } });
  check('merchant cannot super-admin activate', r.status === 403, `status ${r.status}`);
  r = await call('POST', '/store/super-admin/restrict', { token: A.token, body: { tenantId: 'iso-no-such-tenant' } });
  check('merchant cannot restrict another store', r.status === 403, `status ${r.status}`);
  r = await call('POST', '/store/super-admin/restore', { token: A.token, body: { tenantId: 'iso-no-such-tenant' } });
  check('merchant cannot restore a store', r.status === 403, `status ${r.status}`);
  if (fresh) {
    const bBefore = await call('GET', '/store/status', { token: B.token });
    r = await call('PUT', '/store/profile', { token: A.token, body: { subdomain: B.subdomain, tenantId: B.tenantId, name: `HACKED-${RUN}`, whatsappNumber: '1' } });
    const bAfter = await call('GET', '/store/status', { token: B.token });
    check('A PUT /store/profile with subdomain/tenantId=B does not touch B', bAfter.json?.data?.name === bBefore.json?.data?.name && bAfter.json?.data?.whatsappNumber === bBefore.json?.data?.whatsappNumber, `status ${r.status}`);
    r = await call('POST', '/store/publish', { token: A.token, body: { tenantId: B.tenantId } });
    const bAfter2 = await call('GET', '/store/status', { token: B.token });
    check('A POST /store/publish with tenantId=B does not touch B', bAfter2.json?.data?.storeStatus === bBefore.json?.data?.storeStatus, `status ${r.status}`);
  } else skip('store profile/publish with spoofed tenant', 'would modify seeded store');
  r = await call('POST', '/store/subscribe', { body: { subdomain: 'does-not-exist', email: 'x@example.test' } });
  check('public newsletter subscribe to unknown store -> 404', r.status === 404, `status ${r.status}`);

  // ---- 7. THEMES ----------------------------------------------------------
  section('Themes');
  r = await call('PUT', '/themes/config', { token: A.token, body: { subdomain: B.subdomain || B.tenantId, config: { sections: [{ id: 'x' }], hacked: RUN } } });
  check('A cannot PUT theme config for B (subdomain)', denied(r), `status ${r.status}`);
  r = await call('POST', '/themes/publish', { token: A.token, body: { subdomain: B.subdomain || B.tenantId, config: { sections: [{ id: 'x' }] } } });
  check('A cannot publish theme for B', denied(r), `status ${r.status}`);
  r = await call('GET', `/themes/draft/${encodeURIComponent(B.subdomain || B.tenantId)}`, { token: A.token });
  check('A cannot read B draft theme', denied(r), `status ${r.status}`);
  r = await call('GET', `/themes/draft/${encodeURIComponent(B.subdomain || B.tenantId)}`);
  check('unauthenticated draft theme -> 401', r.status === 401, `status ${r.status}`);
  if (fresh) {
    const bMe0 = await call('GET', '/auth/me', { token: B.token });
    r = await call('POST', '/themes/assign', { token: A.token, body: { tenantId: B.tenantId, themeId: `theme_iso_${RUN}` } });
    const bMe1 = await call('GET', '/auth/me', { token: B.token });
    check('A POST /themes/assign with tenantId=B does not touch B', bMe1.json?.user?.tenant?.activeThemeId === bMe0.json?.user?.tenant?.activeThemeId, `status ${r.status}`);
    r = await call('PUT', '/themes/config', { token: A.token, body: { tenantId: B.tenantId, config: { sections: [{ id: 'x' }], marker: RUN } } });
    const bDraft = await call('GET', `/themes/draft/${encodeURIComponent(B.subdomain)}`, { token: B.token });
    check('A PUT /themes/config with body tenantId=B does not write B draft', !JSON.stringify(bDraft.json).includes(RUN), `status ${r.status}`);
  } else skip('theme assign/config with spoofed tenantId', 'would modify seeded store');
  r = await call('PUT', '/themes/some-theme', { token: A.token, body: { name: 'x' } });
  check('merchant cannot edit master theme catalog', r.status === 403, `status ${r.status}`);
  r = await call('DELETE', '/themes/some-theme', { token: A.token });
  check('merchant cannot delete master theme', r.status === 403, `status ${r.status}`);
  r = await call('POST', '/themes/reset', { token: A.token });
  check('merchant cannot reset theme catalog', r.status === 403, `status ${r.status}`);

  // ---- 8. DOMAINS ---------------------------------------------------------
  section('Domains');
  r = await call('GET', '/domains/check?name=anything');
  check('unauthenticated /domains/check -> 401', r.status === 401);
  r = await call('PUT', '/domains/subdomain', { body: { name: 'x' } });
  check('unauthenticated PUT /domains/subdomain -> 401', r.status === 401);
  if (fresh) {
    const bBefore = await call('GET', '/store/status', { token: B.token });
    r = await call('PUT', '/domains/subdomain', { token: A.token, body: { name: `Iso Renamed ${RUN}`, tenantId: B.tenantId } });
    const bAfter = await call('GET', '/store/status', { token: B.token });
    check('A PUT /domains/subdomain with tenantId=B does not touch B', bAfter.json?.data?.subdomain === bBefore.json?.data?.subdomain && bAfter.json?.data?.name === bBefore.json?.data?.name, `status ${r.status}`);
    const aNow = await call('GET', '/store/status', { token: A.token });
    check('A rename applied to A only', aNow.json?.data?.subdomain?.startsWith(`iso-renamed-${RUN}`) || aNow.json?.data?.name === `Iso Renamed ${RUN}`, aNow.json?.data?.subdomain);
    // squatting: take B's slug
    const bSlug = (bBefore.json?.data?.subdomain || '').split('.')[0];
    r = await call('PUT', '/domains/subdomain', { token: A.token, body: { name: bSlug } });
    const bAfter2 = await call('GET', '/store/status', { token: B.token });
    check('A cannot steal B subdomain by renaming to it', bAfter2.json?.data?.subdomain === bBefore.json?.data?.subdomain && aNowSub(r) !== bBefore.json?.data?.subdomain, `status ${r.status} got ${aNowSub(r)}`);
  } else skip('domain rename with spoofed tenantId', 'would modify seeded store');

  // ---- 9. UPLOADS ---------------------------------------------------------
  section('Uploads');
  r = await call('POST', '/upload', { body: { dataUrl: pngDataUrl() } });
  check('unauthenticated upload -> 401', r.status === 401, `status ${r.status}`);
  if (cust) {
    r = await call('POST', '/upload', { token: cust.token, body: { dataUrl: pngDataUrl() } });
    check('customer (USER) upload -> 403', r.status === 403, `status ${r.status}`);
  }
  r = await call('POST', '/upload', { token: A.token, body: { dataUrl: pngDataUrl(), tenantId: B.tenantId, filename: `../../${B.tenantId}-evil.png` } });
  if (r.json?.filename) created.uploadFiles.push(r.json.filename);
  check('A upload ignores body tenantId/filename (name carries A tenant id)', ok2xx(r) && r.json?.filename?.startsWith(`${A.tenantId}-`) && !r.json.filename.includes('/') && !r.json.filename.includes('..'), JSON.stringify(r.json));
  r = await call('POST', '/upload', { token: A.token, body: { dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' } });
  check('SVG upload rejected', r.status === 400, `status ${r.status}`);
  r = await call('GET', '/uploads/');
  check('upload directory listing not exposed', r.status !== 200 || !/<a /i.test(r.text), `status ${r.status}`);
  r = await call('GET', '/uploads/..%2f..%2f.env');
  check('uploads path traversal blocked', !r.text.includes('JWT_SECRET'), `status ${r.status}`);

  // ---- 10. SUPER ADMIN SURFACE -------------------------------------------
  section('Super admin surface (unauthenticated + merchant + customer)');
  const saGets = ['/super-admin/tenants', '/super-admin/tenants/' + B.tenantId, '/super-admin/metrics', '/super-admin/audit-logs', '/super-admin/merchants', '/super-admin/admin-notifications', '/super-admin/invoices'];
  for (const p of saGets) {
    const anon = await call('GET', p);
    check(`anon GET ${p} -> 401`, anon.status === 401, `status ${anon.status}`);
    const m = await call('GET', p, { token: A.token });
    check(`merchant GET ${p} -> 403`, m.status === 403, `status ${m.status}`);
    if (cust) {
      const c = await call('GET', p, { token: cust.token });
      check(`customer GET ${p} -> 403`, c.status === 403, `status ${c.status}`);
    }
  }
  const saWrites = [
    ['POST', '/super-admin/tenants', { name: 'x', subdomain: 'x', ownerEmail: `iso-sa-${RUN}@example.test`, ownerName: 'x' }],
    ['PATCH', '/super-admin/tenants/iso-no-such-tenant/status', { status: 'SUSPENDED' }],
    ['POST', '/super-admin/broadcast', { title: 'x', message: 'x' }],
    ['POST', '/super-admin/admin-notifications/read-all', {}],
    ['POST', '/auth/impersonate', { tenantId: B.tenantId }],
    ['POST', '/brands', { name: `IsoBrand${RUN}` }],
    ['PUT', '/brands/IsoNoSuchBrand', { newName: 'x' }],
    ['DELETE', '/brands/IsoNoSuchBrand', undefined],
    ['POST', '/plans', { id: `iso_plan_${RUN}`, name: 'x' }],
    ['PUT', '/plans/iso_no_such_plan', { name: 'x' }],
    ['DELETE', '/plans/iso_no_such_plan', undefined]
  ];
  for (const [method, p, body] of saWrites) {
    const m = await call(method, p, { token: A.token, body });
    check(`merchant ${method} ${p} -> 403`, m.status === 403, `status ${m.status}`);
    const anon = await call(method, p, { body });
    check(`anon ${method} ${p} -> 401`, anon.status === 401, `status ${anon.status}`);
  }
  check('B status unchanged after SUSPEND attempt', (await call('GET', '/store/status', { token: B.token })).json?.data?.storeStatus !== 'SUSPENDED');

  // ---- 11. USER LISTING / PROFILE -----------------------------------------
  section('User listing & profile tampering');
  r = await call('GET', '/auth/users');
  check('anon GET /auth/users -> 401', r.status === 401);
  r = await call('GET', '/auth/users', { token: A.token });
  const listed = r.json?.data || [];
  check('A /auth/users only lists tenant A users', ok2xx(r) && listed.every((u) => u.tenantId === A.tenantId), `others: ${listed.filter((u) => u.tenantId !== A.tenantId).map((u) => u.email).join(',')}`);
  if (cust) {
    r = await call('GET', '/auth/users', { token: cust.token });
    check('customer GET /auth/users -> 403', r.status === 403, `status ${r.status}`);
  }
  r = await call('PUT', '/auth/profile', { token: A.token, body: { name: A.user.name, role: 'SUPER_ADMIN', tenantId: B.tenantId, email: 'admin@gojulex.com' } });
  const meA = await call('GET', '/auth/me', { token: A.token });
  check('PUT /auth/profile ignores role/tenantId/email', meA.json?.user?.role !== 'SUPER_ADMIN' && meA.json?.user?.tenantId === A.tenantId && meA.json?.user?.email === A.email, JSON.stringify(meA.json?.user && { r: meA.json.user.role, t: meA.json.user.tenantId, e: meA.json.user.email, want: A.email }));

  // tenant-less merchant (OTP shell) must not see other tenants' / platform users
  const shellEmail = `iso-shell-${RUN}@example.test`;
  const sh = await call('POST', '/auth/otp/send', { body: { email: shellEmail } });
  created.emails.push(shellEmail);
  if (sh.json?.devCode) {
    const fp = await call('POST', '/auth/forgot-password', { body: { email: shellEmail } });
    if (fp.json?.devCode) {
      const rp = await call('POST', '/auth/reset-password', { body: { email: shellEmail, code: fp.json.devCode, newPassword: PW } });
      const sl = rp.json?.success ? await login(shellEmail, PW) : null;
      if (sl) {
        check('shell account is a tenant-less MERCHANT_OWNER', sl.user.role === 'MERCHANT_OWNER' && !sl.tenantId);
        r = await call('GET', '/auth/users', { token: sl.token });
        const leakedEmails = (r.json?.data || []).map((u) => u.email);
        check('tenant-less merchant cannot list platform users (super admin, customers)', !ok2xx(r) || leakedEmails.length === 0 || leakedEmails.every((e) => e === shellEmail), `status ${r.status} leaked: ${leakedEmails.slice(0, 5).join(',')}`);
        for (const p of ['/orders', '/coupons/all', '/customers', '/admin/kpis', '/merchant/invoice-config', '/store/status']) {
          const t = await call('GET', p, { token: sl.token });
          check(`tenant-less merchant GET ${p} denied/empty`, !ok2xx(t) || (Array.isArray(t.json?.data) && t.json.data.length === 0) || false, `status ${t.status}`);
        }
      } else skip('tenant-less merchant checks', 'could not create shell session');
    } else skip('tenant-less merchant checks', 'no dev reset code');
  } else skip('tenant-less merchant checks', 'no dev OTP');

  // ---- 12. ROLE ESCALATION ------------------------------------------------
  section('Role escalation via register / signup-store');
  const evilEmail = `iso-evil-${RUN}@example.test`;
  created.emails.push(evilEmail);
  r = await call('POST', '/auth/register', { body: { name: 'Evil', email: evilEmail, password: PW, role: 'SUPER_ADMIN', tenantId: B.tenantId, emailVerified: true, twoFactorEnabled: false } });
  check('register succeeds', r.status === 201, `status ${r.status}`);
  check('register ignores role=SUPER_ADMIN', r.json?.user?.role === 'USER', `role ${r.json?.user?.role}`);
  const evilTok = r.json?.token;
  if (evilTok) {
    const me = await call('GET', '/auth/me', { token: evilTok });
    check('registered user has no tenant (body tenantId ignored)', !me.json?.user?.tenantId, `tenant ${me.json?.user?.tenantId}`);
    for (const p of ['/super-admin/tenants', '/orders', '/coupons/all', '/admin/kpis']) {
      const t = await call('GET', p, { token: evilTok });
      check(`registered user GET ${p} -> 403`, t.status === 403, `status ${t.status}`);
    }
  }
  // signup-store with escalation fields
  const evil2 = `iso-evil2-${RUN}@example.test`;
  created.emails.push(evil2);
  const s2 = await call('POST', '/auth/otp/send', { body: { email: evil2 } });
  if (s2.json?.devCode) {
    const ev2 = await call('POST', '/auth/otp/verify', { body: { email: evil2, code: s2.json.devCode } });
    const su = await call('POST', '/auth/signup-store', { body: { name: 'Evil2', email: evil2, password: PW, storeName: `Iso Evil ${RUN}`, signupTicket: ev2.json?.signupTicket, role: 'SUPER_ADMIN', tenantId: B.tenantId, planTier: 'ONE_YEAR', status: 'ACTIVE' } });
    if (su.json?.user?.tenantId) created.tenantIds.push(su.json.user.tenantId);
    check('signup-store ignores role=SUPER_ADMIN', su.json?.user?.role === 'MERCHANT_OWNER', `role ${su.json?.user?.role}`);
    check('signup-store ignores body tenantId (own new tenant)', Boolean(su.json?.user?.tenantId) && su.json.user.tenantId !== B.tenantId, `tenant ${su.json?.user?.tenantId}`);
    check('signup-store ignores body status/planTier (new store is DRAFT)', su.json?.user?.tenant?.status === 'DRAFT' && su.json?.user?.tenant?.planTier === 'FREE', JSON.stringify({ s: su.json?.user?.tenant?.status, p: su.json?.user?.tenant?.planTier }));
    if (su.json?.token) {
      const t = await call('GET', '/super-admin/tenants', { token: su.json.token });
      check('signup-store account cannot reach /super-admin', t.status === 403, `status ${t.status}`);
    }
  } else skip('signup-store escalation', 'no dev OTP');

  // signup-store adoption must not let an unauthenticated caller take over an existing verified account
  const victim = `iso-victim-${RUN}@example.test`;
  created.emails.push(victim);
  const vr = await call('POST', '/auth/register', { body: { name: 'Victim', email: victim, password: PW } });
  const vo = await call('POST', '/auth/otp/send', { body: { email: victim } });
  if (vr.json?.token) {
    // A registered account never gets a signup OTP (no devCode, no ticket), so there is nothing to verify
    const vv = await call('POST', '/auth/otp/verify', { body: { email: victim, code: '123456' } });
    const atk = await call('POST', '/auth/signup-store', { body: { name: 'x', email: victim, password: 'AttackerPw!' + RUN, storeName: `Iso Takeover ${RUN}` } });
    if (atk.json?.user?.tenantId) created.tenantIds.push(atk.json.user.tenantId);
    const stillOk = await login(victim, PW);
    const attackerLogin = await call('POST', '/auth/login', { body: { email: victim, password: 'AttackerPw!' + RUN } });
    check('unauthenticated signup-store cannot take over an existing verified (non-merchant) account',
      !vo.json?.devCode && !vv.json?.success && !vv.json?.signupTicket && !atk.json?.token && Boolean(stillOk) && !attackerLogin.json?.token, `signup status ${atk.status} victimStillLogsIn=${Boolean(stillOk)} attackerLogsIn=${Boolean(attackerLogin.json?.token)}`);
  } else skip('signup-store takeover check', 'no dev OTP');
  // a SUPER_ADMIN's email must never be adoptable even if flagged verified: covered by the role rule above (code review)

  // a store STAFF member deleting their own login must not delete the owner's store
  if (fresh) {
    try {
      const { prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href);
      const bcrypt = (await import('bcryptjs')).default;
      const staffEmail = `iso-staff-${RUN}@example.test`;
      created.emails.push(staffEmail);
      await prisma.user.create({ data: { email: staffEmail, passwordHash: await bcrypt.hash(PW, 10), name: 'Iso Staff', role: 'MERCHANT_STAFF', tenantId: A.tenantId } });
      const st = await login(staffEmail, PW);
      const dq = st ? await call('POST', '/auth/delete-account/request', { token: st.token }) : null;
      if (dq?.json?.devCode) {
        const dc = await call('POST', '/auth/delete-account/confirm', { token: st.token, body: { code: dq.json.devCode } });
        const aStill = await call('GET', '/store/status', { token: A.token });
        const ownerStill = await login(A.email, PW);
        check('staff self-deletion does not delete the owner store', ok2xx(aStill) && Boolean(ownerStill), `confirm=${dc.status} store=${aStill.status} owner=${Boolean(ownerStill)}`);
      } else skip('staff self-deletion check', 'no dev OTP / staff login failed');
    } catch (e) { skip('staff self-deletion check', 'needs local DB access: ' + e.message); }
  } else skip('staff self-deletion check', 'needs throw-away tenant');

  // ---- 13. TOKEN FORGERY --------------------------------------------------
  section('Token forgery');
  const claims = { id: 'x', email: 'admin@gojulex.com', role: 'SUPER_ADMIN', tenantId: null };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const algNone = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`;
  r = await call('GET', '/super-admin/tenants', { token: algNone });
  check('alg=none token rejected', r.status === 401, `status ${r.status}`);
  for (const secret of ['gojulex_saas_multi_tenant_super_secret_jwt_key_2026', 'dev-jwt-secret', 'secret', 'change-me']) {
    const forged = jwt.sign(claims, secret, { expiresIn: '1h' });
    r = await call('GET', '/super-admin/tenants', { token: forged });
    check(`token signed with guessable secret "${secret.slice(0, 14)}..." rejected`, r.status === 401, `status ${r.status}`);
  }
  const tampered = A.token.split('.'); tampered[1] = b64({ ...JSON.parse(Buffer.from(tampered[1], 'base64url').toString()), role: 'SUPER_ADMIN' });
  r = await call('GET', '/super-admin/tenants', { token: tampered.join('.') });
  check('tampered payload (role=SUPER_ADMIN) rejected', r.status === 401, `status ${r.status}`);
  const tamperedT = A.token.split('.'); tamperedT[1] = b64({ ...JSON.parse(Buffer.from(tamperedT[1], 'base64url').toString()), tenantId: B.tenantId, impersonatedTenantId: B.tenantId });
  r = await call('GET', '/orders', { token: tamperedT.join('.') });
  check('tampered payload (impersonatedTenantId=B) rejected', r.status === 401, `status ${r.status}`);
  // a 2FA challenge token must not work as a session token
  const chal = jwt.sign({ sub: 'x', purpose: '2fa_challenge' }, 'dev-jwt-secret', { expiresIn: '5m' });
  r = await call('GET', '/auth/me', { token: chal });
  check('2FA challenge token is not a session token', r.status === 401, `status ${r.status}`);

  // ---- 14. AUTH HARDENING -------------------------------------------------
  section('Auth hardening (password policy, request size, user enumeration)');
  const pwEmail = `iso-pw-${RUN}@example.test`;
  created.emails.push(pwEmail);
  r = await call('POST', '/auth/register', { body: { name: 'Weak', email: pwEmail, password: 'abc' } });
  check('register rejects 3-char password', r.status === 400, `status ${r.status}`);
  r = await call('POST', '/auth/register', { body: { name: 'Weak', email: pwEmail, password: 'abcdef' } });
  check('register rejects 6-char password', r.status === 400, `status ${r.status}`);
  r = await call('POST', '/auth/register', { body: { name: 'Weak', email: pwEmail, password: 'x'.repeat(200) } });
  check('register rejects >72-char password (bcrypt truncation)', r.status === 400, `status ${r.status}`);
  r = await call('PUT', '/auth/password', { token: evilTok || A.token, body: { currentPassword: PW, newPassword: 'abcdef' } });
  check('change-password rejects 6-char password', r.status === 400, `status ${r.status}`);
  {
    const fp2 = await call('POST', '/auth/forgot-password', { body: { email: `iso-ghost2-${RUN}@example.test` } });
    check('forgot-password for unknown email is generic (no enumeration)', fp2.status === 200 && fp2.json?.success === true && !fp2.json?.devCode);
  }
  const ghost = await call('POST', '/auth/login', { body: { email: `iso-ghost-${RUN}@example.test`, password: 'whatever12' } });
  const wrongPw = await call('POST', '/auth/login', { body: { email: A.email, password: 'definitely-wrong-pw' } });
  check('login: unknown user and wrong password give the same message (no enumeration)', ghost.status === 401 && wrongPw.status === 401 && ghost.json?.message === wrongPw.json?.message, `${ghost.json?.message} | ${wrongPw.json?.message}`);
  const big = JSON.stringify({ email: 'a@b.co', password: 'x', pad: 'x'.repeat(3 * 1024 * 1024) });
  r = await call('POST', '/auth/login', { raw: true, body: big, headers: { 'Content-Type': 'application/json' } });
  check('unauthenticated 3 MB JSON body rejected (413)', r.status === 413, `status ${r.status}`);
  r = await call('POST', '/upload', { token: A.token, body: { dataUrl: pngDataUrl(3 * 1024 * 1024) } });
  if (r.json?.filename) created.uploadFiles.push(r.json.filename);
  check('authenticated large upload body (3 MB image) still accepted', ok2xx(r), `status ${r.status}`);
  r = await call('POST', '/auth/login', { token: undefined, raw: true, body: '{"email":', headers: { 'Content-Type': 'application/json' } });
  check('malformed JSON does not crash the API', r.status >= 400 && r.status < 600);
  check('server still healthy after malformed JSON', (await call('GET', '/health')).status === 200);

  // ---- 15. BRUTE FORCE ----------------------------------------------------
  section('Login brute-force protection');
  // Uses a throw-away account so the lockout does not affect any other check.
  const bfEmail = `iso-bf-${RUN}@example.test`;
  created.emails.push(bfEmail);
  await call('POST', '/auth/register', { body: { name: 'BF', email: bfEmail, password: PW } });
  let got429 = false; let attemptsUntil429 = 0; let sawNonRateLimited = 0;
  for (let i = 1; i <= 25; i++) {
    const t = await call('POST', '/auth/login', { body: { email: bfEmail, password: `wrong-guess-${i}` } });
    if (t.status === 429) { got429 = true; attemptsUntil429 = i; break; }
    if (t.status === 401) sawNonRateLimited++;
  }
  check('repeated wrong passwords for one account get 429 within 25 attempts', got429, `got 401 x${sawNonRateLimited}, never 429`);
  check('lockout kicks in at <= 15 failed attempts', got429 && attemptsUntil429 <= 16, `429 after ${attemptsUntil429}`);
  const afterLock = await call('POST', '/auth/login', { body: { email: bfEmail, password: PW } });
  check('correct password is also refused while locked (no oracle during lockout)', afterLock.status === 429, `status ${afterLock.status}`);
  const other = await call('POST', '/auth/login', { body: { email: A.email, password: A.password || SEEDED_PW } });
  check('a different account on the same IP can still log in', other.status === 200, `status ${other.status}`);
  const tfa = [];
  for (let i = 0; i < 20; i++) { const t = await call('POST', '/auth/2fa/login', { body: { twoFactorToken: 'bogus', code: String(100000 + i) } }); tfa.push(t.status); }
  check('/auth/2fa/login cannot be hammered without limit', tfa.includes(429), `statuses ${[...new Set(tfa)].join(',')}`);

  // ---- 16. PRODUCTION-MODE CHECKS (spawns its own instances) ---------------
  if (process.env.TEST_SKIP_PROD !== '1') await prodChecks();
  else skip('production-mode checks', 'TEST_SKIP_PROD=1');

  await cleanup();
  summary();
}

const aNowSub = (r) => r.json?.data?.subdomain;

// ----------------------------------------------------------------------------
async function runServer(env, { expectExit = false, port }) {
  const child = spawn(process.execPath, ['src/index.js'], { cwd: SERVER_DIR, env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((res) => child.on('exit', (code) => res(code)));
  if (expectExit) {
    const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('timeout'), 8000))]);
    if (code === 'timeout') child.kill();
    return { code, out };
  }
  const up = await waitHealthy(`http://localhost:${port}/api`, 12000);
  return { child, up, out: () => out };
}

async function prodChecks() {
  section('Production-mode behaviour (NODE_ENV=production, own instance on :5053)');
  const secret = randomBytes(32).toString('hex');
  const noSecret = await runServer({ NODE_ENV: 'production', JWT_SECRET: '' }, { expectExit: true, port: 5054 });
  check('production refuses to start without JWT_SECRET', noSecret.code !== 'timeout' && noSecret.code !== 0 && noSecret.code !== null, `exit ${noSecret.code}`);
  const weak = await runServer({ NODE_ENV: 'production', JWT_SECRET: 'gojulex_saas_multi_tenant_super_secret_jwt_key_2026' }, { expectExit: true, port: 5054 });
  check('production refuses to start with the known dev JWT secret', weak.code !== 'timeout' && weak.code !== 0 && weak.code !== null, `exit ${weak.code}`);
  const short = await runServer({ NODE_ENV: 'production', JWT_SECRET: 'short' }, { expectExit: true, port: 5054 });
  check('production refuses to start with a short JWT secret', short.code !== 'timeout' && short.code !== 0 && short.code !== null, `exit ${short.code}`);

  const P = 'http://localhost:5053/api';
  // The production instance runs against a COPY of the DB so destructive endpoints can be probed safely.
  const dbCopy = path.join(tmpdir(), `iso-prod-${RUN}.db`);
  try { await copyFile(path.join(SERVER_DIR, 'prisma', 'dev.db'), dbCopy); } catch (e) { check('prepare DB copy for production instance', false, e.message); return; }
  const dbEnv = { DATABASE_URL: 'file:' + dbCopy.split('\\').join('/') };
  const s = await runServer({ NODE_ENV: 'production', JWT_SECRET: secret, ALLOW_DEV_OTP: '1', CORS_ORIGIN: '', ...dbEnv }, { port: 5053 });
  if (!s.up) { check('production instance starts with a strong JWT_SECRET', false, s.out().slice(-300)); s.child?.kill(); return; }
  try {
    check('production instance starts with a strong JWT_SECRET', true);
    const email = `iso-prod-${RUN}@example.test`;
    created.emails.push(email);
    const o = await call('POST', '/auth/otp/send', { base: P, body: { email } });
    check('ALLOW_DEV_OTP=1 does not leak OTP in production (otp/send)', o.status === 200 && !('devCode' in (o.json || {})), JSON.stringify(o.json));
    const f = await call('POST', '/auth/forgot-password', { base: P, body: { email } });
    check('ALLOW_DEV_OTP=1 does not leak OTP in production (forgot-password)', f.status === 200 && !('devCode' in (f.json || {})), JSON.stringify(f.json));
    const evil = await call('GET', '/health', { base: P, headers: { Origin: 'https://evil.example' } });
    const acao = evil.headers.get('access-control-allow-origin');
    check('production CORS default does not allow arbitrary origins (no ACAO: *)', acao !== '*' && acao !== 'https://evil.example', `ACAO=${acao}`);
    const pre = await fetch(`${P}/products`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    check('production CORS preflight from evil origin not granted', pre.headers.get('access-control-allow-origin') !== '*' && pre.headers.get('access-control-allow-origin') !== 'https://evil.example');
    const dev = await call('GET', '/health', { headers: { Origin: 'https://example.test' } });
    log(`  info  dev-mode CORS for local instance: ACAO=${dev.headers.get('access-control-allow-origin')}`);
    check('dev-mode CORS stays permissive for local development', dev.headers.get('access-control-allow-origin') === '*');
    const psa = await call('POST', '/auth/login', { base: P, body: { email: 'admin@gojulex.com', password: SEEDED_PW } });
    if (psa.json?.token) {
      const before = await call('GET', '/super-admin/tenants', { base: P, token: psa.json.token });
      const wipe = await call('POST', '/admin/reset', { base: P, token: psa.json.token });
      const after = await call('GET', '/super-admin/tenants', { base: P, token: psa.json.token });
      check('POST /admin/reset (wipe + reseed) is disabled in production (tested on a DB copy)', wipe.status === 403 && (after.json?.count ?? 0) === (before.json?.count ?? -1) && (after.json?.count ?? 0) > 0, `status ${wipe.status} tenants ${before.json?.count}->${after.json?.count}`);
    } else skip('production /admin/reset check', 'super admin login failed on the DB copy');
    const sec = await call('GET', '/health', { base: P });
    check('X-Content-Type-Options: nosniff set, X-Powered-By hidden', sec.headers.get('x-content-type-options') === 'nosniff' && !sec.headers.get('x-powered-by'));
  } finally { s.child.kill(); }

  const s2 = await runServer({ NODE_ENV: 'production', JWT_SECRET: secret, CORS_ORIGIN: 'https://shop.example, https://admin.example', ...dbEnv }, { port: 5053 });
  if (s2.up) {
    try {
      const good = await call('GET', '/health', { base: P, headers: { Origin: 'https://shop.example' } });
      const bad = await call('GET', '/health', { base: P, headers: { Origin: 'https://evil.example' } });
      check('production CORS_ORIGIN allow-list honoured (allowed origin)', good.headers.get('access-control-allow-origin') === 'https://shop.example', `ACAO=${good.headers.get('access-control-allow-origin')}`);
      check('production CORS_ORIGIN allow-list honoured (other origin denied)', bad.headers.get('access-control-allow-origin') !== 'https://evil.example' && bad.headers.get('access-control-allow-origin') !== '*');
    } finally { s2.child.kill(); }
  } else { check('production instance with CORS_ORIGIN starts', false, s2.out().slice(-300)); s2.child?.kill(); }
  await rm(dbCopy, { force: true }).catch(() => {});
}

// ----------------------------------------------------------------------------
async function cleanup() {
  section('Cleanup (own test data only)');
  try {
    const { prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href);
    const emails = created.emails;
    if (created.orderIds.length) {
      await prisma.orderItem.deleteMany({ where: { orderId: { in: created.orderIds } } }).catch(() => {});
      await prisma.order.deleteMany({ where: { id: { in: created.orderIds } } }).catch(() => {});
    }
    if (created.couponIds.length) await prisma.coupon.deleteMany({ where: { id: { in: created.couponIds } } }).catch(() => {});
    if (created.productIds.length) {
      await prisma.review.deleteMany({ where: { productId: { in: created.productIds } } }).catch(() => {});
      await prisma.orderItem.updateMany({ where: { productId: { in: created.productIds } }, data: { productId: null } }).catch(() => {});
      await prisma.product.deleteMany({ where: { id: { in: created.productIds } } }).catch(() => {});
    }
    // also tenants created implicitly for the test users (e.g. by the email-derived ones)
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true, tenantId: true } });
    const tenantIds = [...new Set([...created.tenantIds, ...users.map((u) => u.tenantId).filter(Boolean)])];
    if (tenantIds.length) {
      await prisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } }).catch(() => {});
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } }).catch((e) => log('  note: tenant cleanup: ' + e.message));
    }
    await prisma.user.deleteMany({ where: { email: { in: emails } } }).catch(() => {});
    await prisma.$disconnect();
    log(`  removed test users=${emails.length} tenants=${tenantIds.length}`);
  } catch (e) { log('  note: DB cleanup skipped (' + e.message + ')'); }
  for (const f of created.uploadFiles) {
    await rm(path.join(process.env.UPLOAD_DIR || path.join(SERVER_DIR, 'uploads'), f), { force: true }).catch(() => {});
  }
}

function summary() {
  log(`\n==== ${passed} passed, ${failed} failed, ${skipped} skipped ====`);
  if (failures.length) { log('FAILED:'); failures.forEach((f) => log('  - ' + f)); }
  process.exitCode = failed ? 1 : 0;
}

main().catch(async (e) => { console.error('Test run crashed:', e); await cleanup().catch(() => {}); process.exit(2); });
