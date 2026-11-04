// ----------------------------------------------------
// Custom-domain DNS helpers (Node built-in dns/promises only, no dependencies).
//
//  * hostname validation / normalisation
//  * the exact DNS records a merchant must create
//  * real lookups (TXT / CNAME / A) with a hard timeout
//  * an injectable in-memory resolver for TESTS ONLY (DNS_VERIFY_MOCK=1, never
//    honoured when NODE_ENV=production)
// ----------------------------------------------------
import { Resolver } from 'node:dns/promises';
import { timingSafeEqual } from 'node:crypto';

export const VERIFY_PREFIX = '_gojulex-verify';
export const MAX_DOMAIN_LENGTH = 253;

// Hostnames the platform itself serves; a merchant can never claim these (or anything under them).
const BUILTIN_PLATFORM_DOMAINS = ['go.julex.shop', 'julex.shop', 'gojulex.shop', 'gojulex.com'];

// TLDs that are reserved / non-routable on the public internet.
const BLOCKED_TLDS = new Set(['localhost', 'local', 'internal', 'test', 'example', 'invalid', 'lan', 'home', 'corp', 'intranet', 'arpa', 'onion']);

// A few common two-level public suffixes, only used to guess "is this an apex domain" for UI hints.
const TWO_LEVEL_SUFFIXES = new Set(['co.in', 'org.in', 'net.in', 'firm.in', 'gen.in', 'ind.in', 'ac.in', 'co.uk', 'org.uk', 'com.au', 'co.nz', 'co.za', 'com.sg', 'com.br']);

export const edgeHostname = () => String(process.env.EDGE_HOSTNAME || 'edge.gojulex.shop').trim().toLowerCase().replace(/\.$/, '');
export const edgeIp = () => String(process.env.PLATFORM_EDGE_IP || '').trim() || null;
export const tlsAutoConfigured = () => process.env.TLS_AUTO === '1';

export const platformDomains = () => {
  const extra = String(process.env.PLATFORM_DOMAINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const edge = edgeHostname();
  const edgeParent = edge.split('.').length > 2 ? edge.split('.').slice(1).join('.') : edge;
  return [...new Set([...BUILTIN_PLATFORM_DOMAINS, edge, edgeParent, ...extra])];
};

export const isPlatformHost = (host) =>
  platformDomains().some((d) => host === d || host.endsWith(`.${d}`));

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Strict hostname validation. Returns { domain } (lowercased) or { error }.
 * Rejects schemes, paths, ports, userinfo, wildcards, IPs, IDN (must be punycode),
 * trailing dots, single-label names, reserved TLDs and the platform's own domains.
 */
export const validateCustomDomain = (input, { allowPlatform = false } = {}) => {
  if (typeof input !== 'string') return { error: 'Enter a domain name, for example shop.mybrand.com.' };
  const raw = input.trim();
  if (!raw) return { error: 'Enter a domain name, for example shop.mybrand.com.' };
  if (raw.length > MAX_DOMAIN_LENGTH) return { error: 'That domain name is too long (maximum 253 characters).' };
  if (/\s/.test(raw)) return { error: 'A domain name cannot contain spaces.' };
  if (raw.includes('://') || /^[a-z][a-z0-9+.-]*:/i.test(raw) && raw.includes('/')) return { error: 'Enter only the domain name, without http:// or https://.' };
  if (raw.includes('/') || raw.includes('?') || raw.includes('#') || raw.includes('\\')) return { error: 'Enter only the domain name, without a path or query.' };
  if (raw.includes('@')) return { error: 'Enter only the domain name (no user@ part).' };
  if (raw.includes(':')) return { error: 'Enter only the domain name, without a port.' };
  if (raw.includes('*')) return { error: 'Wildcard domains are not supported.' };
  if (/[^\x00-\x7F]/.test(raw)) return { error: 'Internationalised domains must be entered in punycode (xn--…) form.' };
  if (raw.endsWith('.')) return { error: 'Remove the trailing dot from the domain name.' };

  const domain = raw.toLowerCase();
  const labels = domain.split('.');
  if (labels.length < 2) return { error: 'Enter a full domain such as shop.mybrand.com.' };
  for (const l of labels) {
    if (!l) return { error: 'The domain name has an empty part (two dots in a row).' };
    if (l.length > 63) return { error: 'Each part of a domain name can be at most 63 characters.' };
    if (!LABEL_RE.test(l)) return { error: 'Use only letters, numbers and hyphens in each part of the domain (no leading/trailing hyphen, no underscores).' };
  }
  const tld = labels[labels.length - 1];
  if (/^[0-9]+$/.test(tld)) return { error: 'IP addresses are not allowed - enter a domain name.' };
  if (!/^[a-z]{2,}$/.test(tld) && !/^xn--[a-z0-9-]+$/.test(tld)) return { error: 'The domain ending (for example .com or .in) is not valid.' };
  if (BLOCKED_TLDS.has(tld)) return { error: `".${tld}" domains are reserved and cannot be connected.` };
  if (!allowPlatform && isPlatformHost(domain)) return { error: 'That hostname belongs to Go Julex and cannot be used as a custom domain.' };
  return { domain };
};

export const isLikelyApex = (domain) => {
  const labels = domain.split('.');
  if (labels.length === 2) return true;
  return labels.length === 3 && TWO_LEVEL_SUFFIXES.has(labels.slice(1).join('.'));
};

/** The DNS records the merchant must create for a domain + token. */
export const buildRecords = (domain, token) => {
  const edge = edgeHostname();
  const ip = edgeIp();
  const apex = isLikelyApex(domain);
  const records = [
    {
      key: 'txt', type: 'TXT', purpose: 'ownership', required: true,
      name: `${VERIFY_PREFIX}.${domain}`, value: token,
      help: 'Proves you control the domain. Required - this is what verifies it.'
    },
    {
      key: 'cname', type: 'CNAME', purpose: 'routing', required: !ip || !apex, alternativeTo: ip ? 'a' : null,
      name: domain, value: edge,
      help: apex
        ? 'Most DNS providers do not allow a CNAME on a root (apex) domain - use the A record below, or an ALIAS/ANAME record pointing to this hostname.'
        : 'Sends visitors to Go Julex. Use either this CNAME or the A record below.'
    }
  ];
  if (ip) {
    records.push({
      key: 'a', type: 'A', purpose: 'routing', required: apex, alternativeTo: 'cname',
      name: domain, value: ip,
      help: 'Alternative to the CNAME - use this for a root (apex) domain.'
    });
  }
  return records;
};

// ---------------------------------------------------------------------------
// Resolver (real or mock)
// ---------------------------------------------------------------------------
export const mockEnabled = () => process.env.DNS_VERIFY_MOCK === '1' && process.env.NODE_ENV !== 'production';

const mockStore = new Map(); // `${TYPE}:${name}` -> string[]
export const mockSet = (type, name, values) => {
  if (!mockEnabled()) throw new Error('DNS mock is disabled');
  const key = `${String(type).toUpperCase()}:${String(name).toLowerCase().replace(/\.$/, '')}`;
  if (values === null || values === undefined) mockStore.delete(key);
  else mockStore.set(key, (Array.isArray(values) ? values : [values]).map(String));
};
export const mockClear = () => { if (mockEnabled()) mockStore.clear(); };

const notFound = (name) => Object.assign(new Error(`queryTxt ENOTFOUND ${name}`), { code: 'ENOTFOUND' });

const withTimeout = (promise, ms, label) => {
  let timer;
  const t = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(`DNS lookup timed out (${label})`), { code: 'ETIMEOUT' })), ms); });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
};

let sharedResolver = null;
const getResolver = (timeoutMs) => {
  if (!sharedResolver) {
    sharedResolver = new Resolver({ timeout: timeoutMs, tries: 2 });
    const servers = String(process.env.DNS_RESOLVERS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (servers.length) { try { sharedResolver.setServers(servers); } catch { /* keep system resolvers */ } }
  }
  return sharedResolver;
};

// Returns string[] or throws an error with .code (ENOTFOUND / ENODATA / ETIMEOUT / ...)
const query = async (type, name, timeoutMs) => {
  if (mockEnabled()) {
    const hit = mockStore.get(`${type}:${name.toLowerCase().replace(/\.$/, '')}`);
    if (!hit) throw notFound(name);
    return hit;
  }
  const r = getResolver(Math.max(1000, Math.floor(timeoutMs / 2)));
  if (type === 'TXT') return (await withTimeout(r.resolveTxt(name), timeoutMs, `TXT ${name}`)).map((chunks) => chunks.join(''));
  if (type === 'CNAME') return withTimeout(r.resolveCname(name), timeoutMs, `CNAME ${name}`);
  if (type === 'A') return withTimeout(r.resolve4(name), timeoutMs, `A ${name}`);
  throw new Error(`Unsupported record type ${type}`);
};

const NO_RECORD = new Set(['ENOTFOUND', 'ENODATA', 'NXDOMAIN', 'NODATA']);

// Run a lookup; missing records give [] (a normal answer), anything else (timeout, SERVFAIL) is reported.
const safe = async (type, name, timeoutMs, errors) => {
  try { return await query(type, name, timeoutMs); } catch (e) {
    if (NO_RECORD.has(e?.code)) return [];
    errors.push(`${type} ${name}: ${e?.code || e?.message || 'lookup failed'}`);
    return [];
  }
};

const normHost = (h) => String(h || '').toLowerCase().replace(/\.$/, '');

const tokenEquals = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Check a domain. Never throws.
 *   ownership: { ok, found: string[] }   - TXT at _gojulex-verify.<domain> contains the token
 *   routing:   { ok, via: 'CNAME'|'A'|null, cname: string[], a: string[], expectedCname, expectedIp }
 *   errors:    transient resolver problems (timeouts, SERVFAIL) - NOT "record missing"
 */
export const checkDomain = async (domain, token, { timeoutMs = Number(process.env.DNS_TIMEOUT_MS) || 5000 } = {}) => {
  const errors = [];
  const edge = edgeHostname();
  const ip = edgeIp();

  const [txt, cname0, a] = await Promise.all([
    safe('TXT', `${VERIFY_PREFIX}.${domain}`, timeoutMs, errors),
    safe('CNAME', domain, timeoutMs, errors),
    safe('A', domain, timeoutMs, errors)
  ]);

  // Follow a CNAME chain a few hops so  www -> shop.some-cdn.com -> edge.gojulex.shop  still counts.
  let chain = cname0.map(normHost);
  let cur = chain;
  for (let i = 0; i < 4 && cur.length && !chain.includes(edge); i++) {
    const next = await safe('CNAME', cur[0], timeoutMs, errors);
    cur = next.map(normHost);
    chain = chain.concat(cur);
  }

  const txtClean = txt.map((v) => String(v).trim().replace(/^"|"$/g, ''));
  const ownershipOk = Boolean(token) && txtClean.some((v) => tokenEquals(v, token));

  let edgeIps = ip ? [ip] : [];
  if (!edgeIps.length && !mockEnabled()) edgeIps = await safe('A', edge, timeoutMs, errors);
  else if (!edgeIps.length) edgeIps = mockStore.get(`A:${edge}`) || [];

  const viaCname = chain.includes(edge);
  const viaA = a.length > 0 && edgeIps.length > 0 && a.some((x) => edgeIps.includes(x));
  return {
    ownership: { ok: ownershipOk, found: txtClean },
    routing: {
      ok: viaCname || viaA,
      via: viaCname ? 'CNAME' : (viaA ? 'A' : null),
      cname: chain,
      a,
      expectedCname: edge,
      expectedIp: ip || (edgeIps[0] ?? null)
    },
    errors
  };
};
