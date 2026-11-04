// Auth-hardening test for the Go Julex API (session revocation, signup ticket,
// coupon/product leaks, enumeration).
//
//   cd server && PORT=5062 AUTH_RATE_LIMIT_MAX=1000 ALLOW_DEV_OTP=1 node src/index.js &
//   TEST_API_BASE=http://localhost:5062/api node test-auth-hardening.mjs
//
// Needs ALLOW_DEV_OTP=1 on the target (OTP echoed back when SMTP is down) and the
// seeded super admin (admin@gojulex.com / admin123). It only mutates rows it
// creates itself and removes them at the end (via Prisma, local DB only).
// Exit code 1 if any check FAILs.
import { randomBytes, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import jwt from 'jsonwebtoken';

const BASE = (process.env.TEST_API_BASE || 'http://localhost:5062/api').replace(/\/$/, '');
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN = randomBytes(3).toString('hex');
const PW = 'Passw0rd!' + RUN;
const NEW_PW = 'NewPassw0rd!' + RUN;

let passed = 0; let failed = 0; let skipped = 0;
const log = (s = '') => console.log(s);
const section = (s) => log(`\n== ${s} ==`);
const check = (name, ok, detail = '') => {
  if (ok) { passed++; log(`  PASS  ${name}`); } else { failed++; log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); }
};
const skip = (name, why) => { skipped++; log(`  SKIP  ${name}  (${why})`); };

const call = async (method, p, { token, body, headers } = {}) => {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
};
const ok2xx = (r) => r.status >= 200 && r.status < 300;

// the server's real signing secret (server/.env) - used ONLY to forge hostile tickets
const readSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  try {
    const m = readFileSync(path.join(SERVER_DIR, '.env'), 'utf8').match(/^JWT_SECRET=(.*)$/m);
    return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
  } catch { return null; }
};

// RFC 6238 TOTP for the 2FA checks (same algorithm the server verifies)
const b32 = (s) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0; let v = 0; const out = []; for (const c of s.toUpperCase()) { const i = A.indexOf(c); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totp = (secret) => {
  const step = Math.floor(Date.now() / 30000);
  const ctr = Buffer.alloc(8); ctr.writeUInt32BE(Math.floor(step / 2 ** 32), 0); ctr.writeUInt32BE(step % 2 ** 32, 4);
  const d = createHmac('sha1', b32(secret)).update(ctr).digest(); const o = d[d.length - 1] & 15;
  return String((((d[o] & 127) << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) % 1e6).padStart(6, '0');
};

const created = { emails: [], tenantIds: [], productIds: [], couponIds: [] };

const otpSignup = async (label, { ticketOverride } = {}) => {
  const email = `ah-${label}-${RUN}@example.test`;
  created.emails.push(email);
  const send = await call('POST', '/auth/otp/send', { body: { email } });
  if (!send.json?.devCode) return { email, send };
  const ver = await call('POST', '/auth/otp/verify', { body: { email, code: send.json.devCode } });
  return { email, send, ver, ticket: ver.json?.signupTicket };
};
const provision = async (label) => {
  const s = await otpSignup(label);
  if (!s.ticket) return null;
  const su = await call('POST', '/auth/signup-store', { body: { name: `AH ${label}`, email: s.email, password: PW, storeName: `AH Store ${label} ${RUN}`, category: 'Test', signupTicket: s.ticket } });
  if (!su.json?.token) return null;
  created.tenantIds.push(su.json.user.tenantId);
  return { email: s.email, token: su.json.token, tenantId: su.json.user.tenantId, user: su.json.user, signup: su };
};

async function main() {
  log(`Target: ${BASE}`);
  try { const h = await fetch(`${BASE}/health`); if (!h.ok) throw new Error(); } catch { log('API not reachable - start it first.'); process.exit(2); }
  const secret = readSecret();

  const sa = await call('POST', '/auth/login', { body: { email: 'admin@gojulex.com', password: 'admin123' } });
  const SA = sa.json?.token;
  check('setup: seeded super admin login', Boolean(SA));

  // =========================================================================
  section('1. Session revocation (tokenVersion)');
  const U = await provision('sess');
  if (!U) { skip('session revocation', 'could not provision (dev OTP?)'); } else {
    const payload = jwt.decode(U.token);
    check('issued token carries tv claim', payload && payload.tv === 0, JSON.stringify(payload));
    const lifetimeDays = (payload.exp - payload.iat) / 86400;
    check('session token lifetime is 7 days (not 30)', lifetimeDays === 7, `lifetime ${lifetimeDays}d`);
    let r = await call('GET', '/auth/me', { token: U.token });
    check('token works before password change', r.status === 200, `status ${r.status}`);
    // second "device": a separate login
    const dev2 = await call('POST', '/auth/login', { body: { email: U.email, password: PW } });
    check('second device login works', Boolean(dev2.json?.token));

    r = await call('PUT', '/auth/password', { token: U.token, body: { currentPassword: PW, newPassword: NEW_PW } });
    check('password change succeeds', r.status === 200 && r.json?.success === true, `status ${r.status} ${r.text.slice(0, 120)}`);
    const fresh = r.json?.token;
    check('password change returns a fresh token', typeof fresh === 'string' && fresh !== U.token && jwt.decode(fresh)?.tv === 1);
    r = await call('GET', '/auth/me', { token: U.token });
    check('OLD token rejected after password change (401)', r.status === 401, `status ${r.status}`);
    r = await call('GET', '/auth/me', { token: dev2.json?.token });
    check('other device token rejected after password change (401)', r.status === 401, `status ${r.status}`);
    r = await call('GET', '/auth/me', { token: fresh });
    check('NEW token works (the changing user stays signed in)', r.status === 200, `status ${r.status}`);
    r = await call('GET', '/store/status', { token: U.token });
    check('old token rejected on admin endpoints too', r.status === 401, `status ${r.status}`);
    r = await call('POST', '/auth/login', { body: { email: U.email, password: NEW_PW } });
    check('login with new password works and token carries tv=1', r.status === 200 && jwt.decode(r.json?.token)?.tv === 1);
    U.token = r.json?.token || fresh;

    // password reset revokes too
    const before = U.token;
    const fp = await call('POST', '/auth/forgot-password', { body: { email: U.email } });
    if (fp.json?.devCode) {
      const rp = await call('POST', '/auth/reset-password', { body: { email: U.email, code: fp.json.devCode, newPassword: PW } });
      check('password reset succeeds', rp.status === 200, `status ${rp.status}`);
      r = await call('GET', '/auth/me', { token: before });
      check('token issued before password RESET is rejected', r.status === 401, `status ${r.status}`);
      const l = await call('POST', '/auth/login', { body: { email: U.email, password: PW } });
      U.token = l.json?.token;
    } else skip('password reset revokes sessions', 'no dev reset code');

    // 2FA enable/disable revoke too, and hand back a fresh token
    const setup = await call('POST', '/auth/2fa/setup', { token: U.token, body: {} });
    if (setup.json?.secret) {
      const old = U.token;
      const en = await call('POST', '/auth/2fa/enable', { token: old, body: { code: totp(setup.json.secret) } });
      check('2FA enable succeeds and returns a fresh token', en.status === 200 && Boolean(en.json?.token), `status ${en.status}`);
      r = await call('GET', '/auth/me', { token: old });
      check('token from before 2FA enable is rejected', r.status === 401, `status ${r.status}`);
      r = await call('GET', '/auth/me', { token: en.json?.token });
      check('fresh token after 2FA enable works', r.status === 200, `status ${r.status}`);
      const dis = await call('POST', '/auth/2fa/disable', { token: en.json?.token, body: { code: totp(setup.json.secret) } });
      check('2FA disable succeeds and returns a fresh token', dis.status === 200 && Boolean(dis.json?.token), `status ${dis.status}`);
      r = await call('GET', '/auth/me', { token: en.json?.token });
      check('token from before 2FA disable is rejected', r.status === 401, `status ${r.status}`);
    } else skip('2FA revocation', 'setup failed');

    // legacy tokens (minted before tokenVersion, no tv claim) count as version 0
    if (secret) {
      const legacy = jwt.sign({ id: U.user.id, email: U.email, role: U.user.role, tenantId: U.tenantId }, secret, { expiresIn: '1h' });
      r = await call('GET', '/auth/me', { token: legacy });
      check('pre-tokenVersion token is rejected once the version was bumped', r.status === 401, `status ${r.status} (user tokenVersion > 0)`);
    }
  }

  // =========================================================================
  section('2. signup-store requires a signup ticket');
  const S = await otpSignup('shell');
  if (!S.ticket) { skip('signup ticket checks', 'no dev OTP'); } else {
    check('otp/verify returns a signupTicket JWT (purpose=signup, bound to email, <=30 min)',
      (() => { const t = jwt.decode(S.ticket); return t?.purpose === 'signup' && t.email === S.email && (t.exp - t.iat) <= 1800; })());
    const body = (extra) => ({ name: 'AH Shell', email: S.email, password: PW, storeName: `AH Shell ${RUN}`, category: 'Test', ...extra });
    let r = await call('POST', '/auth/signup-store', { body: body({}) });
    check('signup-store WITHOUT a ticket is rejected (403)', r.status === 403 && !r.json?.token, `status ${r.status}`);

    const other = await otpSignup('other');
    r = await call('POST', '/auth/signup-store', { body: body({ signupTicket: other.ticket }) });
    check('ticket issued for ANOTHER email is rejected', r.status === 403 && !r.json?.token, `status ${r.status}`);

    r = await call('POST', '/auth/signup-store', { body: body({ signupTicket: 'garbage.token.value' }) });
    check('malformed ticket rejected', r.status === 403 && !r.json?.token, `status ${r.status}`);

    if (secret) {
      const expired = jwt.sign({ purpose: 'signup', email: S.email, uid: 'x' }, secret, { expiresIn: -10 });
      r = await call('POST', '/auth/signup-store', { body: body({ signupTicket: expired }) });
      check('EXPIRED ticket rejected', r.status === 403 && !r.json?.token, `status ${r.status}`);
      const wrongPurpose = jwt.sign({ purpose: '2fa_challenge', email: S.email, uid: 'x' }, secret, { expiresIn: '10m' });
      r = await call('POST', '/auth/signup-store', { body: body({ signupTicket: wrongPurpose }) });
      check('token with another purpose rejected as a ticket', r.status === 403 && !r.json?.token, `status ${r.status}`);
      const forged = jwt.sign({ purpose: 'signup', email: S.email, uid: 'x' }, 'not-the-secret', { expiresIn: '10m' });
      r = await call('POST', '/auth/signup-store', { body: body({ signupTicket: forged }) });
      check('ticket signed with a wrong secret rejected', r.status === 403 && !r.json?.token, `status ${r.status}`);
    } else skip('expired / forged ticket checks', 'JWT_SECRET not readable');

    r = await call('GET', '/auth/me', { token: S.ticket });
    check('a signup ticket is NOT usable as a session token', r.status === 401, `status ${r.status}`);
    r = await call('GET', '/auth/users', { token: S.ticket });
    check('a signup ticket cannot authenticate other endpoints', r.status === 401, `status ${r.status}`);

    const okSu = await call('POST', '/auth/signup-store', { body: body({ signupTicket: S.ticket }) });
    if (okSu.json?.user?.tenantId) created.tenantIds.push(okSu.json.user.tenantId);
    check('signup-store WITH the right ticket succeeds (201, MERCHANT_OWNER)', okSu.status === 201 && okSu.json?.user?.role === 'MERCHANT_OWNER', `status ${okSu.status} ${okSu.text.slice(0, 100)}`);
    r = await call('POST', '/auth/signup-store', { body: body({ signupTicket: S.ticket, storeName: `AH Second ${RUN}` }) });
    check('ticket cannot be replayed to create a second store (409)', r.status === 409 && !r.json?.token, `status ${r.status}`);
    // verified+registered email: even a valid-looking flow cannot re-adopt it
    r = await call('POST', '/auth/otp/send', { body: { email: S.email } });
    check('otp/send for a now-registered email does not hand out a code (200 or the uniform 429 cooldown)', (r.status === 200 || r.status === 429) && !r.json?.devCode && !('alreadyVerified' in (r.json || {})), JSON.stringify(r.json));
  }

  // =========================================================================
  section('3. Microsoft OAuth (nOAuth)');
  {
    const r = await fetch(`${BASE}/auth/oauth/microsoft/callback?code=fake`, { redirect: 'manual' });
    const loc = r.headers.get('location') || '';
    check('Microsoft callback with no/failed exchange never yields a session', r.status >= 300 && r.status < 400 && !/oauth_token=/.test(loc), `status ${r.status} -> ${loc}`);
  }
  await microsoftChecks(U);

  // =========================================================================
  section('4. Coupon scoping and draft-store product visibility');
  const A = await provision('A');   // stays DRAFT
  const B = await provision('B');   // gets activated -> LIVE
  if (!A || !B) { skip('coupon / product visibility', 'could not provision stores'); } else {
    // activate B as a live store
    let live = false;
    if (SA) {
      const plans = await call('GET', '/plans');
      const planId = plans.json?.data?.[0]?.id;
      if (planId) {
        const sel = await call('POST', '/plans/select', { token: B.token, body: { planId } });
        if (sel.json?.success) live = (await call('POST', '/store/super-admin/activate', { token: SA, body: { tenantId: B.tenantId, planId } })).json?.success === true;
      }
    }
    check('setup: store B activated (LIVE), store A left as DRAFT', live);

    const mkProd = async (who, name) => {
      const r = await call('POST', '/products', { token: who.token, body: { name, price: 100, stockQuantity: 5, sku: `${name}-${RUN}` } });
      if (r.json?.data?.id) created.productIds.push(r.json.data.id);
      return r.json?.data?.id;
    };
    const aProd = await mkProd(A, 'AH-draft-prod');
    const bProd = await mkProd(B, 'AH-live-prod');
    check('setup: both merchants created a product', Boolean(aProd && bProd));

    // ---- coupons
    const code = `AHB${RUN}`.toUpperCase();
    const cp = await call('POST', '/coupons', { token: B.token, body: { code, description: 'ah test', discountType: 'PERCENT', discountValue: 10 } });
    if (cp.json?.data?.id) created.couponIds.push(cp.json.data.id);
    check('setup: B created a coupon', Boolean(cp.json?.data?.id), cp.text.slice(0, 100));
    const subOf = (t) => t.user.tenant.subdomain;
    const val = (c, sub) => call('POST', '/coupons/validate', { body: { code: c, cartTotal: 1000, ...(sub ? { subdomain: sub } : {}) } });

    let r = await val(code, subOf(B));
    check("B's own coupon validates in B's store (storefront coupons still work)", r.status === 200 && r.json?.data?.code === code, `status ${r.status} ${r.text.slice(0, 100)}`);
    r = await val(code, subOf(A));
    const crossStore = r;
    check("B's coupon does NOT validate in A's store", r.status === 404, `status ${r.status}`);
    r = await val(code);
    check('validate WITHOUT store context does not match any tenant\'s code', r.status === 400 && !r.json?.data, `status ${r.status} ${r.text.slice(0, 100)}`);
    r = await val(code, 'no-such-store-' + RUN);
    check('validate for an unknown store does not match', r.status === 404 && !r.json?.data, `status ${r.status}`);
    const ghostCode = `NOPE${RUN}`.toUpperCase();
    const ghost = await val(ghostCode, subOf(A));
    const norm = (res, c) => JSON.stringify({ s: res.status, m: res.json?.message?.split(c).join('<CODE>'), ok: res.json?.success, keys: Object.keys(res.json || {}).sort() });
    check('"no such code" and "other store\'s code" responses are identical', norm(ghost, ghostCode) === norm(crossStore, code), `${norm(ghost, ghostCode)}  vs  ${norm(crossStore, code)}`);

    // ---- products
    const idsOf = (res) => (res.json?.data || []).map((p) => p.id);
    r = await call('GET', `/products?tenantId=${encodeURIComponent(A.tenantId)}`);
    check('anonymous: DRAFT store products hidden from tenantId filter', r.status === 200 && r.json?.count === 0, `status ${r.status} count ${r.json?.count}`);
    r = await call('GET', `/products/${aProd}`);
    check('anonymous: DRAFT store product by id -> 404', r.status === 404, `status ${r.status}`);
    r = await call('GET', '/products');
    check('anonymous: unfiltered catalog contains no DRAFT-store product', r.status === 200 && !idsOf(r).includes(aProd), `status ${r.status}`);
    check('anonymous: unfiltered catalog still contains the LIVE store product', idsOf(r).includes(bProd));
    r = await call('GET', `/products?tenantId=${encodeURIComponent(B.tenantId)}`);
    check('anonymous: LIVE store storefront catalog still works', r.status === 200 && idsOf(r).includes(bProd), `status ${r.status} count ${r.json?.count}`);
    r = await call('GET', `/products/${bProd}`);
    check('anonymous: LIVE store product detail still works', r.status === 200 && r.json?.data?.id === bProd, `status ${r.status}`);
    r = await call('GET', `/products/${aProd}/reviews`);
    check('anonymous: DRAFT product reviews not exposed', r.status === 200 && (r.json?.count ?? 0) === 0);
    r = await call('GET', '/products/featured');
    check('anonymous: /products/featured has no DRAFT-store product', r.status === 200 && Object.values(r.json?.data || {}).flat().every((p) => p.id !== aProd));

    // merchant's own preview of a DRAFT store works via the authenticated path
    r = await call('GET', `/products?tenantId=${encodeURIComponent(A.tenantId)}`, { token: A.token });
    check("owner sees own DRAFT store's products (preview path)", r.status === 200 && idsOf(r).includes(aProd), `status ${r.status} count ${r.json?.count}`);
    r = await call('GET', `/products/${aProd}`, { token: A.token });
    check("owner can open own DRAFT product by id", r.status === 200, `status ${r.status}`);
    r = await call('GET', `/products?tenantId=${encodeURIComponent(A.tenantId)}`, { token: B.token });
    check("another merchant does NOT see A's DRAFT products", r.status === 200 && r.json?.count === 0, `status ${r.status} count ${r.json?.count}`);
    const custEmail = `ah-cust-${RUN}@example.test`; created.emails.push(custEmail);
    const cust = await call('POST', '/auth/register', { body: { name: 'AH Cust', email: custEmail, password: PW } });
    r = await call('GET', `/products?tenantId=${encodeURIComponent(A.tenantId)}`, { token: cust.json?.token });
    check("a signed-in customer does NOT see A's DRAFT products", r.status === 200 && r.json?.count === 0, `status ${r.status} count ${r.json?.count}`);
    if (SA) {
      r = await call('GET', `/products?tenantId=${encodeURIComponent(A.tenantId)}`, { token: SA });
      check('super admin sees DRAFT store products', r.status === 200 && idsOf(r).includes(aProd), `status ${r.status} count ${r.json?.count}`);
    }
    // a stale / revoked / garbage token must not break the PUBLIC storefront
    r = await call('GET', `/products?tenantId=${encodeURIComponent(B.tenantId)}`, { token: 'stale.or.garbage' });
    check('storefront still loads with a stale/garbage Authorization header', r.status === 200 && idsOf(r).includes(bProd), `status ${r.status}`);
    r = await call('GET', `/products?tenantId=${encodeURIComponent(B.tenantId)}`, { token: jwt.sign({ id: 'x', email: 'x@x.x' }, 'nope') });
    check('storefront still loads with a forged token (treated as anonymous)', r.status === 200 && idsOf(r).includes(bProd), `status ${r.status}`);
    r = await call('GET', `/coupons?subdomain=${encodeURIComponent(subOf(B))}`, { token: 'stale.or.garbage' });
    check('public coupon list still loads with a stale token', r.status === 200, `status ${r.status}`);
  }

  // =========================================================================
  section('5. Account enumeration (otp/send, otp/verify, otp/status, forgot-password)');
  {
    const known = `ah-known-${RUN}@example.test`; created.emails.push(known);
    const reg = await call('POST', '/auth/register', { body: { name: 'AH Known', email: known, password: PW } });
    check('setup: registered account exists', reg.status === 201);
    const unknown = `ah-unknown-${RUN}@example.test`; created.emails.push(unknown);
    const strip = (res) => { const j = { ...(res.json || {}) }; delete j.devCode; return JSON.stringify({ s: res.status, j: JSON.stringify(j).split(known).join('<E>').split(unknown).join('<E>') }); };

    let k = await call('POST', '/auth/otp/send', { body: { email: known } });
    let u = await call('POST', '/auth/otp/send', { body: { email: unknown } });
    check('otp/send: registered vs unknown email give the same response (ignoring dev-only devCode)', strip(k) === strip(u), `${strip(k)} | ${strip(u)}`);
    check('otp/send: no `alreadyVerified` flag, no code for the registered account', !('alreadyVerified' in (k.json || {})) && !k.json?.devCode, JSON.stringify(k.json));
    k = await call('POST', '/auth/otp/send', { body: { email: known } });
    u = await call('POST', '/auth/otp/send', { body: { email: unknown } });
    check('otp/send: immediate resend behaves identically for registered and unknown (same 429)', strip(k) === strip(u) && k.status === 429, `${strip(k)} | ${strip(u)}`);

    k = await call('POST', '/auth/otp/verify', { body: { email: known, code: '123456' } });
    u = await call('POST', '/auth/otp/verify', { body: { email: `ah-nobody-${RUN}@example.test`, code: '123456' } });
    check('otp/verify: registered vs unknown email give the same error', k.status === u.status && k.json?.message === u.json?.message && !k.json?.signupTicket, `${k.status} ${k.json?.message} | ${u.status} ${u.json?.message}`);

    k = await call('POST', '/auth/otp/status', { body: { email: known } });
    u = await call('POST', '/auth/otp/status', { body: { email: unknown } });
    check('otp/status: registered and unknown both report verified=false', k.json?.verified === false && u.json?.verified === false, `${JSON.stringify(k.json)} | ${JSON.stringify(u.json)}`);
    const shell = await otpSignup('stat');
    k = await call('POST', '/auth/otp/status', { body: { email: shell.email } });
    check('otp/status: a verified shell is NOT revealed without its ticket', k.json?.verified === false, JSON.stringify(k.json));
    k = await call('POST', '/auth/otp/status', { body: { email: shell.email, signupTicket: shell.ticket } });
    check('otp/status: the ticket holder sees verified=true', k.json?.verified === true, JSON.stringify(k.json));

    k = await call('POST', '/auth/forgot-password', { body: { email: known } });
    u = await call('POST', '/auth/forgot-password', { body: { email: unknown } });
    check('forgot-password: registered vs unknown give the same response', strip(k) === strip(u) && k.status === 200, `${strip(k)} | ${strip(u)}`);
    k = await call('POST', '/auth/forgot-password', { body: { email: known } });
    u = await call('POST', '/auth/forgot-password', { body: { email: unknown } });
    check('forgot-password: immediate repeat is NOT a 429 for registered accounts (no existence oracle)', k.status === 200 && u.status === 200 && strip(k) === strip(u), `${k.status} | ${u.status}`);

    k = await call('POST', '/auth/reset-password', { body: { email: known, code: '123456', newPassword: NEW_PW } });
    u = await call('POST', '/auth/reset-password', { body: { email: `ah-nobody2-${RUN}@example.test`, code: '123456', newPassword: NEW_PW } });
    check('reset-password: registered (wrong code) vs unknown give the same error', k.status === u.status && k.json?.message === u.json?.message, `${k.status} ${k.json?.message} | ${u.status} ${u.json?.message}`);
  }

  await cleanup();
  summary();
}

// Spawns a throw-away instance (own port, Microsoft app configured) whose outbound
// fetch to Microsoft is mocked by a preload script, so the real callback code runs
// against controlled id_token claims.
async function microsoftChecks(existing) {
  const port = Number(process.env.TEST_AH_PORT) || 5065;
  const preload = path.join(tmpdir(), `ah-ms-mock-${RUN}.mjs`);
  writeFileSync(preload, `
const real = globalThis.fetch;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/token')) {
    const code = new URLSearchParams(String(opts.body)).get('code');   // 'kind|email'
    const [kind, email] = code.split('|');
    const claims = { aud: process.env.MICROSOFT_CLIENT_ID, email, ...(kind === 'edov' ? { xms_edov: true } : {}), ...(kind === 'edovfalse' ? { xms_edov: false } : {}), ...(kind === 'wrongaud' ? { xms_edov: true, aud: 'someone-else' } : {}) };
    const id_token = kind === 'noidtoken' ? undefined : b64({ alg: 'none' }) + '.' + b64(claims) + '.sig';
    return Response.json({ access_token: 'at|' + email, id_token });
  }
  if (u.startsWith('https://graph.microsoft.com/oidc/userinfo')) {
    const email = String(opts.headers?.Authorization || '').slice(7).split('|')[1];
    return Response.json({ email, name: 'MS Test' });
  }
  return real(url, opts);
};
`);
  const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, 'src/index.js'], {
    cwd: SERVER_DIR, stdio: 'ignore',
    env: { ...process.env, PORT: String(port), AUTH_RATE_LIMIT_MAX: '1000', MICROSOFT_CLIENT_ID: 'ah-test-client', MICROSOFT_CLIENT_SECRET: 'ah-test-secret', APP_URL: `http://localhost:${port}` }
  });
  const base = `http://localhost:${port}/api`;
  try {
    let up = false;
    for (let i = 0; i < 48 && !up; i++) { try { up = (await fetch(`${base}/health`)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
    if (!up) { skip('Microsoft callback checks', `mock instance did not start on :${port}`); return; }
    const cb = async (kind, email) => {
      const res = await fetch(`${base}/auth/oauth/microsoft/callback?code=${encodeURIComponent(kind + '|' + email)}`, { redirect: 'manual' });
      return res.headers.get('location') || '';
    };
    const victim = existing?.email || `ah-msvictim-${RUN}@example.test`;
    created.emails.push(victim);
    for (const kind of ['plain', 'edovfalse', 'wrongaud', 'noidtoken']) {
      const loc = await cb(kind, victim);
      check(`Microsoft login by email claim alone (${kind}) is refused - no session for an EXISTING account`, /oauth_error=unverified/.test(loc) && !/oauth_token=/.test(loc), loc);
    }
    const fresh = `ah-msnew-${RUN}@example.test`; created.emails.push(fresh);
    let loc = await cb('plain', fresh);
    const gone = await call('POST', '/auth/login', { body: { email: fresh, password: 'x' } });
    check('unverified Microsoft email cannot pre-create an account either', /oauth_error=unverified/.test(loc) && !/oauth_token=/.test(loc), loc);
    loc = await cb('edov', fresh);
    check('Microsoft login WITH verified-email signal (xms_edov) and matching audience still works', /oauth_token=/.test(loc), loc);
  } finally {
    child.kill();
    try { rmSync(preload, { force: true }); } catch { /* ignore */ }
  }
}

async function cleanup() {
  section('Cleanup (own test data only)');
  try {
    const { prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href);
    if (created.couponIds.length) await prisma.coupon.deleteMany({ where: { id: { in: created.couponIds } } }).catch(() => {});
    if (created.productIds.length) {
      await prisma.review.deleteMany({ where: { productId: { in: created.productIds } } }).catch(() => {});
      await prisma.product.deleteMany({ where: { id: { in: created.productIds } } }).catch(() => {});
    }
    const users = await prisma.user.findMany({ where: { email: { in: created.emails } }, select: { tenantId: true } });
    const tenantIds = [...new Set([...created.tenantIds, ...users.map((u) => u.tenantId).filter(Boolean)])];
    if (tenantIds.length) await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } }).catch((e) => log('  note: tenant cleanup: ' + e.message));
    await prisma.user.deleteMany({ where: { email: { in: created.emails } } }).catch(() => {});
    await prisma.$disconnect();
    log(`  removed test users=${created.emails.length} tenants=${tenantIds.length}`);
  } catch (e) { log('  note: DB cleanup skipped (' + e.message + ')'); }
}

function summary() {
  log(`\n==== ${passed} passed, ${failed} failed, ${skipped} skipped ====`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
