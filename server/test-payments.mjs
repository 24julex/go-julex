// Payments / plan-billing test for the Go Julex API (Razorpay, no real Razorpay needed).
//
//   cd server && PORT=5071 AUTH_RATE_LIMIT_MAX=1000 node src/index.js &   # instance WITHOUT Razorpay keys
//   node test-payments.mjs                  # TEST_API_BASE defaults to http://localhost:5071/api
//
// What it does:
//   * signs up two throw-away merchants through the public OTP flow (ALLOW_DEV_OTP=1 echoes the code)
//   * against TEST_API_BASE (no keys): /payments/config, create-order/verify/webhook -> 503
//   * starts a tiny local mock of the Razorpay Orders API and a SECOND API instance
//     (own port, fake keys, RAZORPAY_API_BASE -> the mock) and tests create-order, verify
//     (good HMAC, wrong HMAC, another tenant's order, replay), webhook (bad signature,
//     amount mismatch, unknown order, replay, 6 parallel deliveries) and publish authorisation
//   * removes everything it created (users, tenants, plan orders, notifications)
//
// It never contacts real Razorpay. Exit code is 1 if any check FAILs.
import { randomBytes, createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const BASE = (process.env.TEST_API_BASE || 'http://localhost:5071/api').replace(/\/$/, '');
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN = randomBytes(3).toString('hex');
const PW = 'Passw0rd!' + RUN;
const P2_PORT = Number(process.env.TEST_PAYMENTS_PORT || 5062);
let MOCK_PORT = Number(process.env.TEST_PAYMENTS_MOCK_PORT || 0); // 0 = pick a free port
const P2 = `http://localhost:${P2_PORT}/api`;
const KEY_ID = 'rzp_test_x';
const KEY_SECRET = 'testsecret';
const WH_SECRET = 'testwebhooksecret';

let passed = 0; let failed = 0;
const failures = [];
const log = (s = '') => console.log(s);
const section = (s) => log(`\n== ${s} ==`);
const check = (name, ok, detail = '') => {
  if (ok) { passed++; log(`  PASS  ${name}`); }
  else { failed++; failures.push(name); log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); }
};

const call = async (base, method, p, { token, body, raw, headers } = {}) => {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: {
      ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body === undefined ? undefined : (raw ? body : JSON.stringify(body))
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
};

const created = { emails: [], tenantIds: [] };
const provision = async (label) => {
  const email = `pay-${label.toLowerCase()}-${RUN}@example.test`;
  const send = await call(BASE, 'POST', '/auth/otp/send', { body: { email } });
  if (!send.json?.devCode) return null;
  created.emails.push(email);
  const ver = await call(BASE, 'POST', '/auth/otp/verify', { body: { email, code: send.json.devCode } });
  if (!ver.json?.success) return null;
  const su = await call(BASE, 'POST', '/auth/signup-store', { body: { name: `Pay ${label}`, email, password: PW, signupTicket: ver.json.signupTicket, storeName: `Pay Test ${label} ${RUN}`, category: 'Test' } });
  if (!su.json?.token) return null;
  created.tenantIds.push(su.json.user.tenantId);
  return { email, token: su.json.token, tenantId: su.json.user.tenantId };
};

async function waitHealthy(base, ms = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

const sign = (secret, data) => createHmac('sha256', secret).update(data).digest('hex');
const checkoutSig = (orderId, paymentId, secret = KEY_SECRET) => sign(secret, `${orderId}|${paymentId}`);
const webhookCall = (body, { secret = WH_SECRET, signature } = {}) => {
  const raw = JSON.stringify(body);
  return call(P2, 'POST', '/payments/webhook', { raw: true, body: raw, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': signature ?? sign(secret, raw) } });
};
const capturedEvent = (orderId, paymentId, amount) => ({
  event: 'payment.captured',
  payload: { payment: { entity: { id: paymentId, order_id: orderId, amount, currency: 'INR', status: 'captured' } } }
});

// ---- tiny Razorpay Orders API mock ---------------------------------------------
const mock = { orders: [], badAuth: 0 };
const startMock = () => new Promise((resolve) => {
  const srv = createServer((req, res) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      const expected = 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64');
      if (req.headers.authorization !== expected) { mock.badAuth++; res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { description: 'Authentication failed' } })); }
      if (req.method === 'POST' && req.url === '/orders') {
        const body = JSON.parse(data || '{}');
        const order = { id: `order_${randomBytes(7).toString('hex')}`, entity: 'order', amount: body.amount, currency: body.currency, receipt: body.receipt, status: 'created' };
        mock.orders.push({ ...order, notes: body.notes });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(order));
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  srv.listen(MOCK_PORT, '127.0.0.1', () => { MOCK_PORT = srv.address().port; resolve(srv); });
});

const runInstance = async () => {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(P2_PORT),
      AUTH_RATE_LIMIT_MAX: '1000',
      ALLOW_DEV_OTP: '1',
      RAZORPAY_KEY_ID: KEY_ID,
      RAZORPAY_KEY_SECRET: KEY_SECRET,
      RAZORPAY_WEBHOOK_SECRET: WH_SECRET,
      RAZORPAY_API_BASE: `http://127.0.0.1:${MOCK_PORT}`
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const up = await waitHealthy(P2);
  return { child, up, out: () => out };
};

let prisma = null;

async function main() {
  log(`Target (no keys): ${BASE}   keyed instance: ${P2}   mock Razorpay: starts on a free local port`);
  if (!(await waitHealthy(BASE, 5000))) { log('API not reachable - start it first.'); process.exit(2); }
  ({ prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href));

  section('Setup');
  const A = await provision('A');
  const B = await provision('B');
  check('two throw-away merchants provisioned (needs ALLOW_DEV_OTP=1)', Boolean(A && B));
  if (!(A && B)) return;
  const plans = (await call(BASE, 'GET', '/plans')).json?.data || [];
  const planIds = plans.map((p) => p.id);
  check('paid plans seeded by bootstrap (starter 999 / business 1999 / pro 3499)',
    ['plan_starter:999', 'plan_business:1999', 'plan_pro_enterprise:3499'].every((s) => plans.some((p) => `${p.id}:${p.priceINR}` === s && p.allowsPublish)), planIds.join(','));
  check('free preview plan still present and not publishable', plans.some((p) => p.id === 'plan_free_preview' && p.allowsPublish === false));

  // ---- instance WITHOUT keys ------------------------------------------------------
  section('Not configured (no RAZORPAY_* env)');
  const cfg = await call(BASE, 'GET', '/payments/config');
  const noKeys = cfg.json?.configured === false;
  check('GET /payments/config is public and reports configured:false', cfg.status === 200 && noKeys && cfg.json.keyId === null, cfg.text);
  if (noKeys) {
    let r = await call(BASE, 'POST', '/payments/create-order', { token: A.token, body: { planId: 'plan_starter' } });
    check('create-order -> 503 "not configured"', r.status === 503 && r.json?.success === false && r.json?.message === 'Online payments are not configured yet.', `${r.status} ${r.text}`);
    r = await call(BASE, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: 'o', razorpay_payment_id: 'p', razorpay_signature: 's' } });
    check('verify -> 503 "not configured"', r.status === 503 && r.json?.message === 'Online payments are not configured yet.', `${r.status} ${r.text}`);
    r = await call(BASE, 'POST', '/payments/webhook', { body: { event: 'payment.captured' } });
    check('webhook -> 503 when no webhook secret', r.status === 503, `${r.status}`);
    const sub = await call(BASE, 'GET', '/plans/subscription/me', { token: A.token });
    check('app still works without keys (subscription/me OK, not publishable)', sub.status === 200 && sub.json?.data?.canPublish === false, sub.text);
  } else {
    log('  note: TEST_API_BASE instance has Razorpay keys configured - 503 checks skipped');
  }

  // ---- instance WITH (fake) keys + mock -----------------------------------------
  const mockSrv = await startMock();
  const inst = await runInstance();
  try {
    if (!inst.up) { check('keyed instance starts', false, inst.out().slice(-400)); return; }

    section('Configured instance (fake keys, mock Razorpay)');
    let r = await call(P2, 'GET', '/payments/config');
    check('config -> configured:true with public key id', r.json?.configured === true && r.json?.keyId === KEY_ID, r.text);
    check('config never leaks the secrets', !r.text.includes(KEY_SECRET) && !r.text.includes(WH_SECRET));

    r = await call(P2, 'POST', '/payments/create-order', { body: { planId: 'plan_starter' } });
    check('create-order unauthenticated -> 401', r.status === 401, `${r.status}`);
    r = await call(P2, 'POST', '/payments/create-order', { token: A.token, body: { planId: 'no_such_plan' } });
    check('create-order unknown plan -> 404', r.status === 404, `${r.status}`);
    r = await call(P2, 'POST', '/payments/create-order', { token: A.token, body: { planId: 'plan_free_preview' } });
    check('create-order for the free plan rejected -> 400', r.status === 400, `${r.status}`);
    check('no Razorpay order was created for rejected requests', mock.orders.length === 0, `${mock.orders.length}`);

    // A: client-supplied tenantId must be ignored
    r = await call(P2, 'POST', '/payments/create-order', { token: A.token, body: { planId: 'plan_business', tenantId: B.tenantId, amount: 1 } });
    const aOrder = r.json?.data;
    check('A create-order succeeds, amount in paise from server price (199900)', r.status === 200 && aOrder?.amount === 199900 && aOrder?.currency === 'INR' && aOrder?.keyId === KEY_ID && /^order_/.test(aOrder?.orderId || ''), r.text);
    check('Razorpay mock received the server price (not the client "amount") with valid Basic auth', mock.orders[0]?.amount === 199900 && mock.badAuth === 0, JSON.stringify(mock.orders[0]));
    const aRow = aOrder ? await prisma.planOrder.findUnique({ where: { providerOrderId: aOrder.orderId } }) : null;
    check('order row bound to the token tenant (A), not the body tenantId (B)', aRow?.tenantId === A.tenantId && aRow?.status === 'CREATED' && aRow?.amountPaise === 199900, JSON.stringify(aRow));
    let me = await call(P2, 'GET', '/plans/subscription/me', { token: A.token });
    check('before payment: not publishable (PAYMENT_PENDING)', me.json?.data?.canPublish === false && me.json?.data?.subscription?.status === 'PAYMENT_PENDING', me.text);
    r = await call(P2, 'POST', '/store/publish', { token: A.token, body: {} });
    check('before payment: store/publish refused', r.status >= 400 && r.json?.success !== true, `${r.status} ${r.text.slice(0, 120)}`);

    // wrong signature
    const payA = `pay_${randomBytes(6).toString('hex')}`;
    r = await call(P2, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: payA, razorpay_signature: checkoutSig(aOrder.orderId, payA, 'wrongsecret') } });
    check('verify with wrong signature -> 400', r.status === 400 && r.json?.success === false, `${r.status} ${r.text}`);
    r = await call(P2, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: payA, razorpay_signature: 'zz' } });
    check('verify with malformed signature -> 400', r.status === 400, `${r.status}`);
    r = await call(P2, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: 'pay_other', razorpay_signature: checkoutSig(aOrder.orderId, payA) } });
    check('signature for a different payment id -> 400', r.status === 400, `${r.status}`);
    r = await call(P2, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: aOrder.orderId } });
    check('verify with missing fields -> 400', r.status === 400, `${r.status}`);
    me = await call(P2, 'GET', '/plans/subscription/me', { token: A.token });
    const aRow2 = await prisma.planOrder.findUnique({ where: { providerOrderId: aOrder.orderId } });
    check('wrong signatures activated nothing (order CREATED, not publishable)', me.json?.data?.canPublish === false && me.json?.data?.subscription?.status !== 'ACTIVE' && aRow2?.status === 'CREATED', `${me.text} ${aRow2?.status}`);

    // another tenant's order id, with a perfectly valid signature
    r = await call(P2, 'POST', '/payments/verify', { token: B.token, body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: payA, razorpay_signature: checkoutSig(aOrder.orderId, payA) } });
    check("B cannot verify A's order (valid HMAC) -> 404", r.status === 404, `${r.status} ${r.text}`);
    const bMe = await call(P2, 'GET', '/plans/subscription/me', { token: B.token });
    const aRow3 = await prisma.planOrder.findUnique({ where: { providerOrderId: aOrder.orderId } });
    check("B's cross-tenant attempt activated nothing for A or B", bMe.json?.data?.canPublish === false && aRow3?.status === 'CREATED');
    r = await call(P2, 'POST', '/payments/verify', { body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: payA, razorpay_signature: checkoutSig(aOrder.orderId, payA) } });
    check('verify unauthenticated -> 401', r.status === 401, `${r.status}`);

    // correct signature
    r = await call(P2, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: payA, razorpay_signature: checkoutSig(aOrder.orderId, payA) } });
    check('verify with correct HMAC -> 200, subscription ACTIVE', r.status === 200 && r.json?.success === true && r.json?.data?.status === 'ACTIVE' && r.json?.data?.planId === 'plan_business', `${r.status} ${r.text}`);
    me = await call(P2, 'GET', '/plans/subscription/me', { token: A.token });
    const sub = me.json?.data?.subscription;
    const days = sub?.expiresAt ? (new Date(sub.expiresAt) - Date.now()) / 86400000 : 0;
    // the store flips to PUBLISHED (like the super-admin activation), so computePublishAuth reports LEGACY_LIVE; the ACTIVE subscription is what matters here
    check('publishing now allowed (subscription ACTIVE on plan business)', me.json?.data?.canPublish === true && sub?.status === 'ACTIVE' && sub?.plan?.id === 'plan_business', me.text);
    check('expiry is one month out for the MONTHLY plan', days > 27 && days < 32, `days ${days}`);
    check('store status PUBLISHED (mirrors super-admin activation)', me.json?.data?.storeStatus === 'PUBLISHED', me.json?.data?.storeStatus);
    const aPaid = await prisma.planOrder.findUnique({ where: { providerOrderId: aOrder.orderId } });
    check('order row marked PAID with payment id', aPaid?.status === 'PAID' && aPaid?.providerPaymentId === payA);
    const expiry1 = sub?.expiresAt;
    r = await call(P2, 'POST', '/payments/verify', { token: A.token, body: { razorpay_order_id: aOrder.orderId, razorpay_payment_id: payA, razorpay_signature: checkoutSig(aOrder.orderId, payA) } });
    me = await call(P2, 'GET', '/plans/subscription/me', { token: A.token });
    check('replayed verify is idempotent (alreadyApplied, expiry unchanged)', r.status === 200 && r.json?.data?.alreadyApplied === true && me.json?.data?.subscription?.expiresAt === expiry1, `${r.text}`);
    r = await call(P2, 'POST', '/store/publish', { token: A.token, body: {} });
    check('A can now publish the store', r.status === 200 && r.json?.success !== false, `${r.status} ${r.text.slice(0, 150)}`);

    // ---- webhook ------------------------------------------------------------------
    section('Webhook');
    r = await call(P2, 'POST', '/payments/create-order', { token: B.token, body: { planId: 'plan_starter' } });
    const bOrder = r.json?.data;
    check('B create-order (starter, 99900 paise)', r.status === 200 && bOrder?.amount === 99900, r.text);
    const payB = `pay_${randomBytes(6).toString('hex')}`;
    r = await webhookCall(capturedEvent(bOrder.orderId, payB, 99900), { signature: 'deadbeef' });
    check('webhook with bad signature -> 400', r.status === 400, `${r.status} ${r.text}`);
    r = await webhookCall(capturedEvent(bOrder.orderId, payB, 99900), { secret: 'wrongwebhooksecret' });
    check('webhook signed with the wrong secret -> 400', r.status === 400, `${r.status}`);
    r = await call(P2, 'POST', '/payments/webhook', { body: capturedEvent(bOrder.orderId, payB, 99900) });
    check('webhook without a signature header -> 400', r.status === 400, `${r.status}`);
    r = await webhookCall(capturedEvent(bOrder.orderId, payB, 100));
    check('webhook with mismatching amount -> 400, nothing activated', r.status === 400, `${r.status} ${r.text}`);
    r = await webhookCall(capturedEvent('order_unknown123', payB, 99900));
    check('webhook for an unknown order is ignored (200, no effect)', r.status === 200 && r.json?.ignored === true, `${r.status} ${r.text}`);
    r = await webhookCall({ event: 'payment.failed', payload: { payment: { entity: { id: payB, order_id: bOrder.orderId, amount: 99900 } } } });
    check('non-capture events are ignored', r.status === 200 && r.json?.ignored === true, `${r.text}`);
    let bSub = await call(P2, 'GET', '/plans/subscription/me', { token: B.token });
    check('B still not activated after all the rejected webhooks', bSub.json?.data?.canPublish === false);

    // 6 simultaneous deliveries of the same event
    const body = capturedEvent(bOrder.orderId, payB, 99900);
    const results = await Promise.all(Array.from({ length: 6 }, () => webhookCall(body)));
    const activations = results.filter((x) => x.json?.activated === true).length;
    check('6 parallel identical webhooks -> all 200, exactly one activation', results.every((x) => x.status === 200) && activations === 1, results.map((x) => `${x.status}/${x.json?.activated}`).join(' '));
    bSub = await call(P2, 'GET', '/plans/subscription/me', { token: B.token });
    const bExpiry = bSub.json?.data?.subscription?.expiresAt;
    check('webhook activated B (starter, publishable)', bSub.json?.data?.canPublish === true && bSub.json?.data?.subscription?.plan?.id === 'plan_starter', bSub.text);
    r = await webhookCall(body);
    bSub = await call(P2, 'GET', '/plans/subscription/me', { token: B.token });
    check('replayed webhook later is idempotent (activated:false, expiry unchanged)', r.status === 200 && r.json?.activated === false && bSub.json?.data?.subscription?.expiresAt === bExpiry, r.text);
    r = await call(P2, 'POST', '/payments/verify', { token: B.token, body: { razorpay_order_id: bOrder.orderId, razorpay_payment_id: payB, razorpay_signature: checkoutSig(bOrder.orderId, payB) } });
    bSub = await call(P2, 'GET', '/plans/subscription/me', { token: B.token });
    check('browser verify after webhook does not extend the plan twice', r.status === 200 && r.json?.data?.alreadyApplied === true && bSub.json?.data?.subscription?.expiresAt === bExpiry, r.text);
    const bOrders = await prisma.planOrder.count({ where: { tenantId: B.tenantId, status: 'PAID' } });
    check('exactly one PAID order for B', bOrders === 1, `${bOrders}`);
  } finally {
    inst.child.kill();
    mockSrv.close();
  }
}

async function cleanup() {
  section('Cleanup (own test data only)');
  if (!prisma) { log('  nothing to clean'); return; }
  try {
    const users = await prisma.user.findMany({ where: { email: { in: created.emails } }, select: { tenantId: true } });
    const tenantIds = [...new Set([...created.tenantIds, ...users.map((u) => u.tenantId).filter(Boolean)])];
    if (tenantIds.length) {
      await prisma.planOrder.deleteMany({ where: { tenantId: { in: tenantIds } } }).catch((e) => log('  note: planOrder cleanup: ' + e.message));
      await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenantIds } } }).catch(() => {});
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } }).catch((e) => log('  note: tenant cleanup: ' + e.message));
    }
    await prisma.user.deleteMany({ where: { email: { in: created.emails } } }).catch(() => {});
    for (const email of created.emails) {
      await prisma.adminNotification.deleteMany({ where: { metaJson: { contains: email } } }).catch(() => {});
    }
    log(`  removed users=${created.emails.length} tenants=${tenantIds.length}`);
  } catch (e) { log('  note: DB cleanup skipped (' + e.message + ')'); }
  await prisma.$disconnect().catch(() => {});
}

function summary() {
  log(`\n==== ${passed} passed, ${failed} failed ====`);
  if (failures.length) { log('FAILED:'); failures.forEach((f) => log('  - ' + f)); }
  process.exitCode = failed ? 1 : 0;
}

main()
  .catch((e) => { console.error('Test run crashed:', e); failed++; failures.push('crash: ' + e.message); })
  .finally(async () => { await cleanup(); summary(); setTimeout(() => process.exit(process.exitCode || 0), 200); });
