// Checkout / order / coupon / invoice integration test for the Go Julex API.
//
// Run:   cd server && node test-orders-invoices.mjs
//        (needs your own API instance first, e.g.
//         PORT=5064 AUTH_RATE_LIMIT_MAX=1000 node src/index.js
//         TEST_API_BASE defaults to http://localhost:5064/api; the server must have
//         ALLOW_DEV_OTP=1 so throw-away stores can be provisioned through the OTP flow)
//
// What it does: provisions throw-away live stores (OTP -> signup-store -> plan select
// -> super-admin activate, copied from test-tenant-isolation.mjs), creates ITS OWN
// products/coupons, then exercises checkout (server-side totals, tampering, stock,
// coupons, GST/rounding), order status workflow, tenant scoping and the tax invoice
// (render endpoint + the PDF generator). Everything it creates is deleted at the end;
// seeded data is never modified. Exit code is 1 if any check FAILs.
//
// Notes: /api/orders is rate limited per client IP (100 / 5 min) and the API trusts
// X-Forwarded-For (trust proxy = 1), so this script rotates a synthetic client IP
// header on /orders calls the way real customers would arrive from different IPs.
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import zlib from 'node:zlib';

const BASE = (process.env.TEST_API_BASE || 'http://localhost:5064/api').replace(/\/$/, '');
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN = randomBytes(3).toString('hex');
const PW = 'Passw0rd!' + RUN;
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
const info = (s) => log(`  info  ${s}`);

let ipCounter = 0;
const nextIp = () => { const k = Math.floor(ipCounter++ / 30) + 1; return `10.${64 + (k >> 16)}.${(k >> 8) & 255}.${k & 255}`; };

const call = async (method, p, { token, body, headers } = {}) => {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(p.startsWith('/orders') ? { 'X-Forwarded-For': nextIp() } : {}),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
};
const ok2xx = (r) => r.status >= 200 && r.status < 300;
const is4xx = (r) => r.status >= 400 && r.status < 500;
const P = (n) => Math.round(Number(n) * 100);          // rupees -> integer paise
const inr = (n) => `Rs. ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const created = { emails: [], tenantIds: [] };

async function waitHealthy(ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

const login = async (email, password) => {
  const r = await call('POST', '/auth/login', { body: { email, password } });
  return r.json?.token ? { email, token: r.json.token, user: r.json.user } : null;
};

const provision = async (label) => {
  const email = `ord-${label.toLowerCase()}-${RUN}@example.test`;
  const send = await call('POST', '/auth/otp/send', { body: { email } });
  if (!send.json?.devCode) return null;
  created.emails.push(email);
  const ver = await call('POST', '/auth/otp/verify', { body: { email, code: send.json.devCode } });
  if (!ver.json?.success) return null;
  const su = await call('POST', '/auth/signup-store', { body: { name: `Ord ${label}`, email, password: PW, storeName: `Ord Test ${label} ${RUN}`, category: 'Test', signupTicket: ver.json.signupTicket } });
  if (!su.json?.token) return null;
  created.tenantIds.push(su.json.user.tenantId);
  return { email, token: su.json.token, user: su.json.user, tenantId: su.json.user.tenantId, subdomain: su.json.store.subdomain };
};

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

// Minimal text extraction from a pdfkit document: inflate every stream and decode the
// hex strings that standard-font text is written as.
const pdfText = (buf) => {
  const s = buf.toString('latin1');
  const lines = [];
  const re = /(?<!end)stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    re.lastIndex = end;
    let txt;
    try { txt = zlib.inflateSync(Buffer.from(s.slice(start, end), 'latin1')).toString('latin1'); } catch { continue; }
    for (const ln of txt.split('\n')) {
      if (!/T[jJ]\s*$/.test(ln)) continue;
      let out = '';
      for (const h of ln.matchAll(/<([0-9a-fA-F]+)>/g)) out += Buffer.from(h[1], 'hex').toString('latin1');
      lines.push(out);
    }
  }
  return lines.join('\n');
};

// ----------------------------------------------------------------------------
async function main() {
  log(`Target: ${BASE}`);
  if (!(await waitHealthy())) { log('API not reachable - start it first.'); process.exit(2); }
  const { prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href);
  const { generateInvoicePdf } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'utils', 'invoicePdf.js')).href);
  const gstLib = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'utils', 'gst.js')).href);

  try {
    await run(prisma, generateInvoicePdf, gstLib);
  } finally {
    await cleanup(prisma);
  }
  summary();
}

async function run(prisma, generateInvoicePdf, gstLib) {
  // ---- setup -------------------------------------------------------------
  section('Setup');
  const sa = await login('admin@gojulex.com', SEEDED_PW);
  check('super admin login works (needed to activate throw-away stores)', Boolean(sa));
  const A = await provision('A');
  const B = await provision('B');
  const C = await provision('C');                     // stays DRAFT (never activated)
  check('three throw-away merchants provisioned via OTP flow', Boolean(A && B && C), 'is ALLOW_DEV_OTP=1 set on the target?');
  if (!(sa && A && B && C)) return;
  const aActive = await activate(A, sa);
  const bActive = await activate(B, sa);
  check('stores A and B activated (live)', aActive && bActive);
  if (!(aActive && bActive)) return;

  const regCust = async (label) => {
    const email = `ord-cust-${label}-${RUN}@example.test`;
    created.emails.push(email);
    const r = await call('POST', '/auth/register', { body: { name: `Cust ${label}`, email, password: PW } });
    return r.json?.token ? { email, token: r.json.token, user: r.json.user } : null;
  };
  const cust1 = await regCust('1');
  const cust2 = await regCust('2');
  check('two customer accounts registered', Boolean(cust1 && cust2));

  // ---- products ----------------------------------------------------------
  const mkProduct = async (m, name, price, stock) => {
    const r = await call('POST', '/products', { token: m.token, body: { name: `${name} ${RUN}`, price, stockQuantity: stock, sku: `ORD-${RUN}-${name.replace(/\W/g, '')}` } });
    return r.json?.data?.id;
  };
  const pMain = await mkProduct(A, 'Main', 199.99, 500);
  const pTen = await mkProduct(A, 'Ten', 1000, 5);
  const pOos = await mkProduct(A, 'OutOfStock', 50, 0);
  const pDraft = await mkProduct(A, 'Draft', 50, 10);
  const pGst12 = await mkProduct(A, 'Gst12', 1180, 50);
  const pNoTax = await mkProduct(A, 'NoTax', 500, 50);
  const pDime = await mkProduct(A, 'Dime', 0.1, 100);
  const pConc = await mkProduct(A, 'Conc', 10, 3);
  const pB = await mkProduct(B, 'BProd', 100, 10);
  check('setup: all test products created', [pMain, pTen, pOos, pDraft, pGst12, pNoTax, pDime, pConc, pB].every(Boolean));
  await prisma.product.update({ where: { id: pDraft }, data: { status: false } });          // inactive/draft with stock left
  await prisma.product.update({ where: { id: pGst12 }, data: { chargeTax: true, gstRatePercent: 12 } });
  await prisma.product.update({ where: { id: pNoTax }, data: { chargeTax: false, gstRatePercent: 5 } });
  const stock = async (id) => (await prisma.product.findUnique({ where: { id } }))?.stock;
  const dbOrder = (id) => prisma.order.findUnique({ where: { id }, include: { items: true } });

  const aOrders = [];                                  // every order that exists in store A
  let keySeq = 0;
  const place = async (m, items, extra = {}, { token, email = `ord-buyer-${RUN}@example.test`, track = true } = {}) => {
    const body = {
      customerName: 'Test Buyer', customerEmail: email, customerPhone: '9876543210', tenantId: m.tenantId,
      items, shippingAddress: { street: '1 Test St', city: 'Bengaluru', state: 'Karnataka', zipCode: '560001' },
      paymentMethod: 'Cash on Delivery', checkoutKey: `ord-${RUN}-${++keySeq}-${randomBytes(3).toString('hex')}`, ...extra
    };
    const r = await call('POST', '/orders', { body, token });
    if (r.status === 201 && r.json?.data?.dbId && track && m.tenantId === A.tenantId) aOrders.push(r.json.data.dbId);
    r.body = body;
    return r;
  };
  const item = (id, quantity, more = {}) => ({ id, quantity, ...more });
  const patch0 = (id, status) => call('PATCH', `/orders/${id}/status`, { token: A.token, body: { status } });

  // ---- 1. validation & server-side totals --------------------------------
  section('Checkout: server computes totals from DB prices (tampering)');
  let s0 = await stock(pMain);
  let r = await place(A, [item(pMain, 2, { price: 1, finalPrice: 1, priceAtPurchase: 1, unitPrice: 1, total: 1 })], {
    totalAmount: 1, subtotalAmount: 1, discountAmount: 500, discount: 500, shippingFee: -100, taxAmount: -50,
    paymentStatus: 'PAID', fulfillmentStatus: 'DELIVERED', status: 'DELIVERED', channel: 'POS', userId: 'someone-else', couponCodeApplied: 'FREE100'
  });
  const t1 = r.json?.data;
  check('order with tampered price/total/discount/shipping/tax fields is accepted (extras ignored)', r.status === 201, `status ${r.status} ${r.json?.message}`);
  check('total is 2 x DB price (399.98), not the client total', P(t1?.totalAmount) === P(2 * 199.99), `total ${t1?.totalAmount}`);
  check('subtotal 399.98, discount 0, shipping 0, tax = 3% GST backed out of the inclusive total (11.65), client taxAmount ignored', P(t1?.subtotalAmount) === 39998 && t1?.discountAmount === 0 && t1?.shippingFee === 0 && P(t1?.taxAmount) === 1165, JSON.stringify({ s: t1?.subtotalAmount, d: t1?.discountAmount, f: t1?.shippingFee, t: t1?.taxAmount }));
  check('line price is the DB price 199.99', t1?.items?.[0]?.finalPrice === 199.99, `finalPrice ${t1?.items?.[0]?.finalPrice}`);
  check('client cannot set paymentStatus/fulfillmentStatus/channel', t1?.paymentStatus === 'PENDING' && t1?.fulfillmentStatus === 'PROCESSING' && t1?.channel === 'WEB', JSON.stringify({ p: t1?.paymentStatus, f: t1?.fulfillmentStatus, c: t1?.channel }));
  // WhatsApp storefront option: only the WHATSAPP channel (+ a bounded note) may be claimed by the client
  const rw = await place(A, [item(pMain, 1)], { channel: 'whatsapp', notes: 'x'.repeat(900) });
  check('WhatsApp order is recorded with channel WHATSAPP', rw.status === 201 && rw.json?.data?.channel === 'WHATSAPP', JSON.stringify({ s: rw.status, c: rw.json?.data?.channel }));
  check('order note is capped at 500 chars', (rw.json?.data?.notes || '').length === 500, `len ${(rw.json?.data?.notes || '').length}`);
  s0 -= 1; // the WhatsApp order above consumed one unit; keep the exact-decrement check below valid
  const row1 = t1?.dbId ? await dbOrder(t1.dbId) : null;
  check('persisted row has no client-supplied userId / coupon', row1 && row1.userId === null && row1.couponCodeApplied === null, JSON.stringify(row1 && { u: row1.userId, c: row1.couponCodeApplied }));
  check('stock decremented by exactly the ordered quantity (2)', (await stock(pMain)) === s0 - 2, `stock ${await stock(pMain)} (was ${s0})`);

  section('Checkout: invalid quantities / items / stores');
  s0 = await stock(pMain);
  const badQty = [-1, 0, 101, 1e9, 1e21, 1.5, 0.5, 'abc', '', null, {}, [1, 2], -0.0001];
  const badQtyResults = [];
  for (const q of badQty) {
    const rr = await place(A, [{ id: pMain, quantity: q }]);
    badQtyResults.push([JSON.stringify(q), rr.status]);
  }
  check('negative / zero / huge / fractional / non-numeric quantities are all rejected with 400', badQtyResults.every(([, s]) => s === 400), badQtyResults.filter(([, s]) => s !== 400).map((x) => x.join('=>')).join(' '));
  check('missing quantity is rejected', (await place(A, [{ id: pMain }])).status === 400);
  check('stock untouched by rejected quantities', (await stock(pMain)) === s0, `stock ${await stock(pMain)} (was ${s0})`);
  check('unknown product id -> 400', (await place(A, [item('no-such-product-id', 1)])).status === 400);
  check('missing product id -> 400', (await place(A, [{ quantity: 1 }])).status === 400);
  check('object product id -> 400 (no query-operator injection)', (await place(A, [{ id: { not: '' }, quantity: 1 }])).status === 400);
  check('empty cart -> 400', (await place(A, [])).status === 400);
  check('items not an array -> 400', (await place(A, 'nope')).status === 400);
  check('more than 100 cart lines -> 400', (await place(A, Array.from({ length: 101 }, () => item(pMain, 1)))).status === 400);
  const bStock0 = await stock(pB);
  r = await place(A, [item(pB, 1)]);
  check("another store's product id in store A's order -> 400", r.status === 400, `status ${r.status}`);
  r = await place(A, [item(pMain, 1), item(pB, 1)]);
  check("mixed cart (A product + B product) -> 400 and A stock rolled back", r.status === 400 && (await stock(pMain)) === s0, `status ${r.status} stock ${await stock(pMain)}/${s0}`);
  r = await place(B, [item(pMain, 1)]);
  check("A's product id with tenantId=B -> 400", r.status === 400 && (await stock(pMain)) === s0, `status ${r.status}`);
  check("B's stock untouched by cross-store attempts", (await stock(pB)) === bStock0);
  r = await place({ tenantId: 'no-such-tenant' }, [item(pMain, 1)]);
  check('unknown store id -> 400', r.status === 400, `status ${r.status}`);
  r = await place(C, [item(pMain, 1)]);
  check('draft (un-activated) store does not accept orders -> 400', r.status === 400, `status ${r.status} ${r.json?.message}`);
  r = await place({ tenantId: { not: 'x' } }, [item(pMain, 1)]);
  check('object tenantId is a client error, not a 500', is4xx(r), `status ${r.status}`);
  r = await place(A, [item(pDraft, 1)]);
  check('inactive/draft product (stock left) -> 400', r.status === 400 && (await stock(pDraft)) === 10, `status ${r.status} stock ${await stock(pDraft)}`);
  r = await place(A, [item(pOos, 1)]);
  check('out-of-stock product -> 400/409', r.status === 400 || r.status === 409, `status ${r.status}`);
  check('missing checkoutKey -> 400', (await place(A, [item(pMain, 1)], { checkoutKey: '' })).status === 400);
  check('invalid email -> 400', (await place(A, [item(pMain, 1)], { customerEmail: 'not-an-email' })).status === 400);
  check('invalid phone -> 400', (await place(A, [item(pMain, 1)], { customerPhone: '12' })).status === 400);
  check('missing / bad PIN code -> 400', (await place(A, [item(pMain, 1)], { shippingAddress: { street: 's', city: 'c', state: 'KA', zipCode: '56' } })).status === 400);
  check('online payment method rejected (COD only)', (await place(A, [item(pMain, 1)], { paymentMethod: 'UPI' })).status === 400);
  check('stock untouched by every rejected order', (await stock(pMain)) === s0, `stock ${await stock(pMain)} (was ${s0})`);

  section('Stock: decrement, oversell, atomicity, restore on cancel');
  const tenStock = await stock(pTen);
  r = await place(A, [item(pTen, tenStock + 1)]);
  check(`quantity above stock (${tenStock + 1} > ${tenStock}) -> 409`, r.status === 409, `status ${r.status}`);
  check('stock unchanged after over-stock attempt', (await stock(pTen)) === tenStock);
  r = await place(A, [item(pMain, 1), item(pTen, tenStock + 1)]);
  check('multi-line cart where one line is over stock is atomic (first line not decremented)', r.status === 409 && (await stock(pMain)) === s0, `status ${r.status} main ${await stock(pMain)}/${s0}`);
  r = await place(A, [item(pTen, 3), item(pTen, 3)]);
  check('same product on two lines cannot exceed stock together (3+3 > 5)', r.status === 409 && (await stock(pTen)) === tenStock, `status ${r.status} stock ${await stock(pTen)}`);
  r = await place(A, [item(pTen, tenStock)]);
  check('ordering exactly the remaining stock succeeds', r.status === 201, `status ${r.status}`);
  const exactOrder = r.json?.data;
  check('stock is now 0 (never negative)', (await stock(pTen)) === 0, `stock ${await stock(pTen)}`);
  r = await place(A, [item(pTen, 1)]);
  check('selling out: next order for that product refused', r.status === 409 || r.status === 400, `status ${r.status}`);
  if (exactOrder?.dbId) {
    r = await call('PATCH', `/orders/${exactOrder.dbId}/status`, { token: A.token, body: { status: 'CANCELLED' } });
    check('merchant cancels the order', ok2xx(r) && r.json?.data?.status === 'CANCELLED', `status ${r.status}`);
    check('cancel restores stock (0 -> original)', (await stock(pTen)) === tenStock, `stock ${await stock(pTen)}`);
    r = await call('PATCH', `/orders/${exactOrder.dbId}/status`, { token: A.token, body: { status: 'CANCELLED' } });
    check('cancelling twice does not restore stock twice', (await stock(pTen)) === tenStock, `stock ${await stock(pTen)} (status ${r.status})`);
    r = await place(A, [item(pTen, tenStock)]);
    check('restocked product can be ordered again', r.status === 201, `status ${r.status} ${r.json?.message}`);
  }

  // oversell race: 6 parallel orders for 3 units
  const concBefore = await stock(pConc);
  const race = await Promise.all(Array.from({ length: 6 }, () => place(A, [item(pConc, 1)])));
  const won = race.filter((x) => x.status === 201).length;
  const concAfter = await stock(pConc);
  info(`race statuses: ${race.map((x) => x.status).join(',')}  stock ${concBefore} -> ${concAfter}`);
  check('concurrent orders never oversell (wins == units taken, stock >= 0)', won === concBefore - concAfter && concAfter >= 0 && won <= concBefore, `won ${won}, stock ${concBefore}->${concAfter}`);
  check('concurrent orders: every request got a clean 201/409 (no 5xx)', race.every((x) => x.status === 201 || x.status === 409), race.map((x) => x.status).join(','));

  section('Checkout: idempotency (checkoutKey)');
  s0 = await stock(pMain);
  const idemKey = `idem-${RUN}-${randomBytes(3).toString('hex')}`;
  const first = await place(A, [item(pMain, 1)], { checkoutKey: idemKey }, { email: `ord-idem-${RUN}@example.test` });
  const replay = await place(A, [item(pMain, 5)], { checkoutKey: idemKey }, { email: `ord-idem-${RUN}@example.test` });
  check('replay with the same checkoutKey returns the original order (no second order)', first.status === 201 && replay.status === 200 && replay.json?.data?.dbId === first.json?.data?.dbId && replay.json?.data?.items?.[0]?.quantity === 1, `statuses ${first.status}/${replay.status}`);
  check('replay does not decrement stock again', (await stock(pMain)) === s0 - 1, `stock ${await stock(pMain)} (was ${s0})`);
  const steal = await place(A, [item(pMain, 1)], { checkoutKey: idemKey }, { email: `ord-someone-else-${RUN}@example.test` });
  check('checkoutKey cannot be replayed by another customer to read the order', steal.status === 409, `status ${steal.status}`);

  // ---- 2. coupons --------------------------------------------------------
  section('Coupons: discount maths and rules');
  const mkCoupon = async (m, code, extra) => {
    const rr = await call('POST', '/coupons', { token: m.token, body: { code: `${code}${RUN}`, description: 'ord test', ...extra } });
    return { id: rr.json?.data?.id, code: rr.json?.data?.code, status: rr.status };
  };
  const cPct = await mkCoupon(A, 'PCT10', { discountType: 'PERCENT', discountValue: 10 });
  const cFlat = await mkCoupon(A, 'FLAT50', { discountType: 'FIXED', discountValue: 50 });
  const cMin = await mkCoupon(A, 'MIN500', { discountType: 'PERCENT', discountValue: 20, minOrderAmount: 500 });
  const cCap = await mkCoupon(A, 'CAP30', { discountType: 'PERCENT', discountValue: 50, maxDiscountAmount: 30 });
  const cBig = await mkCoupon(A, 'BIG', { discountType: 'FIXED', discountValue: 100000 });
  const cExp = await mkCoupon(A, 'EXPIRED', { discountType: 'PERCENT', discountValue: 10, expiresAt: '2020-01-01T00:00:00Z' });
  const cOff = await mkCoupon(A, 'OFF', { discountType: 'PERCENT', discountValue: 10, isActive: false });
  const cB = await mkCoupon(B, 'BONLY', { discountType: 'PERCENT', discountValue: 10 });
  check('setup: coupons created', [cPct, cFlat, cMin, cCap, cBig, cExp, cOff, cB].every((c) => c.id), JSON.stringify([cPct, cFlat, cMin, cCap, cBig, cExp, cOff, cB].map((c) => c.status)));
  const usage = async (c) => (await prisma.coupon.findUnique({ where: { id: c.id } }))?.usageCount;

  let u0 = await usage(cPct);
  r = await place(A, [item(pMain, 1)], { couponCode: cPct.code, discountAmount: 9999, totalAmount: 0.01 });
  let d = r.json?.data;
  check('PERCENT 10% on 199.99 -> discount 20.00 (paise-rounded), total 179.99', r.status === 201 && P(d?.discountAmount) === 2000 && P(d?.totalAmount) === 17999, JSON.stringify({ s: r.status, d: d?.discountAmount, t: d?.totalAmount, m: r.json?.message }));
  check('coupon usageCount incremented once', (await usage(cPct)) === u0 + 1, `usage ${await usage(cPct)} (was ${u0})`);
  check('coupon code stored on the order row', (await dbOrder(d?.dbId))?.couponCodeApplied === cPct.code);
  r = await place(A, [item(pMain, 1)], { couponCode: cPct.code.toLowerCase() });
  check('coupon code is case-insensitive', r.status === 201 && P(r.json?.data?.discountAmount) === 2000, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: `  ${cPct.code}  ` });
  check('coupon code is trimmed', r.status === 201, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: cFlat.code });
  d = r.json?.data;
  check('FLAT 50 on 199.99 -> total 149.99', r.status === 201 && P(d?.discountAmount) === 5000 && P(d?.totalAmount) === 14999, JSON.stringify({ d: d?.discountAmount, t: d?.totalAmount }));
  r = await place(A, [item(pMain, 1)], { couponCode: cMin.code });
  check('minimum-order coupon refused below minimum (199.99 < 500)', r.status === 400, `status ${r.status}`);
  r = await place(A, [item(pMain, 3)], { couponCode: cMin.code });
  d = r.json?.data;
  check('min-order coupon on 599.97: 20% = 119.994 -> 119.99, total 479.98', r.status === 201 && P(d?.discountAmount) === 11999 && P(d?.totalAmount) === 47998, JSON.stringify({ d: d?.discountAmount, t: d?.totalAmount }));
  r = await place(A, [item(pMain, 5)], { couponCode: cCap.code });
  d = r.json?.data;
  check('max-discount cap: 50% of 999.95 capped at 30.00, total 969.95', r.status === 201 && P(d?.discountAmount) === 3000 && P(d?.totalAmount) === 96995, JSON.stringify({ d: d?.discountAmount, t: d?.totalAmount }));
  const bigStock = await stock(pMain);
  r = await place(A, [item(pMain, 1)], { couponCode: cBig.code });
  d = r.json?.data;
  check('flat coupon larger than the order: total clamps to 0, never negative', r.status === 201 && d?.totalAmount === 0 && P(d?.discountAmount) === P(d?.subtotalAmount), JSON.stringify({ d: d?.discountAmount, t: d?.totalAmount }));
  const freeOrder = d;
  check('discount + total always reconcile to subtotal (to the paisa)', P(d?.discountAmount) + P(d?.totalAmount) === P(d?.subtotalAmount));
  u0 = await usage(cExp);
  r = await place(A, [item(pMain, 1)], { couponCode: cExp.code });
  check('expired coupon refused', r.status === 400 && (await usage(cExp)) === u0, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: cOff.code });
  check('deactivated coupon refused', r.status === 400, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: cB.code });
  check("another store's coupon cannot be used on store A's order", r.status === 400, `status ${r.status}`);
  r = await place(B, [item(pB, 1)], { couponCode: cPct.code });
  check("store A's coupon cannot be used on store B's order", r.status === 400, `status ${r.status}`);
  r = await place(B, [item(pB, 1)], { couponCode: cB.code });
  check("store B's own coupon works on B's order (10% of 100 = 10, total 90)", r.status === 201 && P(r.json?.data?.discountAmount) === 1000 && P(r.json?.data?.totalAmount) === 9000, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: 'NOSUCHCODE' });
  check('unknown coupon code refused', r.status === 400);
  r = await place(A, [item(pMain, 1)], { couponCode: [cPct.code, cFlat.code] });
  check('stacking: an array of coupon codes is refused', r.status === 400, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: `${cPct.code},${cFlat.code}` });
  check('stacking: comma-joined codes are refused', r.status === 400, `status ${r.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: { code: cPct.code } });
  check('object couponCode is refused', r.status === 400, `status ${r.status}`);
  u0 = await usage(cPct);
  const sBefore = await stock(pTen);
  r = await place(A, [item(pTen, tenStock + 1)], { couponCode: cPct.code });
  check('a failed order (over stock) does not consume a coupon use', r.status === 409 && (await usage(cPct)) === u0 && (await stock(pTen)) === sBefore, `status ${r.status} usage ${await usage(cPct)}/${u0}`);

  // merchant edits that would corrupt maths
  let pr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: 500 } });
  r = await place(A, [item(pMain, 1)], { couponCode: cPct.code });
  d = r.json?.data;
  check('percent edited to 500% (via PUT): order total still >= 0 and discount <= subtotal', r.status === 201 && d?.totalAmount >= 0 && P(d?.discountAmount) <= P(d?.subtotalAmount), JSON.stringify({ put: pr.status, d: d?.discountAmount, t: d?.totalAmount }));
  pr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: -50, discountType: 'FIXED' } });
  r = await place(A, [item(pMain, 1)], { couponCode: cPct.code });
  d = r.json?.data;
  check('negative coupon value (via PUT) cannot raise the total above the subtotal', r.status === 400 || (r.status === 201 && P(d?.totalAmount) <= P(d?.subtotalAmount) && d?.discountAmount >= 0), JSON.stringify({ put: pr.status, s: r.status, d: d?.discountAmount, t: d?.totalAmount }));
  pr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: 'abc' } });
  r = await place(A, [item(pMain, 1)], { couponCode: cPct.code });
  d = r.json?.data;
  check('non-numeric coupon value (via PUT) never yields a NaN/null total', r.status === 400 || (r.status === 201 && Number.isFinite(d?.totalAmount) && Number.isFinite(d?.discountAmount)), JSON.stringify({ put: pr.status, s: r.status, d: d?.discountAmount, t: d?.totalAmount }));
  await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: 10, discountType: 'PERCENT' } });

  // validate preview consistency with what checkout charges
  let v = await call('POST', '/coupons/validate', { body: { code: cPct.code, cartTotal: 199.99, subdomain: A.subdomain } });
  check('coupon preview (validate) matches the checkout discount to the paisa (19.999 -> 20.00)', v.status === 200 && P(v.json?.data?.calculatedDiscount) === 2000, JSON.stringify(v.json?.data));
  v = await call('POST', '/coupons/validate', { body: { code: cPct.code, cartTotal: -1000, subdomain: A.subdomain } });
  check('coupon preview with a negative cart total never returns a negative discount', v.status !== 200 || v.json?.data?.calculatedDiscount >= 0, JSON.stringify(v.json?.data));
  v = await call('POST', '/coupons/validate', { body: { code: cFlat.code, cartTotal: -1000, subdomain: A.subdomain } });
  check('flat coupon preview with a negative cart total never returns a negative discount', v.status !== 200 || v.json?.data?.calculatedDiscount >= 0, JSON.stringify(v.json?.data));
  section('Coupons: PUT validation (same rules as POST)');
  const putBad = {};
  const tryPut = async (label, body) => { const rr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body }); putBad[label] = rr.status; return rr; };
  await tryPut('500pct', { discountValue: 500 });
  await tryPut('neg', { discountValue: -50, discountType: 'FIXED' });
  await tryPut('abc', { discountValue: 'abc' });
  await tryPut('zero', { discountValue: 0 });
  await tryPut('empty', { discountValue: '' });
  await tryPut('null', { discountValue: null });
  await tryPut('obj', { discountValue: { gt: 0 } });
  await tryPut('91pct', { discountValue: 91 });
  await tryPut('inf', { discountValue: 'Infinity' });
  await tryPut('negMin', { minOrderAmount: -5 });
  await tryPut('abcMax', { maxDiscountAmount: 'abc' });
  check('PUT with 500% / negative / non-numeric / 0 / empty / null / object / 91% / Infinity / bad min+max -> all 400', Object.values(putBad).every((x) => x === 400), JSON.stringify(putBad));
  const rowAfterBad = await prisma.coupon.findUnique({ where: { id: cPct.id } });
  check('rejected PUTs changed nothing (still PERCENT 10)', rowAfterBad.discountValue === 10 && rowAfterBad.discountType === 'PERCENT', JSON.stringify({ v: rowAfterBad.discountValue, t: rowAfterBad.discountType }));
  pr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: 90 } });
  check('PUT with exactly 90% is accepted (POST allows it)', pr.status === 200 && pr.json?.data?.discountValue === 90, `status ${pr.status}`);
  pr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: '25' } });
  check('PUT with a numeric string "25" is accepted and stored as a number', pr.status === 200 && pr.json?.data?.discountValue === 25, `status ${pr.status}`);
  pr = await call('PUT', `/coupons/${cFlat.id}`, { token: A.token, body: { discountType: 'PERCENT' } });
  check('switching a FIXED Rs 50 coupon to PERCENT (50% <= 90%) is allowed', pr.status === 200 && pr.json?.data?.discountType === 'PERCENT', `status ${pr.status}`);
  pr = await call('PUT', `/coupons/${cBig.id}`, { token: A.token, body: { discountType: 'PERCENT' } });
  check('switching a FIXED Rs 100000 coupon to PERCENT (100000%) is refused (400)', pr.status === 400, `status ${pr.status}`);
  pr = await call('PUT', `/coupons/${cFlat.id}`, { token: A.token, body: { discountType: 'FIXED', discountValue: 50 } });
  check('type + value can be changed together (back to FIXED 50)', pr.status === 200 && pr.json?.data?.discountType === 'FIXED' && pr.json?.data?.discountValue === 50, `status ${pr.status}`);
  pr = await call('PUT', `/coupons/${cPct.id}`, { token: A.token, body: { discountValue: 10 } });
  check('restore cPct to 10%', pr.status === 200 && pr.json?.data?.discountValue === 10);

  section('Coupons: usage limit (usageLimit) enforced at checkout');
  const badLimits = [];
  for (const bl of [0, -1, 1.5, 'abc', {}, true, [2]]) {
    const rr = await call('POST', '/coupons', { token: A.token, body: { code: `BADLIM${badLimits.length}${RUN}`, description: 'x', discountType: 'FIXED', discountValue: 5, usageLimit: bl } });
    if (rr.status !== 400) badLimits.push(`${JSON.stringify(bl)}=>${rr.status}`);
  }
  check('POST with an invalid usageLimit (0, -1, 1.5, "abc", {}, true, [2]) -> 400', badLimits.length === 0, badLimits.join(' '));
  const cLim = await mkCoupon(A, 'LIM2', { discountType: 'FIXED', discountValue: 10, usageLimit: 2 });
  const cLimRow = await prisma.coupon.findUnique({ where: { id: cLim.id } });
  check('coupon created with usageLimit 2 (response + DB)', cLim.status === 201 && cLimRow?.usageLimit === 2 && cLimRow?.usageCount === 0, `status ${cLim.status} limit ${cLimRow?.usageLimit}`);
  const cNoLim = await prisma.coupon.findUnique({ where: { id: cPct.id } });
  check('a coupon created without usageLimit is unlimited (null)', cNoLim?.usageLimit === null);
  const limOrders = [];
  for (let i = 0; i < 2; i++) { const rr = await place(A, [item(pMain, 1)], { couponCode: cLim.code }); limOrders.push(rr); }
  check('first two redemptions (limit 2) succeed', limOrders.every((x) => x.status === 201 && P(x.json?.data?.discountAmount) === 1000), limOrders.map((x) => x.status).join(','));
  const stockLim0 = await stock(pMain);
  r = await place(A, [item(pMain, 1)], { couponCode: cLim.code });
  check('third redemption refused with 400 (usage limit reached)', r.status === 400 && /usage limit/i.test(r.json?.message || ''), `status ${r.status} ${r.json?.message}`);
  check('refused order consumed no stock and no coupon use (usageCount stays 2)', (await stock(pMain)) === stockLim0 && (await usage(cLim)) === 2, `stock ${await stock(pMain)}/${stockLim0} usage ${await usage(cLim)}`);
  v = await call('POST', '/coupons/validate', { body: { code: cLim.code, cartTotal: 199.99, subdomain: A.subdomain } });
  check('coupon preview (validate) also reports the exhausted limit (400)', v.status === 400 && /usage limit/i.test(v.json?.message || ''), `status ${v.status} ${v.json?.message}`);
  r = await place(A, [item(pMain, 1)]);
  check('orders without the coupon are unaffected by the exhausted limit', r.status === 201);
  r = await patch0(limOrders[0].json?.data?.dbId, 'CANCELLED');
  check('cancelling one of the two redeeming orders frees a use (usageCount 2 -> 1)', ok2xx(r) && (await usage(cLim)) === 1, `status ${r.status} usage ${await usage(cLim)}`);
  r = await place(A, [item(pMain, 1)], { couponCode: cLim.code });
  check('the freed use can be redeemed again (201, usageCount back to 2)', r.status === 201 && (await usage(cLim)) === 2, `status ${r.status} usage ${await usage(cLim)}`);
  r = await place(A, [item(pMain, 1)], { couponCode: cLim.code });
  check('and the limit then blocks again', r.status === 400);
  pr = await call('PUT', `/coupons/${cLim.id}`, { token: A.token, body: { usageLimit: 3 } });
  check('PUT raises usageLimit to 3', pr.status === 200 && pr.json?.data?.usageLimit === 3, `status ${pr.status}`);
  r = await place(A, [item(pMain, 1)], { couponCode: cLim.code });
  check('raised limit allows one more redemption', r.status === 201 && (await usage(cLim)) === 3, `status ${r.status}`);
  const badPutLimits = [];
  for (const bl of [0, -2, 'x', 2.5]) {
    const rr = await call('PUT', `/coupons/${cLim.id}`, { token: A.token, body: { usageLimit: bl } });
    if (rr.status !== 400) badPutLimits.push(`PUT ${JSON.stringify(bl)}=>${rr.status}`);
  }
  check('PUT with an invalid usageLimit (0, -2, "x", 2.5) -> 400 and the limit is unchanged', badPutLimits.length === 0 && (await prisma.coupon.findUnique({ where: { id: cLim.id } })).usageLimit === 3, badPutLimits.join(' '));
  pr = await call('PUT', `/coupons/${cLim.id}`, { token: A.token, body: { usageLimit: null } });
  r = await place(A, [item(pMain, 1)], { couponCode: cLim.code });
  check('PUT usageLimit null = unlimited: further redemptions work', pr.status === 200 && pr.json?.data?.usageLimit === null && r.status === 201, `put ${pr.status} order ${r.status}`);
  // race: limit 1, 4 parallel orders -> exactly one wins
  const cRace = await mkCoupon(A, 'RACE1', { discountType: 'FIXED', discountValue: 5, usageLimit: 1 });
  const raceC = await Promise.all(Array.from({ length: 4 }, () => place(A, [item(pMain, 1)], { couponCode: cRace.code })));
  info(`coupon race statuses: ${raceC.map((x) => x.status).join(',')}`);
  check('usage limit 1 with 4 parallel orders: exactly one wins, usageCount == 1, no 5xx', raceC.filter((x) => x.status === 201).length === 1 && raceC.every((x) => x.status === 201 || x.status === 400) && (await usage(cRace)) === 1, `usage ${await usage(cRace)}`);

  section('Coupon usage is restored once when the order is cancelled');
  u0 = await usage(cFlat);
  r = await place(A, [item(pMain, 1)], { couponCode: cFlat.code });
  const cancelCo = r.json?.data;
  check('redeeming the coupon: usageCount +1', (await usage(cFlat)) === u0 + 1);
  r = await patch0(cancelCo?.dbId, 'CANCELLED');
  check('cancel decrements the coupon usageCount back', ok2xx(r) && (await usage(cFlat)) === u0, `usage ${await usage(cFlat)} (was ${u0})`);
  r = await patch0(cancelCo?.dbId, 'CANCELLED');
  check('cancelling again does NOT decrement a second time', (await usage(cFlat)) === u0, `usage ${await usage(cFlat)} (was ${u0})`);
  r = await patch0(cancelCo?.dbId, 'PROCESSING');
  check('a cancelled order cannot be reopened (so a use cannot be re-claimed for free)', r.status === 409 && (await usage(cFlat)) === u0);
  const uPlain = await usage(cFlat);
  const plainO = await place(A, [item(pMain, 1)]);
  await patch0(plainO.json?.data?.dbId, 'CANCELLED');
  check('cancelling an order WITHOUT a coupon leaves coupon counts alone', (await usage(cFlat)) === uPlain);
  const coFloor = await place(A, [item(pMain, 1)], { couponCode: cFlat.code });
  await prisma.coupon.update({ where: { id: cFlat.id }, data: { usageCount: 0 } });
  r = await patch0(coFloor.json?.data?.dbId, 'CANCELLED');
  check('usageCount never goes below 0 (already 0 when the order is cancelled)', ok2xx(r) && (await usage(cFlat)) === 0, `usage ${await usage(cFlat)}`);

  // ---- 3. money maths & GST ----------------------------------------------
  section('Money maths: rounding to the paisa');
  r = await place(A, [item(pDime, 3)]);
  check('3 x Rs 0.10 = exactly 0.30 (no float drift 0.30000000000000004)', r.status === 201 && r.json?.data?.totalAmount === 0.3 && r.json?.data?.subtotalAmount === 0.3, `total ${r.json?.data?.totalAmount}`);
  r = await place(A, Array.from({ length: 30 }, () => item(pMain, 1)));
  const bigOrder = r.json?.data;
  check('30 lines x 199.99 = 5999.70 exactly (sum in integer paise, no drift)', r.status === 201 && bigOrder?.totalAmount === 5999.7 && bigOrder?.subtotalAmount === 5999.7, `total ${bigOrder?.totalAmount}`);
  r = await place(A, [item(pDime, 90), item(pMain, 7), item(pNoTax, 2)]);
  const mixed = r.json?.data;
  const expectPaise = 90 * 10 + 7 * 19999 + 2 * 50000;
  check('multi-product order total equals the sum of DB price x qty in paise', r.status === 201 && P(mixed?.totalAmount) === expectPaise, `total ${mixed?.totalAmount} expected ${expectPaise / 100}`);
  check('order total equals sum of its line items (finalPrice x quantity) - discount', mixed && P(mixed.items.reduce((s, i) => s + P(i.finalPrice) * i.quantity, 0) / 100) === P(mixed.totalAmount + mixed.discountAmount));

  section('GST: tax-inclusive pricing snapshot');
  r = await place(A, [item(pGst12, 2), item(pNoTax, 1)]);
  const gstOrder = r.json?.data;
  const gstRow = gstOrder?.dbId ? await dbOrder(gstOrder.dbId) : null;
  const l12 = gstRow?.items.find((i) => i.productId === pGst12);
  const l0 = gstRow?.items.find((i) => i.productId === pNoTax);
  check('taxable line snapshots the product GST rate (12%)', l12?.gstPercent === 12, `gst ${l12?.gstPercent}`);
  check('non-taxable product (chargeTax=false) snapshots 0% GST (not its stored 5%)', l0?.gstPercent === 0, `gst ${l0?.gstPercent}`);
  check('prices are tax-inclusive: total = subtotal - discount stays 2860.00 (tax NOT added on top); taxAmount = GST backed out of the 12% line only (2360 x 12/112 = 252.86)', P(gstOrder?.totalAmount) === 286000 && P(gstOrder?.taxAmount) === 25286, `total ${gstOrder?.totalAmount} tax ${gstOrder?.taxAmount}`);
  await prisma.product.update({ where: { id: pGst12 }, data: { price: 1, gstRatePercent: 18 } });
  const gstAfter = await call('GET', `/orders/${gstOrder?.dbId}`, { token: A.token });
  check('later product price / GST edits do not change an existing order (price+GST snapshot)', gstAfter.json?.data?.items?.find((i) => i.id === pGst12)?.finalPrice === 1180 && P(gstAfter.json?.data?.totalAmount) === 286000 && (await dbOrder(gstOrder?.dbId)).items.find((i) => i.productId === pGst12).gstPercent === 12);
  // ---- GST split ----------------------------------------------------------
  section('GST split: per-rate breakdown, CGST+SGST (intra-state) / IGST (inter-state)');
  const pR5 = await mkProduct(A, 'Rate5', 101, 200);
  const pR12 = await mkProduct(A, 'Rate12', 1180, 200);
  const pR18 = await mkProduct(A, 'Rate18', 118, 200);
  await prisma.product.update({ where: { id: pR5 }, data: { chargeTax: true, gstRatePercent: 5 } });
  await prisma.product.update({ where: { id: pR12 }, data: { chargeTax: true, gstRatePercent: 12 } });
  await prisma.product.update({ where: { id: pR18 }, data: { chargeTax: true, gstRatePercent: 18 } });
  const mixedCart = () => [item(pR5, 1), item(pR12, 2), item(pR18, 3)];     // gross 101.00 + 2360.00 + 354.00 = 2815.00
  const shipTo = (state) => ({ shippingAddress: { street: '1 Test St', city: 'Somewhere', state, zipCode: '560001' } });
  const setSeller = (state) => prisma.tenant.update({ where: { id: A.tenantId }, data: { state } });
  const row = (bd, rate) => bd?.byRate?.find((x) => x.rate === rate);
  const sumP = (arr) => arr.reduce((a, b) => a + P(b), 0);
  const gstO = {};

  // expected, hand-computed in integer paise: 5% of 10100 -> 481, 12% of 236000 -> 25286, 18% of 35400 -> 5400 (total 31167)
  await setSeller(null);
  r = await place(A, mixedCart(), shipTo('Karnataka'));
  gstO.unknown = r.json?.data;
  let bd = gstO.unknown?.taxBreakdown;
  check('seller state unknown: order still placed, total payable unchanged (2815.00), taxAmount = included GST 311.67', r.status === 201 && P(gstO.unknown?.totalAmount) === 281500 && P(gstO.unknown?.taxAmount) === 31167 && P(bd?.totalTax) === 31167, JSON.stringify({ s: r.status, t: gstO.unknown?.totalAmount, tax: gstO.unknown?.taxAmount }));
  check('seller state unknown: NO split is guessed (supplyType UNKNOWN, cgst/sgst/igst null on totals and rows) + a note', bd?.supplyType === 'UNKNOWN' && bd.cgst === null && bd.sgst === null && bd.igst === null && bd.byRate.every((x) => x.cgst === null && x.sgst === null && x.igst === null) && /GST included/.test(bd.note || ''), JSON.stringify(bd));
  check('per-rate rows: 5% -> 4.81, 12% -> 252.86, 18% -> 54.00 (rounded to the paise per line, summed per rate)', P(row(bd, 5)?.tax) === 481 && P(row(bd, 12)?.tax) === 25286 && P(row(bd, 18)?.tax) === 5400 && bd?.byRate?.length === 3, JSON.stringify(bd?.byRate));
  check('per-rate rows: taxable + tax == gross for every rate, and the gross rows sum to the payable total', bd?.byRate?.every((x) => P(x.taxableValue) + P(x.tax) === P(x.grossValue)) && sumP(bd.byRate.map((x) => x.grossValue)) === 281500, JSON.stringify(bd?.byRate));

  await setSeller('Karnataka');
  r = await place(A, mixedCart(), shipTo('Karnataka'));
  gstO.intra = r.json?.data;
  bd = gstO.intra?.taxBreakdown;
  check('intra-state (seller Karnataka -> buyer Karnataka): INTRA, total payable unchanged 2815.00, taxAmount 311.67', r.status === 201 && bd?.supplyType === 'INTRA' && P(gstO.intra?.totalAmount) === 281500 && P(gstO.intra?.taxAmount) === 31167, JSON.stringify({ s: r.status, st: bd?.supplyType, t: gstO.intra?.totalAmount }));
  check('intra-state: CGST 155.84 + SGST 155.83 == tax 311.67 to the paise, IGST null', P(bd?.cgst) === 15584 && P(bd?.sgst) === 15583 && P(bd?.cgst) + P(bd?.sgst) === P(bd?.totalTax) && bd?.igst === null, JSON.stringify({ c: bd?.cgst, s: bd?.sgst, t: bd?.totalTax, i: bd?.igst }));
  check('intra-state rows: odd paise goes to CGST (5%: 2.41/2.40; 12%: 126.43/126.43; 18%: 27.00/27.00), each row CGST+SGST == row tax', P(row(bd, 5)?.cgst) === 241 && P(row(bd, 5)?.sgst) === 240 && P(row(bd, 12)?.cgst) === 12643 && P(row(bd, 12)?.sgst) === 12643 && P(row(bd, 18)?.cgst) === 2700 && P(row(bd, 18)?.sgst) === 2700 && bd.byRate.every((x) => P(x.cgst) + P(x.sgst) === P(x.tax) && x.igst === null), JSON.stringify(bd?.byRate));
  check('intra-state: totals are the sum of the per-rate rows', sumP(bd.byRate.map((x) => x.cgst)) === P(bd.cgst) && sumP(bd.byRate.map((x) => x.sgst)) === P(bd.sgst) && sumP(bd.byRate.map((x) => x.tax)) === P(bd.totalTax));
  check('breakdown labels the seller state and place of supply', bd?.sellerState === 'Karnataka' && bd?.placeOfSupply === 'Karnataka', JSON.stringify({ s: bd?.sellerState, p: bd?.placeOfSupply }));

  r = await place(A, mixedCart(), shipTo('Tamil Nadu'));
  gstO.inter = r.json?.data;
  bd = gstO.inter?.taxBreakdown;
  check('inter-state (seller Karnataka -> buyer Tamil Nadu): INTER, IGST 311.67 == whole tax, CGST/SGST null, total unchanged', r.status === 201 && bd?.supplyType === 'INTER' && P(bd?.igst) === 31167 && bd?.cgst === null && bd?.sgst === null && P(gstO.inter?.totalAmount) === 281500, JSON.stringify(bd));
  check('inter-state rows: IGST equals each row tax (4.81 / 252.86 / 54.00)', bd?.byRate?.every((x) => P(x.igst) === P(x.tax) && x.cgst === null && x.sgst === null) && P(row(bd, 5)?.igst) === 481 && P(row(bd, 12)?.igst) === 25286 && P(row(bd, 18)?.igst) === 5400);

  // state normalisation: case / spaces / abbreviations / spelling variants
  const stateCases = [
    ['KA ', 'karnataka', 'INTRA'], ['  karnataka', 'KA', 'INTRA'], ['Tamil Nadu', 'TN', 'INTRA'], ['tamilnadu', 'Tamil  Nadu', 'INTRA'],
    ['Orissa', 'Odisha', 'INTRA'], ['NCT of Delhi', 'delhi', 'INTRA'], ['Karnataka', 'Kerala', 'INTER'], ['TN', 'Karnataka', 'INTER'], ['Delhi', 'Haryana', 'INTER']
  ];
  const stateResults = [];
  for (const [seller, buyer, want] of stateCases) {
    await setSeller(seller);
    const rr = await place(A, [item(pR5, 1)], shipTo(buyer));
    const got = rr.json?.data?.taxBreakdown?.supplyType;
    if (rr.status !== 201 || got !== want) stateResults.push(`${seller}|${buyer}: want ${want} got ${got} (${rr.status})`);
  }
  check('state matching ignores case/spacing and understands abbreviations + aliases (KA, TN, Orissa, NCT of Delhi ...)', stateResults.length === 0, stateResults.join(' ; '));
  await setSeller('Karnataka');
  r = await place(A, [item(pR5, 1)], shipTo('Atlantis'));
  check('an unrecognisable buyer state is never guessed: supplyType UNKNOWN, no CGST/SGST/IGST', r.status === 201 && r.json?.data?.taxBreakdown?.supplyType === 'UNKNOWN' && r.json.data.taxBreakdown.igst === null && r.json.data.taxBreakdown.cgst === null, JSON.stringify(r.json?.data?.taxBreakdown?.supplyType));
  r = await place(A, [item(pR5, 1)], shipTo('Karnataka'));
  check('single 5% line Rs 101.00: tax 4.81 -> CGST 2.41 (gets the odd paise), SGST 2.40', P(r.json?.data?.taxBreakdown?.cgst) === 241 && P(r.json?.data?.taxBreakdown?.sgst) === 240 && P(r.json?.data?.taxAmount) === 481, JSON.stringify(r.json?.data?.taxBreakdown));

  // GSTIN fallback: seller state comes from the GSTIN state code when Tenant.state is empty
  await setSeller(null);
  let gc = await call('PUT', '/merchant/invoice-config', { token: A.token, body: { storeGstin: '33ABCDE1234F1Z5' } });
  r = await place(A, [item(pR5, 1)], shipTo('Tamil Nadu'));
  const viaGstinIntra = r.json?.data?.taxBreakdown?.supplyType;
  r = await place(A, [item(pR5, 1)], shipTo('Karnataka'));
  const viaGstinInter = r.json?.data?.taxBreakdown?.supplyType;
  check('Tenant.state empty -> seller state read from the GSTIN (33 = Tamil Nadu): TN buyer INTRA, Karnataka buyer INTER', ok2xx(gc) && viaGstinIntra === 'INTRA' && viaGstinInter === 'INTER', `cfg ${gc.status} ${viaGstinIntra}/${viaGstinInter}`);
  await setSeller('Karnataka');
  r = await place(A, [item(pR5, 1)], shipTo('Karnataka'));
  check('Tenant.state wins over the GSTIN code (Karnataka vs GSTIN 33): Karnataka buyer INTRA', r.json?.data?.taxBreakdown?.supplyType === 'INTRA');
  gc = await call('PUT', '/merchant/invoice-config', { token: A.token, body: { storeGstin: '' } });

  // discount apportionment: FIXED 100 on the mixed cart. Shares (paise) = largest remainder of 10000 x line / 281500:
  // 359 / 8384 / 1257 (sum 10000); nets 9741 / 227616 / 34143; tax 464 / 24387 / 5208 = 30059
  const cDisc = await mkCoupon(A, 'DISC100', { discountType: 'FIXED', discountValue: 100 });
  r = await place(A, mixedCart(), { ...shipTo('Karnataka'), couponCode: cDisc.code });
  gstO.disc = r.json?.data;
  bd = gstO.disc?.taxBreakdown;
  check('with a Rs 100 discount: total 2715.00 (unchanged by tax), taxAmount 300.59', r.status === 201 && P(gstO.disc?.totalAmount) === 271500 && P(gstO.disc?.discountAmount) === 10000 && P(gstO.disc?.taxAmount) === 30059, JSON.stringify({ t: gstO.disc?.totalAmount, tax: gstO.disc?.taxAmount }));
  check('discount is apportioned to the lines BEFORE tax: rows 4.64 / 243.87 / 52.08, gross rows 97.41 / 2276.16 / 341.43 (sum == total payable)', P(row(bd, 5)?.tax) === 464 && P(row(bd, 12)?.tax) === 24387 && P(row(bd, 18)?.tax) === 5208 && P(row(bd, 5)?.grossValue) === 9741 && P(row(bd, 12)?.grossValue) === 227616 && P(row(bd, 18)?.grossValue) === 34143 && sumP(bd.byRate.map((x) => x.grossValue)) === 271500, JSON.stringify(bd?.byRate));
  check('discounted order: CGST 150.30 + SGST 150.29 == tax 300.59; taxable value 2414.41', P(bd?.cgst) === 15030 && P(bd?.sgst) === 15029 && P(bd?.cgst) + P(bd?.sgst) === P(bd?.totalTax) && P(bd?.taxableValue) === 241441, JSON.stringify({ c: bd?.cgst, s: bd?.sgst, t: bd?.totalTax, tv: bd?.taxableValue }));

  // pure-function properties (largest-remainder apportionment, determinism, exactness) over many random carts
  let seed = 20240607;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const rates = [0, 3, 5, 12, 18, 28];
  const propFails = [];
  for (let t = 0; t < 400; t++) {
    const lines = Array.from({ length: 1 + rnd(6) }, () => ({ quantity: 1 + rnd(5), priceAtPurchase: (1 + rnd(250000)) / 100, gstPercent: rates[rnd(rates.length)] }));
    const gross = lines.reduce((s, l) => s + Math.round(l.priceAtPurchase * 100) * l.quantity, 0);
    const disc = rnd(3) === 0 ? 0 : rnd(gross + 1);
    const sellerSt = gstLib.resolveState(['Karnataka', 'Tamil Nadu', 'Delhi', null][rnd(4)]);
    const sellerArg = sellerSt.code ? sellerSt : null;
    const buyer = ['Karnataka', 'TN', 'delhi', 'Kerala'][rnd(4)];
    const b1 = gstLib.computeGstBreakdown({ items: lines, discountPaise: disc, sellerState: sellerArg, buyerState: buyer });
    const b2 = gstLib.computeGstBreakdown({ items: lines, discountPaise: disc, sellerState: sellerArg, buyerState: buyer });
    const problems = [];
    if (JSON.stringify(b1) !== JSON.stringify(b2)) problems.push('not deterministic');
    if (sumP(b1.byRate.map((x) => x.grossValue)) !== gross - disc) problems.push(`gross rows ${sumP(b1.byRate.map((x) => x.grossValue))} != ${gross - disc}`);
    if (sumP(b1.byRate.map((x) => x.tax)) !== P(b1.totalTax)) problems.push('rows do not sum to totalTax');
    if (b1.byRate.some((x) => P(x.taxableValue) + P(x.tax) !== P(x.grossValue) || P(x.tax) < 0)) problems.push('taxable+tax != gross');
    if (b1.supplyType === 'INTRA' && (P(b1.cgst) + P(b1.sgst) !== P(b1.totalTax) || b1.byRate.some((x) => P(x.cgst) + P(x.sgst) !== P(x.tax) || P(x.cgst) - P(x.sgst) < 0 || P(x.cgst) - P(x.sgst) > 1))) problems.push('CGST/SGST not exact or odd paise not to CGST');
    if (b1.supplyType === 'INTER' && (P(b1.igst) !== P(b1.totalTax) || b1.cgst !== null || b1.sgst !== null)) problems.push('IGST != tax');
    if (b1.supplyType === 'UNKNOWN' && (b1.cgst !== null || b1.sgst !== null || b1.igst !== null)) problems.push('split invented');
    if (problems.length) propFails.push(`#${t}: ${problems.join(', ')}`);
  }
  check('400 random carts (mixed rates, random discounts, intra/inter/unknown): every invariant holds to the paise', propFails.length === 0, propFails.slice(0, 3).join(' | '));
  const tie = gstLib.computeGstBreakdown({ items: [{ quantity: 1, priceAtPurchase: 100, gstPercent: 5 }, { quantity: 1, priceAtPurchase: 100, gstPercent: 12 }, { quantity: 1, priceAtPurchase: 100, gstPercent: 18 }], discountPaise: 1000, sellerState: null, buyerState: 'Karnataka' });
  check('equal lines + indivisible discount (10.00 over 3 x 100.00): the extra paise goes to the FIRST line deterministically (shares 3.34 / 3.33 / 3.33)', [4.6, 10.36, 14.75].every((v, i) => P(tie.byRate[i].tax) === Math.round(v * 100)) && P(tie.byRate[0].grossValue) === 9666 && P(tie.byRate[1].grossValue) === 9667 && P(tie.byRate[2].grossValue) === 9667, JSON.stringify(tie.byRate));

  // snapshot: later seller-state changes do not rewrite an existing order split
  const intraRow = await dbOrder(gstO.intra.dbId);
  await setSeller('Kerala');
  const intraAgain = await call('GET', `/orders/${gstO.intra.dbId}`, { token: A.token });
  check('the GST split is persisted at checkout (taxBreakdownJson) and exposed on GET /orders/:id', ok2xx(intraAgain) && intraAgain.json?.data?.taxBreakdown?.supplyType === 'INTRA' && P(intraRow?.taxAmount) === 31167 && JSON.parse(intraRow?.taxBreakdownJson || '{}').supplyType === 'INTRA', `status ${intraAgain.status}`);
  check('changing the seller state later does NOT rewrite the stored split of an existing order', P(intraAgain.json?.data?.taxBreakdown?.cgst) === 15584);
  await setSeller('Karnataka');
  check('order tax is part of the total, never on top: totalAmount == subtotal - discount + shipping on every GST order', [gstO.unknown, gstO.intra, gstO.inter, gstO.disc].every((o) => o && P(o.totalAmount) === P(o.subtotalAmount) - P(o.discountAmount) + P(o.shippingFee)));

  // ---- 4. status workflow -------------------------------------------------
  section('Order status workflow & authorization');
  r = await place(A, [item(pMain, 1)], {}, { token: cust1.token, email: cust1.email });
  const wf = r.json?.data;
  check('customer (logged in) places an order', r.status === 201 && wf?.dbId, `status ${r.status}`);
  const wfId = wf?.dbId;
  const patch = (tok, id, body) => call('PATCH', `/orders/${id}/status`, { token: tok, body });
  r = await patch(undefined, wfId, { status: 'SHIPPED' });
  check('anonymous cannot change status -> 401', r.status === 401, `status ${r.status}`);
  r = await patch(cust1.token, wfId, { status: 'CANCELLED' });
  check('the customer who owns the order cannot change status -> 403', r.status === 403, `status ${r.status}`);
  r = await patch(cust2.token, wfId, { status: 'SHIPPED' });
  check('another customer cannot change status -> 403', r.status === 403, `status ${r.status}`);
  r = await patch(B.token, wfId, { status: 'SHIPPED' });
  check("another store's merchant cannot change status -> 403", r.status === 403, `status ${r.status}`);
  check('order status unchanged by all unauthorized attempts', (await dbOrder(wfId)).fulfillmentStatus === 'PROCESSING');
  const badStatuses = [];
  for (const bad of ['BOGUS', 'shipped', 'Cancelled', 'DELIVERED ', ['SHIPPED'], { a: 1 }, 123]) {
    r = await patch(A.token, wfId, { status: bad });
    if (r.status !== 400) badStatuses.push(`${JSON.stringify(bad)}=>${r.status}`);
  }
  check('invalid status values (wrong case, arrays, objects, numbers, unknown) rejected with 400', badStatuses.length === 0 && (await dbOrder(wfId)).fulfillmentStatus === 'PROCESSING', badStatuses.join(' '));
  r = await patch(A.token, wfId, { trackingNumber: 'TRK-1', notes: 'packed' });
  check('tracking number / notes can be saved without a status change', ok2xx(r) && r.json?.data?.trackingNumber === 'TRK-1' && r.json?.data?.status === 'PROCESSING', `status ${r.status}`);
  r = await call('PATCH', `/orders/${wfId}/collect-cod`, { token: A.token, body: {} });
  check('COD cannot be collected before delivery -> 409', r.status === 409, `status ${r.status}`);
  r = await patch(A.token, wfId, { status: 'SHIPPED', trackingNumber: 'TRK-2' });
  check('owner: PROCESSING -> SHIPPED', ok2xx(r) && r.json?.data?.status === 'SHIPPED' && r.json?.data?.trackingNumber === 'TRK-2', `status ${r.status}`);
  r = await patch(A.token, wfId, { status: 'SHIPPED' });
  check('owner: repeating the same status is accepted (idempotent)', ok2xx(r), `status ${r.status}`);
  r = await patch(A.token, wfId, { status: 'DELIVERED' });
  check('owner: SHIPPED -> DELIVERED', ok2xx(r) && r.json?.data?.status === 'DELIVERED', `status ${r.status}`);
  r = await patch(A.token, wfId, { status: 'PROCESSING' });
  check('invalid transition DELIVERED -> PROCESSING is rejected (409)', r.status === 409, `status ${r.status}`);
  r = await patch(A.token, wfId, { status: 'SHIPPED' });
  check('invalid transition DELIVERED -> SHIPPED is rejected (409)', r.status === 409, `status ${r.status}`);
  r = await patch(A.token, wfId, { status: 'CANCELLED' });
  check('delivered order cannot be cancelled (409)', r.status === 409, `status ${r.status}`);
  check('status still DELIVERED after the rejected transitions', (await dbOrder(wfId)).fulfillmentStatus === 'DELIVERED');
  r = await call('PATCH', `/orders/${wfId}/collect-cod`, { token: cust1.token, body: {} });
  check('customer cannot record cash collection -> 403', r.status === 403, `status ${r.status}`);
  r = await call('PATCH', `/orders/${wfId}/collect-cod`, { token: B.token, body: {} });
  check("other store's merchant cannot record cash collection -> 403", r.status === 403, `status ${r.status}`);
  r = await call('PATCH', `/orders/${wfId}/collect-cod`, { token: A.token, body: {} });
  check('owner records COD collection -> PAID', ok2xx(r) && r.json?.data?.paymentStatus === 'PAID', `status ${r.status}`);
  r = await call('PATCH', `/orders/${wfId}/collect-cod`, { token: A.token, body: {} });
  check('collecting twice is refused (409)', r.status === 409, `status ${r.status}`);
  r = await patch(A.token, 'no-such-order', { status: 'SHIPPED' });
  check('unknown order id -> 404', r.status === 404, `status ${r.status}`);
  r = await call('DELETE', `/orders/${wfId}`, { token: A.token });
  check('orders cannot be deleted (financial record) -> 405', r.status === 405, `status ${r.status}`);
  r = await call('DELETE', `/orders/${wfId}`, { token: cust1.token });
  check('customer cannot delete order -> 403', r.status === 403, `status ${r.status}`);

  // cancel path
  const mc = await stock(pMain);
  r = await place(A, [item(pMain, 4)]);
  const cOrder = r.json?.data;
  check('stock -4 after ordering 4', (await stock(pMain)) === mc - 4);
  r = await patch(A.token, cOrder?.dbId, { status: 'CANCELLED', notes: 'customer asked' });
  check('owner cancels a PROCESSING order', ok2xx(r) && r.json?.data?.status === 'CANCELLED');
  check('stock +4 restored on cancel', (await stock(pMain)) === mc, `stock ${await stock(pMain)} (was ${mc})`);
  r = await patch(A.token, cOrder?.dbId, { status: 'PROCESSING' });
  check('cancelled order cannot be reopened (409)', r.status === 409, `status ${r.status}`);
  r = await patch(A.token, cOrder?.dbId, { status: 'SHIPPED' });
  check('cancelled order cannot be shipped (409)', r.status === 409, `status ${r.status}`);
  check('stock not re-touched by rejected transitions', (await stock(pMain)) === mc);

  // ---- 5. listing & lookup -------------------------------------------------
  section('Order listing & lookup: tenant scoping, no leaks');
  const bOrderRes = await place(B, [item(pB, 1)], {}, { email: `ord-bbuyer-${RUN}@example.test` });
  const bOrderId = bOrderRes.json?.data?.dbId;
  const listA = await call('GET', '/orders', { token: A.token });
  const listB = await call('GET', '/orders', { token: B.token });
  const aIds = new Set((listA.json?.data || []).map((o) => o.dbId));
  check("A's order list is exactly A's orders (none missing, none foreign)", ok2xx(listA) && aIds.size === aOrders.length && aOrders.every((id) => aIds.has(id)) && (listA.json?.data || []).every((o) => o.tenantId === A.tenantId), `listed ${aIds.size}, created ${aOrders.length}`);
  check("B's order list contains only B's order(s)", ok2xx(listB) && (listB.json?.data || []).length >= 1 && (listB.json.data).every((o) => o.tenantId === B.tenantId && !aIds.has(o.dbId)), `count ${listB.json?.count}`);
  r = await call('GET', `/orders?tenantId=${A.tenantId}`, { token: B.token });
  check("B cannot list A's orders via ?tenantId", r.status === 403, `status ${r.status}`);
  r = await call('GET', '/orders?status=CANCELLED', { token: A.token });
  check('status filter returns only CANCELLED orders', ok2xx(r) && r.json.data.length >= 2 && r.json.data.every((o) => o.status === 'CANCELLED'));
  r = await call('GET', `/orders?search=${encodeURIComponent(cust1.email)}`, { token: A.token });
  check('search by customer email finds only that customer', ok2xx(r) && r.json.data.length >= 1 && r.json.data.every((o) => o.customerEmail === cust1.email));
  r = await call('GET', '/orders', { token: cust1.token });
  check('a customer cannot use the merchant order list (403)', r.status === 403, `status ${r.status}`);
  r = await call('GET', '/orders');
  check('anonymous order list -> 401', r.status === 401);
  r = await call('GET', `/orders/${wfId}`);
  check('anonymous cannot look up an order by id -> 401', r.status === 401);
  r = await call('GET', `/orders/${wf?.orderNumber}`);
  check('anonymous cannot look up an order by order number -> 401', r.status === 401);
  r = await call('GET', `/orders/${wfId}`, { token: cust1.token });
  check('order owner (customer) can read own order', ok2xx(r) && r.json?.data?.customerEmail === cust1.email, `status ${r.status}`);
  r = await call('GET', `/orders/${wfId}`, { token: cust2.token });
  check("another customer cannot read the order -> 403", r.status === 403, `status ${r.status}`);
  r = await call('GET', `/orders/${wfId}`, { token: B.token });
  check("another store's merchant cannot read the order -> 403", r.status === 403, `status ${r.status}`);
  r = await call('GET', `/orders/${bOrderId}`, { token: A.token });
  check("A cannot read B's order -> 403", r.status === 403, `status ${r.status}`);
  r = await call('GET', `/orders/user/${encodeURIComponent(cust1.email)}`, { token: cust1.token });
  check("customer's own order history lists only their orders", ok2xx(r) && r.json.data.length >= 1 && r.json.data.every((o) => o.customerEmail === cust1.email));
  r = await call('GET', `/orders/user/${encodeURIComponent(cust1.email)}`, { token: cust2.token });
  check("another customer cannot read someone's order history -> 403", r.status === 403, `status ${r.status}`);
  r = await call('GET', `/orders/user/${encodeURIComponent(cust1.email)}`, { token: A.token });
  check("a merchant cannot read a customer's cross-store order history -> 403", r.status === 403, `status ${r.status}`);
  const guestEmail = `ord-guest-${RUN}@example.test`;
  const guest = await place(A, [item(pMain, 1)], {}, { email: guestEmail });
  r = await call('GET', `/orders/user/${encodeURIComponent(guestEmail)}`, { token: cust1.token });
  check('a guest order (no account) is not readable by other customers', r.status === 403 || !(r.json?.data || []).some((o) => o.dbId === guest.json?.data?.dbId));
  check('order-creation response exposes no password/tenant-internal data', guest.json && !/passwordHash|themeConfig|ownerPhone|planTier/.test(JSON.stringify(guest.json)));

  // ---- 6. invoices ----------------------------------------------------------
  section('Invoices: render endpoint & numbering');
  const render = (tok, id) => call('GET', `/merchant/invoices/render/${id}`, { token: tok });
  r = await place(A, [item(pMain, 1)], { couponCode: cPct.code });
  const inv1 = r.json?.data;
  r = await render(A.token, inv1?.dbId);
  check('invoice refused for an unpaid order (409)', r.status === 409, `status ${r.status}`);
  const markPaid = async (id) => {
    const a = await patch(A.token, id, { status: 'DELIVERED' });
    const b = await call('PATCH', `/orders/${id}/collect-cod`, { token: A.token, body: {} });
    return ok2xx(a) && ok2xx(b);
  };
  check('order delivered and COD collected (PAID)', await markPaid(inv1?.dbId));
  r = await render(A.token, inv1?.dbId);
  check('invoice refused until store legal name/address are configured (409)', r.status === 409, `status ${r.status}`);
  let cfg = await call('PUT', '/merchant/invoice-config', { token: A.token, body: { storeLegalName: `Ord Legal ${RUN} Pvt Ltd`, storeTradeName: `Ord Trade ${RUN}`, storeAddress: '', storeGstin: '29ABCDE1234F1Z5', customStyles: { primaryColor: '#0F766E', terms: 'Goods once sold will not be taken back.' } } });
  r = await render(A.token, inv1?.dbId);
  check('invoice still refused with an empty address (409)', ok2xx(cfg) && r.status === 409, `cfg ${cfg.status} render ${r.status}`);
  cfg = await call('PUT', '/merchant/invoice-config', { token: A.token, body: { storeLegalName: `Ord Legal ${RUN} Pvt Ltd`, storeTradeName: `Ord Trade ${RUN}`, storeAddress: '12 MG Road, Bengaluru, Karnataka 560001', storeGstin: '29ABCDE1234F1Z5', customStyles: { primaryColor: '#0F766E', terms: 'Goods once sold will not be taken back.' } } });
  r = await render(A.token, inv1?.dbId);
  const inv = r.json?.data;
  check('invoice renders for a PAID order once the store profile is complete', ok2xx(cfg) && r.status === 200 && inv?.invoiceNumber, `cfg ${cfg.status} render ${r.status} ${r.json?.message}`);
  check('invoice totals match the order: subtotal 199.99, discount 20.00, total 179.99', P(inv?.order?.subtotal) === 19999 && P(inv?.order?.discount) === 2000 && P(inv?.order?.total) === 17999, JSON.stringify({ s: inv?.order?.subtotal, d: inv?.order?.discount, t: inv?.order?.total }));
  check('invoice total = subtotal - discount + shipping (GST is INCLUDED, not added again), to the paisa', P(inv?.order?.total) === P(inv?.order?.subtotal) - P(inv?.order?.discount) + P(inv?.order?.shipping) && inv?.order?.taxIncluded === true);
  check('invoice render carries the GST split additively: tax 5.24 (3% of 179.99 inclusive), INTRA CGST 2.62 + SGST 2.62', P(inv?.order?.tax) === 524 && inv?.gst?.supplyType === 'INTRA' && P(inv?.gst?.cgst) === 262 && P(inv?.gst?.sgst) === 262 && inv?.order?.taxBreakdown?.supplyType === 'INTRA', JSON.stringify(inv?.gst));
  check('invoice carries the store identity (legal name, GSTIN, address)', inv?.store?.legalName === `Ord Legal ${RUN} Pvt Ltd` && inv?.store?.gstin === '29ABCDE1234F1Z5' && /MG Road/.test(inv?.store?.address || ''));
  r = await render(B.token, inv1?.dbId);
  check("another store cannot render this store's invoice (404)", r.status === 404 || r.status === 403, `status ${r.status}`);
  r = await render(cust1.token, inv1?.dbId);
  check('a customer cannot use the merchant invoice endpoint (403)', r.status === 403, `status ${r.status}`);
  r = await render(undefined, inv1?.dbId);
  check('anonymous invoice render -> 401', r.status === 401);
  r = await render(A.token, 'no-such-order');
  check('invoice for an unknown order -> 404', r.status === 404, `status ${r.status}`);

  // invoice numbering: unique per order across many orders
  const invNos = new Map();
  invNos.set(inv1?.dbId, { no: inv?.invoiceNumber, orderNumber: inv1?.orderNumber });
  for (let i = 0; i < 11; i++) {
    const o = (await place(A, [item(pMain, 1)])).json?.data;
    if (o?.dbId && (await markPaid(o.dbId))) {
      const rr = await render(A.token, o.dbId);
      if (rr.json?.data?.invoiceNumber) invNos.set(o.dbId, { no: rr.json.data.invoiceNumber, orderNumber: o.orderNumber });
    }
  }
  const nos = [...invNos.values()].map((x) => x.no);
  check(`invoice numbers are unique across ${nos.length} orders`, nos.length >= 10 && new Set(nos).size === nos.length, `unique ${new Set(nos).size}/${nos.length}: ${nos.slice(0, 4).join(', ')}...`);
  check('invoice number is stable (rendering the same order twice gives the same number)', (await render(A.token, inv1?.dbId)).json?.data?.invoiceNumber === inv?.invoiceNumber);
  check('invoice number embeds the full unique order suffix (cannot collide)', [...invNos.values()].every((x) => x.no === `INV-${x.orderNumber.replace(/^ORD-/, '')}`), [...invNos.values()].slice(0, 2).map((x) => `${x.orderNumber} -> ${x.no}`).join(' | '));

  // ---- 7. invoice PDF ---------------------------------------------------------
  section('Invoice PDF generator');
  const pdfFor = async (dbId) => {
    const order = await prisma.order.findUnique({ where: { id: dbId }, include: { items: true, tenant: true } });
    const config = await prisma.tenantInvoiceConfig.findUnique({ where: { tenantId: order.tenantId } });
    const template = config?.templateId ? await prisma.masterInvoiceTemplate.findUnique({ where: { id: config.templateId } }) : null;
    const buf = await generateInvoicePdf(order, config, template);
    return { order, buf, text: pdfText(buf) };
  };
  const p1 = await pdfFor(inv1.dbId);
  check('PDF has a %PDF- header and %%EOF trailer', p1.buf.subarray(0, 5).toString() === '%PDF-' && p1.buf.subarray(-16).toString().includes('%%EOF'), p1.buf.subarray(0, 8).toString());
  check('PDF is a plausible size (> 2 KB)', p1.buf.length > 2000, `${p1.buf.length} bytes`);
  const noTextExtracted = p1.text.length < 20;
  if (noTextExtracted) skip('PDF text assertions', 'could not extract text from the PDF streams');
  else {
    check('PDF shows the invoice number (same as the render endpoint)', p1.text.includes(inv.invoiceNumber), inv.invoiceNumber);
    check('PDF shows the order number', p1.text.includes(inv1.orderNumber));
    check('PDF shows total Rs. 179.99', p1.text.includes(inr(179.99)), inr(179.99));
    check('PDF shows subtotal Rs. 199.99 and discount Rs. 20.00 with the coupon code', p1.text.includes(inr(199.99)) && p1.text.includes(inr(20)) && p1.text.includes(cPct.code));
    check('PDF shows the store legal GSTIN and address', p1.text.includes('29ABCDE1234F1Z5') && p1.text.includes('12 MG Road'));
    check('PDF shows the product name and 3% GST note', p1.text.includes(`Main ${RUN}`) && /incl\. 3% GST/.test(p1.text));
  }
  for (const headerStyle of ['split_left_right', 'banner_strip', 'centered_minimal']) {
    const cfgRow = await prisma.tenantInvoiceConfig.findUnique({ where: { tenantId: A.tenantId } });
    const variant = { ...cfgRow, customStylesJson: JSON.stringify({ ...JSON.parse(cfgRow.customStylesJson || '{}'), headerStyle }) };
    const b = await generateInvoicePdf(p1.order, variant, null);
    const t = pdfText(b);
    const lines = t.split('\n').filter((l) => l.includes('INV-'));
    check(`PDF header variant ${headerStyle}: valid PDF, invoice number on ONE line (no wrap), total present`,
      b.subarray(0, 5).toString() === '%PDF-' && lines.some((l) => l.includes(inv.invoiceNumber)) && t.includes(inr(179.99)), `lines with INV-: ${JSON.stringify(lines)}`);
  }
  if (bigOrder?.dbId) {
    await markPaid(bigOrder.dbId);
    const rr = await render(A.token, bigOrder.dbId);
    check('30-line invoice render: total 5999.70 exactly', rr.status === 200 && P(rr.json?.data?.order?.total) === 599970, `total ${rr.json?.data?.order?.total}`);
    const pb = await pdfFor(bigOrder.dbId);
    const pages = (pb.buf.toString('latin1').match(/\/Type \/Page(?!s)/g) || []).length;
    check('30-line invoice is a valid multi-page PDF', pb.buf.subarray(0, 5).toString() === '%PDF-' && pages >= 2, `pages ${pages}`);
    if (pb.text.length >= 20) check('30-line PDF shows total Rs. 5,999.70', pb.text.includes(inr(5999.7)));
  }
  if (freeOrder?.dbId) {
    await markPaid(freeOrder.dbId);
    const rr = await render(A.token, freeOrder.dbId);
    check('100%-discounted order: invoice total is exactly 0 (not negative)', rr.status === 200 && rr.json?.data?.order?.total === 0, `total ${rr.json?.data?.order?.total}`);
    const pf = await pdfFor(freeOrder.dbId);
    check('100%-discounted order: PDF renders and shows Rs. 0.00', pf.buf.subarray(0, 5).toString() === '%PDF-' && (pf.text.length < 20 || pf.text.includes('Rs. 0.00')));
  }
  {
    const cancelled = await prisma.order.findUnique({ where: { id: cOrder.dbId }, include: { items: true, tenant: true } });
    let pdfOk = false;
    try { const b = await generateInvoicePdf(cancelled, null, null); pdfOk = b.subarray(0, 5).toString() === '%PDF-'; } catch (e) { info('PDF with no config threw: ' + e.message); }
    check('PDF generator works with no invoice config / template (defaults)', pdfOk);
  }
  {
    // hostile text in order fields must not break PDF generation
    const o = await prisma.order.findUnique({ where: { id: inv1.dbId }, include: { items: true, tenant: true } });
    let okPdf = false;
    try { const b = await generateInvoicePdf({ ...o, customerName: '<script>alert(1)</script> ' + 'N'.repeat(300), shippingAddress: JSON.stringify({ street: '(((', city: ')))\\', state: 'अनिल', zipCode: '560001' }) }, null, null); okPdf = b.subarray(0, 5).toString() === '%PDF-'; } catch (e) { info('hostile-field PDF threw: ' + e.message); }
    check('PDF generator survives hostile / non-Latin / very long customer fields', okPdf);
  }

  // ---- 8. GST in the invoice (render endpoint + PDF) ----------------------------
  section('Invoice GST: render endpoint + PDF text');
  const gstPaid = [gstO.unknown, gstO.intra, gstO.inter, gstO.disc];
  let allPaid = true;
  for (const o of gstPaid) allPaid = (await markPaid(o.dbId)) && allPaid;
  check('GST test orders delivered and COD collected (PAID)', allPaid);
  const rIntra = await render(A.token, gstO.intra.dbId);
  const rInter = await render(A.token, gstO.inter.dbId);
  const rUnk = await render(A.token, gstO.unknown.dbId);
  const rDisc = await render(A.token, gstO.disc.dbId);
  check('render: intra order -> gst.supplyType INTRA, CGST 155.84, SGST 155.83, tax 311.67, total 2815.00 (not 3126.67)', rIntra.status === 200 && rIntra.json.data.gst?.supplyType === 'INTRA' && P(rIntra.json.data.gst.cgst) === 15584 && P(rIntra.json.data.gst.sgst) === 15583 && P(rIntra.json.data.order.tax) === 31167 && P(rIntra.json.data.order.total) === 281500, JSON.stringify({ s: rIntra.status, g: rIntra.json?.data?.gst?.supplyType, t: rIntra.json?.data?.order?.total }));
  check('render: inter order -> IGST 311.67, no CGST/SGST, total 2815.00', rInter.status === 200 && rInter.json.data.gst?.supplyType === 'INTER' && P(rInter.json.data.gst.igst) === 31167 && rInter.json.data.gst.cgst === null && P(rInter.json.data.order.total) === 281500);
  check('render: unknown-seller order -> UNKNOWN, no split fields, tax 311.67 still reported, total 2815.00', rUnk.status === 200 && rUnk.json.data.gst?.supplyType === 'UNKNOWN' && rUnk.json.data.gst.igst === null && rUnk.json.data.gst.cgst === null && P(rUnk.json.data.order.tax) === 31167 && P(rUnk.json.data.order.total) === 281500);
  check('render: discounted order -> total 2715.00, per-rate rows 4.64 / 243.87 / 52.08', rDisc.status === 200 && P(rDisc.json.data.order.total) === 271500 && P(rDisc.json.data.gst.totalTax) === 30059 && rDisc.json.data.gst.byRate.map((x) => P(x.tax)).join(',') === '464,24387,5208', JSON.stringify(rDisc.json?.data?.gst?.byRate?.map((x) => x.tax)));
  check('render: existing response fields are untouched (invoiceNumber, invoiceDate, order.subtotal/discount/shipping/total, store, template, customStyles)', rIntra.json.data.invoiceNumber && rIntra.json.data.invoiceDate && ['subtotal', 'discount', 'shipping', 'tax', 'total', 'items', 'shippingAddress'].every((k) => k in rIntra.json.data.order) && rIntra.json.data.store?.legalName && 'template' in rIntra.json.data && 'customStyles' in rIntra.json.data);

  // legacy order (no stored snapshot, taxAmount 0): the split is computed on the fly, total still unchanged
  await prisma.order.update({ where: { id: gstO.intra.dbId }, data: { taxBreakdownJson: null, taxAmount: 0 } });
  const rLegacy = await render(A.token, gstO.intra.dbId);
  check('legacy order without a stored breakdown: computed on the fly (INTRA, tax 311.67), total still 2815.00', rLegacy.status === 200 && rLegacy.json.data.gst?.supplyType === 'INTRA' && P(rLegacy.json.data.order.tax) === 31167 && P(rLegacy.json.data.order.total) === 281500, JSON.stringify(rLegacy.json?.data?.gst?.supplyType));
  await prisma.order.update({ where: { id: gstO.intra.dbId }, data: { taxBreakdownJson: JSON.stringify(gstO.intra.taxBreakdown), taxAmount: gstO.intra.taxAmount } });

  const pIntra = await pdfFor(gstO.intra.dbId);
  const pInter = await pdfFor(gstO.inter.dbId);
  const pUnk = await pdfFor(gstO.unknown.dbId);
  const pDisc = await pdfFor(gstO.disc.dbId);
  if (pIntra.text.length < 20) skip('GST PDF text assertions', 'could not extract text from the PDF streams');
  else {
    check('PDF intra-state: shows CGST + SGST amounts (155.84 / 155.83), total GST 311.67, and no IGST', ['CGST', 'SGST', inr(155.84), inr(155.83), inr(311.67)].every((t) => pIntra.text.includes(t)) && !pIntra.text.includes('IGST'), pIntra.text.split('\n').filter((l) => /GST/.test(l)).join(' | '));
    check('PDF intra-state: per-rate rows with the half-rate split (5% / 12% / 18%)', ['5% (CGST 2.5% + SGST 2.5%)', '12% (CGST 6% + SGST 6%)', '18% (CGST 9% + SGST 9%)'].every((t) => pIntra.text.includes(t)), pIntra.text.split('\n').filter((l) => /%/.test(l)).join(' | '));
    check('PDF intra-state: per-rate tax amounts are printed (4.81, 252.86, 54.00) and the payable total stays Rs. 2,815.00', [inr(4.81), inr(252.86), inr(54), inr(2815)].every((t) => pIntra.text.includes(t)));
    check('PDF inter-state: shows IGST (311.67 and per-rate rows) and no CGST/SGST', pInter.text.includes('IGST') && pInter.text.includes(inr(311.67)) && pInter.text.includes('12% (IGST 12%)') && !pInter.text.includes('CGST') && !pInter.text.includes('SGST'), pInter.text.split('\n').filter((l) => /GST/.test(l)).join(' | '));
    check('PDF unknown seller state: only "GST included" + total tax + a note, NO CGST/SGST/IGST text', pUnk.text.includes('GST INCLUDED') && pUnk.text.includes('GST included in total') && pUnk.text.includes(inr(311.67)) && pUnk.text.includes('not on record') && !/CGST|SGST|IGST/.test(pUnk.text), pUnk.text.split('\n').filter((l) => /GST/.test(l)).join(' | '));
    check('PDF discounted order: total Rs. 2,715.00, discount line, GST 300.59 incl., CGST 150.30 / SGST 150.29', [inr(2715), inr(100), inr(300.59), inr(150.3), inr(150.29), cDisc.code].every((t) => pDisc.text.includes(t)));
    check('PDF still shows the per-line "incl. N% GST" note', /incl\. 12% GST/.test(pIntra.text) && /incl\. 5% GST/.test(pIntra.text));
    // payable label: PAID -> TOTAL PAID, anything else -> TOTAL DUE
    check('PAID order PDF says TOTAL PAID (and not TOTAL DUE)', pIntra.text.includes('TOTAL PAID:') && !pIntra.text.includes('TOTAL DUE'));
    const unpaidOrder = (await place(A, [item(pMain, 1)])).json?.data;
    const pUnpaid = await pdfFor(unpaidOrder.dbId);
    check('UNPAID COD order PDF says TOTAL DUE (and not TOTAL PAID)', pUnpaid.text.includes('TOTAL DUE:') && !pUnpaid.text.includes('TOTAL PAID'), pUnpaid.text.split('\n').filter((l) => /TOTAL/.test(l)).join(' | '));
    const pCancelledUnpaid = await pdfFor(cOrder.dbId);
    check('cancelled (never paid) order PDF also says TOTAL DUE', pCancelledUnpaid.text.includes('TOTAL DUE:') && !pCancelledUnpaid.text.includes('TOTAL PAID'));
  }
  // layout: the GST block must not break pagination for a many-line order
  {
    const many = await place(A, Array.from({ length: 40 }, (_, i) => item([pR5, pR12, pR18][i % 3], 1)), shipTo('Karnataka'));
    const pm = many.json?.data?.dbId ? await pdfFor(many.json.data.dbId) : null;
    const pages = pm ? (pm.buf.toString('latin1').match(/\/Type \/Page(?!s)/g) || []).length : 0;
    check('40-line mixed-rate order: valid multi-page PDF with the GST summary present', Boolean(pm) && pm.buf.subarray(0, 5).toString() === '%PDF-' && pages >= 2 && (pm.text.length < 20 || (pm.text.includes('CGST') && pm.text.includes('TOTAL DUE:'))), `pages ${pages}`);
  }
}

// ----------------------------------------------------------------------------
async function cleanup(prisma) {
  section('Cleanup (own test data only)');
  try {
    const users = await prisma.user.findMany({ where: { email: { in: created.emails } }, select: { tenantId: true } });
    const tenantIds = [...new Set([...created.tenantIds, ...users.map((u) => u.tenantId).filter(Boolean)])];
    if (tenantIds.length) {
      await prisma.coupon.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.orderItem.deleteMany({ where: { order: { tenantId: { in: tenantIds } } } });
      await prisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    }
    await prisma.order.deleteMany({ where: { customerEmail: { endsWith: `${RUN}@example.test` } } });
    await prisma.user.deleteMany({ where: { email: { in: created.emails } } });
    const left = {
      tenants: await prisma.tenant.count({ where: { id: { in: tenantIds } } }),
      users: await prisma.user.count({ where: { email: { in: created.emails } } }),
      orders: await prisma.order.count({ where: { OR: [{ tenantId: { in: tenantIds } }, { customerEmail: { endsWith: `${RUN}@example.test` } }] } }),
      coupons: await prisma.coupon.count({ where: { code: { endsWith: RUN.toUpperCase() } } })
    };
    log(`  removed users=${created.emails.length} tenants=${tenantIds.length}; leftovers: ${JSON.stringify(left)}`);
    if (Object.values(left).some((n) => n > 0)) { failed++; failures.push('cleanup left rows behind'); }
    await prisma.$disconnect();
  } catch (e) { log('  note: DB cleanup problem: ' + e.message); }
}

function summary() {
  log(`\n==== ${passed} passed, ${failed} failed, ${skipped} skipped ====`);
  if (failures.length) { log('FAILED:'); failures.forEach((f) => log('  - ' + f)); }
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error('Test run crashed:', e); process.exit(2); });
