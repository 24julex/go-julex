// Custom-domain verification test for the Go Julex API.
//
//   cd server
//   PORT=5063 AUTH_RATE_LIMIT_MAX=1000 DOMAIN_VERIFY_RATE_MAX=20 DNS_VERIFY_MOCK=1 \
//     EDGE_HOSTNAME=edge.gojulex.shop PLATFORM_EDGE_IP=203.0.113.10 node src/index.js &   # your own instance
//   node test-domains.mjs            # TEST_API_BASE defaults to http://localhost:5063/api
//
// DNS_VERIFY_MOCK=1 makes the TEST instance answer DNS lookups from an in-memory map that this
// script seeds through the test-only, super-admin-only route PUT /api/domains/__test/dns-mock
// (that route and the mock do not exist when NODE_ENV=production). Real DNS is NOT exercised here.
//
// Safety: provisions throw-away merchants/stores through the public OTP + signup flow
// (needs ALLOW_DEV_OTP=1), creates one throw-away plan, and removes everything it created
// at the end (users, tenants, subscriptions, the plan, mock DNS). Seeded data is never modified.
// Exit code is 1 if any check FAILs.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BASE = (process.env.TEST_API_BASE || 'http://localhost:5063/api').replace(/\/$/, '');
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN = randomBytes(3).toString('hex');
const PW = 'Passw0rd!' + RUN;
const EDGE_HOST = process.env.TEST_EDGE_HOSTNAME || 'edge.gojulex.shop';
const EDGE_IP = process.env.TEST_PLATFORM_EDGE_IP || '203.0.113.10';

let passed = 0; let failed = 0;
const failures = [];
const log = (s = '') => console.log(s);
const section = (s) => log(`\n== ${s} ==`);
const check = (name, ok, detail = '') => {
  if (ok) { passed++; log(`  PASS  ${name}`); }
  else { failed++; failures.push(name); log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); }
};

const call = async (method, p, { token, body, headers } = {}) => {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text, headers: res.headers };
};

// Raw http request so we can send an arbitrary Host header (fetch forbids overriding it).
const callWithHost = (p, host) => new Promise((resolve, reject) => {
  const u = new URL(`${BASE}${p}`);
  const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers: { Host: host } }, (res) => {
    let data = ''; res.on('data', (d) => { data += d; });
    res.on('end', () => { let json = null; try { json = JSON.parse(data); } catch { /* */ } resolve({ status: res.statusCode, json }); });
  });
  req.on('error', reject); req.end();
});

const created = { emails: [], tenantIds: [], planIds: [] };

const provision = async (label) => {
  const email = `dom-${label.toLowerCase()}-${RUN}@example.test`;
  const send = await call('POST', '/auth/otp/send', { body: { email } });
  if (!send.json?.devCode) return null;
  created.emails.push(email);
  const ver = await call('POST', '/auth/otp/verify', { body: { email, code: send.json.devCode } });
  if (!ver.json?.success) return null;
  const su = await call('POST', '/auth/signup-store', { body: { name: `Dom ${label}`, email, password: PW, signupTicket: ver.json.signupTicket, storeName: `Dom Test ${label} ${RUN}`, category: 'Test' } });
  if (!su.json?.token) return null;
  created.tenantIds.push(su.json.user.tenantId);
  return { label, email, token: su.json.token, tenantId: su.json.user.tenantId, subdomain: su.json.store.subdomain };
};

const activate = async (m, sa, planId) => {
  const sel = await call('POST', '/plans/select', { token: m.token, body: { planId } });
  if (!sel.json?.success) return false;
  const act = await call('POST', '/store/super-admin/activate', { token: sa.token, body: { tenantId: m.tenantId, planId } });
  return Boolean(act.json?.success);
};

const dns = (sa, type, name, values) => call('PUT', '/domains/__test/dns-mock', { token: sa.token, body: { type, name, values } });
const status = (m) => call('GET', '/domains/custom/status', { token: m.token });
const verify = (m) => call('POST', '/domains/custom/verify', { token: m.token, body: {} });
const resolveHost = (h) => call('GET', `/domains/resolve?host=${encodeURIComponent(h)}`);
const tlsAllowed = (h) => call('GET', `/domains/tls-allowed?domain=${encodeURIComponent(h)}`);

async function waitHealthy(ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if ((await fetch(`${BASE}/health`)).ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

let prisma = null;

async function main() {
  log(`Target: ${BASE}`);
  if (!(await waitHealthy())) { log('API not reachable - start it first (see header of this file).'); process.exit(2); }
  try { ({ prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href)); } catch (e) { log('Cannot load Prisma: ' + e.message); process.exit(2); }

  // ---------------------------------------------------------------- setup
  section('Setup');
  const saLogin = await call('POST', '/auth/login', { body: { email: 'admin@gojulex.com', password: 'admin123' } });
  const sa = saLogin.json?.token ? { token: saLogin.json.token } : null;
  check('super admin login (seeded account)', Boolean(sa));
  if (!sa) { await cleanup(); return summary(); }

  const probe = await dns(sa, 'TXT', `_probe.${RUN}.example.com`, ['x']);
  check('DNS mock is enabled on the target (DNS_VERIFY_MOCK=1, non-production)', probe.status === 200, `status ${probe.status} - start the API with DNS_VERIFY_MOCK=1`);
  if (probe.status !== 200) { await cleanup(); return summary(); }
  await call('DELETE', '/domains/__test/dns-mock', { token: sa.token });

  const A = await provision('A'); const B = await provision('B'); const C = await provision('C'); const D = await provision('D');
  check('four throw-away merchants provisioned (needs ALLOW_DEV_OTP=1)', Boolean(A && B && C && D));
  if (!(A && B && C && D)) { await cleanup(); return summary(); }

  const planId = `test_domains_plan_${RUN}`;
  const mk = await call('POST', '/plans', { token: sa.token, body: { id: planId, name: `Domains test ${RUN}`, priceINR: 0, billingPeriod: 'SIX_MONTH', customDomain: true, allowsPublish: true } });
  if (mk.json?.success) created.planIds.push(planId);
  check('throw-away plan with customDomain=true created', Boolean(mk.json?.success), JSON.stringify(mk.json));
  const freePlan = (await call('GET', '/plans')).json?.data?.find((p) => p.customDomain === false)?.id;
  check('a plan WITHOUT customDomain exists for the gate test', Boolean(freePlan));
  check('A on custom-domain plan', await activate(A, sa, planId));
  check('B on custom-domain plan', await activate(B, sa, planId));
  check('D on custom-domain plan', await activate(D, sa, planId));
  check('C on a plan without custom domains', await activate(C, sa, freePlan));

  const domA = `shop-a-${RUN}.example.com`;
  const domB = `shop-b-${RUN}.example.com`;

  // ----------------------------------------------------------- auth + plan gate
  section('Authentication and plan gate');
  for (const [m, p, b] of [['GET', '/domains/custom/status'], ['POST', '/domains/custom', { domain: domA }], ['POST', '/domains/custom/verify', {}], ['DELETE', '/domains/custom']]) {
    const r = await call(m, p, { body: b });
    check(`unauthenticated ${m} ${p} -> 401`, r.status === 401, `status ${r.status}`);
  }
  let r = await call('POST', '/domains/custom', { token: sa.token, body: { domain: domA } });
  check('super admin without an impersonated store cannot add a domain (no tenant)', r.status === 400 || r.status === 403, `status ${r.status}`);
  r = await call('POST', '/domains/custom', { token: C.token, body: { domain: `shop-c-${RUN}.example.com` } });
  check('plan without customDomain -> 403 PLAN_UPGRADE_REQUIRED', r.status === 403 && r.json?.code === 'PLAN_UPGRADE_REQUIRED', `status ${r.status} ${JSON.stringify(r.json)}`);
  check('403 message tells the merchant to upgrade', /upgrade/i.test(r.json?.message || ''), r.json?.message);
  r = await status(C);
  check('status for a gated store reports planAllowsCustomDomain=false with message', r.status === 200 && r.json?.data?.planAllowsCustomDomain === false && /upgrade/i.test(r.json?.data?.planMessage || ''), JSON.stringify(r.json?.data));
  check('gated store still has no domain stored', (await prisma.tenant.findUnique({ where: { id: C.tenantId } })).customDomain === null);
  r = await call('POST', '/domains/custom', { token: (await call('POST', '/auth/register', { body: { name: 'Cust', email: `dom-cust-${RUN}@example.test`, password: PW } })).json?.token, body: { domain: domA } });
  created.emails.push(`dom-cust-${RUN}@example.test`);
  check('customer (non-merchant) account cannot add a domain -> 403', r.status === 403, `status ${r.status}`);

  // ---------------------------------------------------------------- validation
  section('Domain validation (A on a custom-domain plan)');
  const bad = [
    ['scheme', `https://${domA}`], ['http scheme', `http://${domA}`], ['path', `${domA}/shop`], ['query', `${domA}?x=1`], ['port', `${domA}:8443`],
    ['userinfo', `user@${domA}`], ['wildcard', `*.example.com`], ['spaces', 'my shop.example.com'], ['underscore', 'my_shop.example.com'],
    ['leading hyphen', '-shop.example.com'], ['trailing hyphen label', 'shop-.example.com'], ['single label', 'localhost'], ['single label 2', 'mystore'],
    ['IPv4', '203.0.113.7'], ['trailing dot', `${domA}.`], ['double dot', 'shop..example.com'], ['IDN (non-punycode)', 'münchen.example.com'],
    ['label > 63 chars', `${'a'.repeat(64)}.example.com`], ['name > 253 chars', `${Array(30).fill('abcdefgh').join('.')}.com`],
    ['empty', ''], ['whitespace only', '   '], ['number', 12345], ['array', ['a.example.com']], ['object', { a: 1 }], ['null', null],
    ['reserved .localhost TLD', 'shop.localhost'], ['reserved .local TLD', 'shop.local'], ['reserved .internal TLD', 'shop.internal'],
    ['own subdomain domain', 'myshop.go.julex.shop'], ['own apex go.julex.shop', 'go.julex.shop'], ['own julex.shop', 'julex.shop'],
    ['own gojulex.com', 'gojulex.com'], ['own sub of gojulex.com', 'shop.gojulex.com'], ['edge hostname', EDGE_HOST], ['own gojulex.shop', 'www.gojulex.shop'],
    ['numeric TLD', 'shop.example.123']
  ];
  for (const [label, value] of bad) {
    r = await call('POST', '/domains/custom', { token: A.token, body: { domain: value } });
    check(`rejects ${label}`, r.status === 400 && r.json?.success === false, `status ${r.status} ${r.json?.message}`);
  }
  check('missing domain field rejected', (await call('POST', '/domains/custom', { token: A.token, body: {} })).status === 400);
  check('after all rejections A still has no domain', (await status(A)).json?.data?.domain === null);

  // ---------------------------------------------------------------- add + records
  section('Add domain, DNS records');
  r = await call('POST', '/domains/custom', { token: A.token, body: { domain: `Shop-A-${RUN}.Example.COM` } });
  check('A adds a domain (mixed case input is normalised to lowercase) -> 201 PENDING', r.status === 201 && r.json?.data?.domain === domA && r.json?.data?.status === 'PENDING', `status ${r.status} ${JSON.stringify(r.json)}`);
  const tokenA = r.json?.data?.verificationToken;
  check('a random verification token is issued', typeof tokenA === 'string' && tokenA.length >= 24);
  r = await status(A);
  const recs = r.json?.data?.records || [];
  const txt = recs.find((x) => x.type === 'TXT'); const cname = recs.find((x) => x.type === 'CNAME'); const aRec = recs.find((x) => x.type === 'A');
  check('status lists TXT _gojulex-verify.<domain> = token', txt?.name === `_gojulex-verify.${domA}` && txt?.value === tokenA, JSON.stringify(txt));
  check(`status lists CNAME -> ${EDGE_HOST}`, cname?.value === EDGE_HOST && r.json.data.edgeHostname === EDGE_HOST, JSON.stringify(cname));
  check(`status lists A -> ${EDGE_IP} when PLATFORM_EDGE_IP is configured`, aRec?.value === EDGE_IP && r.json.data.edgeIp === EDGE_IP, JSON.stringify(aRec));
  check('status is PENDING, not verified, no url yet', r.json.data.status === 'PENDING' && r.json.data.verified === false && r.json.data.url === null);
  check('TLS info does not claim HTTPS is live before verification', r.json.data.tls.state === 'NOT_VERIFIED');
  r = await call('POST', '/domains/custom', { token: A.token, body: { domain: domA } });
  check('re-adding the same domain is idempotent (200, same token)', r.status === 200 && r.json?.data?.verificationToken === tokenA, `status ${r.status}`);
  r = await call('POST', '/domains/custom', { token: A.token, body: { domain: `other-${RUN}.example.com` } });
  check('adding a second domain while one exists -> 409', r.status === 409 && r.json?.code === 'ALREADY_HAS_DOMAIN', `status ${r.status}`);

  // ---------------------------------------------------------------- cross-tenant isolation
  section('Cross-tenant isolation (B attacks A)');
  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domA } });
  check('B cannot claim A\'s pending domain -> 409', r.status === 409 && r.json?.code === 'DOMAIN_TAKEN', `status ${r.status}`);
  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domA.toUpperCase() } });
  check('B cannot claim A\'s domain with different letter case -> 409', r.status === 409, `status ${r.status}`);
  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domA, tenantId: A.tenantId } });
  check('B claim with body tenantId=A is still refused', r.status === 409, `status ${r.status}`);
  r = await status(B);
  check('B status shows no domain and none of A\'s data', r.status === 200 && r.json?.data?.domain === null && !r.text.includes(tokenA) && !r.text.includes(domA), r.text.slice(0, 200));
  r = await call('GET', `/domains/custom/status?tenantId=${A.tenantId}&domain=${domA}`, { token: B.token });
  check('B status?tenantId=A is token-scoped (no A data)', r.json?.data?.domain === null && !r.text.includes(tokenA));
  r = await call('POST', '/domains/custom/verify', { token: B.token, body: { tenantId: A.tenantId, domain: domA } });
  check('B cannot verify A\'s domain (B has none -> 404)', r.status === 404, `status ${r.status}`);
  r = await call('DELETE', `/domains/custom?tenantId=${A.tenantId}`, { token: B.token, body: { tenantId: A.tenantId, domain: domA } });
  check('B cannot delete A\'s domain (404 for B)', r.status === 404, `status ${r.status}`);
  r = await status(A);
  check('A\'s domain is untouched after B\'s attacks', r.json?.data?.domain === domA && r.json.data.status === 'PENDING' && r.json.data.verificationToken === tokenA);
  const legacy = await call('POST', '/domains/custom', { token: B.token, body: { domain: 'luxestudio.in' } });
  check('B cannot claim a domain already stored on a legacy/seeded store -> 409', legacy.status === 409, `status ${legacy.status}`);
  check('unverified legacy value does not resolve to a store', (await resolveHost('luxestudio.in')).status === 404);

  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domB } });
  check('B adds its own domain', r.status === 201, `status ${r.status}`);
  const tokenB = r.json?.data?.verificationToken;
  check('A and B receive different tokens', tokenA !== tokenB && Boolean(tokenB));

  // ---------------------------------------------------------------- verify: negatives
  section('Verify: ownership must be proven by the TXT token');
  r = await verify(A);
  check('no DNS records at all -> not verified, status FAILED', r.status === 200 && r.json?.data?.verified === false && r.json.data.status === 'FAILED' && r.json.data.check?.ownership?.ok === false, JSON.stringify(r.json?.data && { s: r.json.data.status, v: r.json.data.verified }));
  check('failure message names the TXT record to add', (r.json?.message || '').includes(`_gojulex-verify.${domA}`), r.json?.message);
  check('FAILED domain does not resolve to a store', (await resolveHost(domA)).status === 404);
  check('FAILED domain: tls-allowed -> 404', (await tlsAllowed(domA)).status === 404);

  await dns(sa, 'TXT', `_gojulex-verify.${domA}`, ['wrong-token-value']);
  await dns(sa, 'CNAME', domA, [EDGE_HOST]); // routing right, ownership wrong
  r = await verify(A);
  check('wrong TXT value (routing correct) -> still NOT verified', r.json?.data?.verified === false && r.json.data.status === 'FAILED', JSON.stringify(r.json?.data?.status));
  check('mismatch is reported as a value mismatch', /does not match/i.test(r.json?.message || ''), r.json?.message);
  check('CNAME alone never verifies ownership; resolve -> 404', (await resolveHost(domA)).status === 404);

  await dns(sa, 'TXT', `_gojulex-verify.${domA}`, [tokenB]); // B's valid token on A's domain
  r = await verify(A);
  check('another tenant\'s token placed on A\'s domain does not verify A', r.json?.data?.verified === false);
  await dns(sa, 'TXT', `_gojulex-verify.${domB}`, [tokenA]);
  r = await verify(B);
  check('A\'s token placed on B\'s domain does not verify B', r.json?.data?.verified === false);
  await dns(sa, 'TXT', `_gojulex-verify.${domB}`, null);
  await dns(sa, 'CNAME', domA, null);
  await dns(sa, 'TXT', `_gojulex-verify.${domA}`, null);

  // ---------------------------------------------------------------- verify: positives
  section('Verify: TXT proves ownership, routing reported separately');
  await dns(sa, 'TXT', `_gojulex-verify.${domA}`, ['unrelated=1', tokenA]);
  r = await verify(A);
  check('correct TXT token among other TXT values -> VERIFIED', r.json?.data?.verified === true && r.json.data.status === 'VERIFIED', JSON.stringify(r.json?.data && { s: r.json.data.status }));
  check('no CNAME/A yet: ownership verified but routingOk=false, reported separately', r.json?.data?.routingOk === false && r.json.data.check?.routing?.ok === false && r.json.data.check.ownership.ok === true);
  check('message explains routing is not set up (not "all done")', /routing is not set up/i.test(r.json?.message || ''), r.json?.message);
  check('verifiedAt is set and url is exposed', Boolean(r.json?.data?.verifiedAt) && r.json.data.url === `https://${domA}`);
  const tlsAuto = r.json?.data?.tls?.autoConfigured === true;
  if (tlsAuto) check('TLS_AUTO=1: honest "issued automatically once routing points here" wording', /issued automatically once routing points here/i.test(r.json.data.tls.message), r.json.data.tls.message);
  else check('TLS_AUTO unset: UI text says a certificate must be set up, never claims HTTPS is live', r.json?.data?.tls?.state === 'MANUAL' && /certificate/i.test(r.json.data.tls.message) && !/issued automatically|is live|secured/i.test(r.json.data.tls.message), r.json?.data?.tls?.message);

  r = await resolveHost(domA);
  const slugA = A.subdomain.split('.')[0];
  check('VERIFIED domain resolves to A\'s store (slug)', r.status === 200 && r.json?.data?.slug === slugA && r.json.data.name?.length > 0, JSON.stringify(r.json));
  check('resolve exposes no tenant ids / tokens', !JSON.stringify(r.json).includes(A.tenantId) && !JSON.stringify(r.json).includes(tokenA));
  check('tls-allowed -> 200 for the verified domain', (await tlsAllowed(domA)).status === 200);
  check('tls-allowed needs no auth and is exact-match: other casing of same host OK', (await tlsAllowed(domA.toUpperCase())).status === 200);

  section('tls-allowed for platform store subdomains');
  check('unknown store slug on the platform domain is refused', (await tlsAllowed('nosuchstore123456.go.julex.shop')).status === 404);
  check('reserved slug ("admin") on the platform domain is refused', (await tlsAllowed('admin.go.julex.shop')).status === 404);
  check('nested label under a store subdomain is refused', (await tlsAllowed(`x.${A.subdomain}`)).status === 404);

  section('Host resolution cannot be spoofed');
  for (const h of [`www.${domA}`, `evil.${domA}`, `${domA}.attacker.example.com`, `x${domA}`, `${domA.replace('shop-a', 'shop-aa')}`, domB, 'luxestudio.in', 'example.com', '', 'localhost', EDGE_HOST, 'go.julex.shop', A.subdomain]) {
    const rr = await resolveHost(h);
    check(`resolve "${h || '(empty)'}" -> 404`, rr.status === 404, `status ${rr.status} ${JSON.stringify(rr.json)}`);
    if (h && !h.includes(' ')) {
      // An EXISTING store's own platform subdomain is approved for on-demand HTTPS ({slug}.<STORE_DOMAIN_ROOT>);
      // everything else (spoofed hosts, unknown slugs, other domains) must be refused.
      const tt = await tlsAllowed(h);
      const expected = h === A.subdomain ? 200 : 404;
      check(`tls-allowed "${h}" -> ${expected}`, tt.status === expected, `status ${tt.status}`);
    }
  }
  check('tls-allowed with no domain -> 404', (await call('GET', '/domains/tls-allowed')).status === 404);
  check('tls-allowed with repeated domain params (array) -> 404', (await call('GET', `/domains/tls-allowed?domain=${domA}&domain=${domB}`)).status === 404);
  check('resolve with repeated host params (array) -> 404', (await call('GET', `/domains/resolve?host=${domA}&host=${domB}`)).status === 404);
  r = await callWithHost('/domains/resolve', domA);
  check('Host-header fallback: Host=<verified domain> -> 200', r.status === 200 && r.json?.data?.slug === slugA, `status ${r.status}`);
  r = await callWithHost('/domains/resolve', domB);
  check('Host-header fallback: Host=<unverified domain> -> 404', r.status === 404, `status ${r.status}`);
  r = await callWithHost(`/domains/resolve?host=${encodeURIComponent(domB)}`, domA);
  check('explicit ?host wins over the Host header (no mixing)', r.status === 404, `status ${r.status}`);

  // DB tamper defence: status alone (without a matching verified hostname) must never route
  await prisma.tenant.update({ where: { id: B.tenantId }, data: { customDomainStatus: 'VERIFIED' } });
  check('row flagged VERIFIED but never verified for this hostname does NOT resolve', (await resolveHost(domB)).status === 404 && (await tlsAllowed(domB)).status === 404);
  await prisma.tenant.update({ where: { id: B.tenantId }, data: { customDomainStatus: 'FAILED' } });
  check('B status reports an unproven domain as not verified', (await status(B)).json?.data?.verified === false);
  await prisma.tenant.update({ where: { id: B.tenantId }, data: { customDomainStatus: 'VERIFIED', customDomainVerifiedFor: domA } });
  check('row whose verified hostname differs from the stored hostname does NOT resolve', (await resolveHost(domB)).status === 404);
  await prisma.tenant.update({ where: { id: B.tenantId }, data: { customDomainStatus: 'FAILED', customDomainVerifiedFor: null } });

  // ---------------------------------------------------------------- routing detection
  section('Routing detection (CNAME / A / chain)');
  await dns(sa, 'CNAME', domA, [EDGE_HOST]);
  r = await verify(A);
  check('CNAME -> edge hostname: routingOk=true via CNAME', r.json?.data?.routingOk === true && r.json.data.check?.routing?.via === 'CNAME', JSON.stringify(r.json?.data?.check?.routing));
  await dns(sa, 'CNAME', domA, ['cdn.some-provider.example.net']);
  await dns(sa, 'CNAME', 'cdn.some-provider.example.net', [EDGE_HOST + '.']);
  r = await verify(A);
  check('CNAME chain ending at the edge hostname counts as routed', r.json?.data?.routingOk === true, JSON.stringify(r.json?.data?.check?.routing));
  await dns(sa, 'CNAME', domA, ['somewhere-else.example.net']);
  await dns(sa, 'CNAME', 'somewhere-else.example.net', null);
  r = await verify(A);
  check('CNAME to another host: not routed (still VERIFIED)', r.json?.data?.routingOk === false && r.json.data.verified === true);
  await dns(sa, 'CNAME', domA, null);
  await dns(sa, 'A', domA, [EDGE_IP]);
  r = await verify(A);
  check('A record = PLATFORM_EDGE_IP: routingOk=true via A', r.json?.data?.routingOk === true && r.json.data.check?.routing?.via === 'A', JSON.stringify(r.json?.data?.check?.routing));
  await dns(sa, 'A', domA, ['198.51.100.99']);
  r = await verify(A);
  check('A record to a foreign IP: not routed', r.json?.data?.routingOk === false);
  await dns(sa, 'A', domA, null);

  section('TXT removed after verification');
  await dns(sa, 'TXT', `_gojulex-verify.${domA}`, null);
  r = await verify(A);
  check('verified domain stays VERIFIED if the TXT later disappears, but says so', r.json?.data?.verified === true && Boolean(r.json.data.lastError), JSON.stringify(r.json?.data && { v: r.json.data.verified, e: r.json.data.lastError }));
  await dns(sa, 'TXT', `_gojulex-verify.${domA}`, [tokenA]);

  // ---------------------------------------------------------------- plan lapse
  section('Plan lapse stops serving');
  const subBefore = await prisma.subscription.findUnique({ where: { tenantId: A.tenantId } });
  await prisma.subscription.update({ where: { tenantId: A.tenantId }, data: { expiresAt: new Date(Date.now() - 86400000) } });
  check('expired plan: resolve -> 404', (await resolveHost(domA)).status === 404);
  check('expired plan: tls-allowed -> 404', (await tlsAllowed(domA)).status === 404);
  r = await verify(A);
  check('expired plan: verify -> 403 upgrade message', r.status === 403 && r.json?.code === 'PLAN_UPGRADE_REQUIRED', `status ${r.status}`);
  await prisma.subscription.update({ where: { tenantId: A.tenantId }, data: { expiresAt: subBefore.expiresAt } });
  check('plan restored: resolve -> 200 again', (await resolveHost(domA)).status === 200);

  // ---------------------------------------------------------------- remove + reclaim
  section('Remove, stale claims, verified claims');
  r = await call('DELETE', '/domains/custom', { token: A.token });
  check('A removes its domain -> 200', r.status === 200 && r.json?.success === true, `status ${r.status}`);
  check('removed domain no longer resolves / no TLS', (await resolveHost(domA)).status === 404 && (await tlsAllowed(domA)).status === 404);
  r = await status(A);
  check('A status shows no domain, no records, no token afterwards', r.json?.data?.domain === null && r.json.data.records.length === 0 && r.json.data.verificationToken === null);
  check('second delete -> 404', (await call('DELETE', '/domains/custom', { token: A.token })).status === 404);
  await call('DELETE', '/domains/custom', { token: B.token }); // B drops domB first (one domain per store)
  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domA } });
  check('after removal B can claim the freed domain (needs its own proof)', r.status === 201, `status ${r.status}`);
  const tokenB2 = r.json?.data?.verificationToken;
  check('removed claim\'s old token is not reused', tokenB2 && tokenB2 !== tokenA);
  await call('DELETE', '/domains/custom', { token: B.token });

  // stale pending claim of B (domB) can be taken over by A; fresh one cannot
  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domB } });
  check('B re-adds domB (pending)', r.status === 201 || r.status === 200);
  r = await call('POST', '/domains/custom', { token: A.token, body: { domain: domB } });
  check('fresh pending claim cannot be taken over -> 409', r.status === 409, `status ${r.status}`);
  await prisma.tenant.update({ where: { id: B.tenantId }, data: { customDomainAddedAt: new Date(Date.now() - 30 * 86400000) } });
  r = await call('POST', '/domains/custom', { token: A.token, body: { domain: domB } });
  check('pending claim older than the TTL (never proven) can be re-claimed by another store', r.status === 201, `status ${r.status} ${JSON.stringify(r.json)}`);
  check('the previous (stale) holder lost the claim', (await status(B)).json?.data?.domain === null);
  const tokenA2 = r.json?.data?.verificationToken;
  await dns(sa, 'TXT', `_gojulex-verify.${domB}`, [tokenA2]);
  r = await verify(A);
  check('new claimant proves ownership with its own token -> VERIFIED', r.json?.data?.verified === true);
  await prisma.tenant.update({ where: { id: A.tenantId }, data: { customDomainAddedAt: new Date(Date.now() - 365 * 86400000) } });
  r = await call('POST', '/domains/custom', { token: B.token, body: { domain: domB } });
  check('a VERIFIED claim is never taken over, however old -> 409', r.status === 409, `status ${r.status}`);
  check('VERIFIED holder still resolves after the takeover attempt', (await resolveHost(domB)).status === 200);

  // ---------------------------------------------------------------- rate limit
  section('Verify rate limit (per tenant)');
  r = await call('POST', '/domains/custom', { token: D.token, body: { domain: `shop-d-${RUN}.example.com` } });
  check('D adds a domain', r.status === 201);
  let first429 = 0; let okBefore = 0; let retryAfter = null; let body429 = null;
  for (let i = 1; i <= 40; i++) {
    const v = await verify(D);
    if (v.status === 429) { first429 = i; retryAfter = v.headers.get('retry-after'); body429 = v.json; break; }
    if (v.status === 200) okBefore++;
  }
  check('hammering verify eventually gets 429', first429 > 1, `first429=${first429}`);
  check('429 carries Retry-After and a clear message', Number(retryAfter) > 0 && /try again/i.test(body429?.message || ''), `retry-after=${retryAfter}`);
  check('lookups before the limit were served normally', okBefore === first429 - 1, `ok=${okBefore} first429=${first429}`);
  r = await verify(B); // B has no domain now -> 404 (not 429): limit is per tenant
  check('rate limit is per tenant (another tenant is not throttled)', r.status !== 429, `status ${r.status}`);

  section('Audit trail');
  const audits = await prisma.auditLog.findMany({ where: { tenantId: { in: [A.tenantId, B.tenantId] }, action: { startsWith: 'CUSTOM_DOMAIN_' } }, select: { action: true } });
  const kinds = new Set(audits.map((x) => x.action));
  check('add / verify / remove are recorded in the audit log', kinds.has('CUSTOM_DOMAIN_ADDED') && kinds.has('CUSTOM_DOMAIN_VERIFIED') && kinds.has('CUSTOM_DOMAIN_REMOVED'), [...kinds].join(','));

  await cleanup(sa);
  summary();
}

async function cleanup(sa) {
  section('Cleanup (own test data only)');
  try {
    if (sa) await call('DELETE', '/domains/__test/dns-mock', { token: sa.token });
    if (!prisma) { ({ prisma } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'db.js')).href)); }
    const users = await prisma.user.findMany({ where: { email: { in: created.emails } }, select: { tenantId: true } });
    const tenantIds = [...new Set([...created.tenantIds, ...users.map((u) => u.tenantId).filter(Boolean)])];
    if (tenantIds.length) {
      await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenantIds } } }).catch(() => {});
      await prisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } }).catch(() => {});
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } }).catch((e) => log('  note: tenant cleanup: ' + e.message));
    }
    await prisma.user.deleteMany({ where: { email: { in: created.emails } } }).catch(() => {});
    for (const id of created.planIds) {
      await prisma.subscription.deleteMany({ where: { planId: id } }).catch(() => {});
      await prisma.plan.delete({ where: { id } }).catch((e) => log('  note: plan cleanup: ' + e.message));
    }
    const left = await prisma.tenant.count({ where: { id: { in: tenantIds } } });
    log(`  removed users=${created.emails.length} tenants=${tenantIds.length} plans=${created.planIds.length} (tenants left: ${left})`);
    await prisma.$disconnect();
  } catch (e) { log('  note: DB cleanup skipped (' + e.message + ')'); }
}

function summary() {
  log(`\n==== ${passed} passed, ${failed} failed ====`);
  if (failures.length) { log('FAILED:'); failures.forEach((f) => log('  - ' + f)); }
  process.exitCode = failed ? 1 : 0;
}

main().catch(async (e) => { console.error('Test run crashed:', e); await cleanup().catch(() => {}); process.exit(2); });
