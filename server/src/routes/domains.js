import { Router } from 'express';
import { prisma } from '../db.js';
import { randomBytes } from 'node:crypto';
import { requireMerchantAdmin, requireSuperAdmin } from '../middleware/auth.js';
import { makeSlug, validateSlug, uniqueSlug, normSub } from '../utils/slug.js';
import {
  validateCustomDomain, buildRecords, checkDomain, edgeHostname, edgeIp, tlsAutoConfigured,
  isLikelyApex, mockEnabled, mockSet, mockClear, VERIFY_PREFIX
} from '../utils/dnsVerify.js';

const router = Router();

const slugFromRequest = (v) => makeSlug(v);

// GET /api/domains/check?name=... (or ?slug=...)
// Availability preview for the Domains page — validated AND checked in the DB.
router.get('/check', requireMerchantAdmin, async (req, res) => {
  try {
    const desired = slugFromRequest(req.query.slug || req.query.name || '');
    if (!desired) return res.json({ success: true, available: false, slug: '', message: 'Enter a store name.' });
    const err = validateSlug(desired);
    if (err) return res.json({ success: true, available: false, slug: desired, message: err });
    const r = await uniqueSlug(prisma, desired, { excludeTenantId: req.tenantId });
    if (r.error) return res.json({ success: true, available: false, slug: desired, message: r.error });
    const exact = r.slug === desired;
    return res.json({
      success: true,
      available: exact,
      slug: r.slug,
      subdomain: `${r.slug}.go.julex.shop`,
      message: exact ? `"${r.slug}.go.julex.shop" is available.` : `"${desired}.go.julex.shop" is taken — "${r.slug}.go.julex.shop" is free.`
    });
  } catch (error) {
    console.error('Domain check error:', error);
    return res.status(500).json({ success: false, message: 'Could not check availability.' });
  }
});

// PUT /api/domains/subdomain  { name }
// Store name -> slug -> uniqueness -> {slug}.go.julex.shop saved on the tenant.
// The previous hostname is kept as an alias so old links keep resolving.
router.put('/subdomain', requireMerchantAdmin, async (req, res) => {
  try {
    if (!req.tenantId) {
      return res.status(400).json({ success: false, message: 'No store is selected. Switch to your store first.' });
    }
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ success: false, message: 'Store name is required.' });

    const desired = makeSlug(name);
    const err = validateSlug(desired);
    if (err) return res.status(400).json({ success: false, message: err });

    const r = await uniqueSlug(prisma, desired, { excludeTenantId: req.tenantId });
    if (r.error) return res.status(409).json({ success: false, message: r.error });

    const tenant = await prisma.tenant.findUnique({ where: { id: req.tenantId } });
    if (!tenant) return res.status(404).json({ success: false, message: 'Store not found.' });

    const oldHost = normSub(tenant.subdomain) === r.slug ? null : tenant.subdomain;
    const aliases = (() => {
      try { return tenant.subdomainAliases ? JSON.parse(tenant.subdomainAliases) : []; } catch (e) { return []; }
    })();
    const newSubdomain = `${r.slug}.go.julex.shop`;
    if (oldHost && !aliases.includes(oldHost)) aliases.push(oldHost);

    const updated = await prisma.tenant.update({
      where: { id: tenant.id },
      data: {
        name,
        subdomain: newSubdomain,
        subdomainAliases: aliases.length > 0 ? JSON.stringify(aliases) : null
      }
    });

    return res.json({
      success: true,
      message: `Store identity saved — your Go Julex subdomain is ${newSubdomain}`,
      data: {
        name: updated.name,
        slug: r.slug,
        subdomain: newSubdomain,
        aliases,
        url: `https://${newSubdomain}`
      }
    });
  } catch (error) {
    console.error('Set subdomain error:', error);
    return res.status(500).json({ success: false, message: 'Could not save the store identity.' });
  }
});

// ====================================================================
// CUSTOM DOMAINS  (DNS-verified; see docs/custom-domains.md)
//
//  * Every merchant endpoint derives the tenant from the signed session
//    (req.tenantId). A tenantId / domain in the body or query is never used
//    to pick the tenant.
//  * Only status=VERIFIED rows whose verified hostname equals the stored
//    hostname ever resolve to a tenant (exact, lowercase equality).
// ====================================================================
const PENDING_CLAIM_TTL_MS = (Number(process.env.CUSTOM_DOMAIN_PENDING_TTL_DAYS) || 7) * 24 * 60 * 60 * 1000;
const VERIFY_RATE_MAX = Number(process.env.DOMAIN_VERIFY_RATE_MAX) || 8;       // attempts ...
const VERIFY_RATE_WINDOW_MS = Number(process.env.DOMAIN_VERIFY_RATE_WINDOW_MS) || 5 * 60 * 1000; // ... per window, per tenant

// Tiny fixed-window limiter (single process, like middleware/rateLimit.js).
const makeLimiter = (max, windowMs) => {
  const buckets = new Map();
  return (key) => {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.expiresAt <= now) { b = { count: 0, expiresAt: now + windowMs }; buckets.set(key, b); }
    b.count++;
    if (buckets.size > 5000) for (const [k, v] of buckets) if (v.expiresAt <= now) buckets.delete(k);
    return b.count > max ? Math.max(1, Math.ceil((b.expiresAt - now) / 1000)) : 0; // 0 = allowed, else retry-after seconds
  };
};
const verifyLimiter = makeLimiter(VERIFY_RATE_MAX, VERIFY_RATE_WINDOW_MS);
const publicLimiter = makeLimiter(Number(process.env.DOMAIN_PUBLIC_RATE_MAX) || 600, 60 * 1000);

// Does this tenant's ACTIVE (unexpired) plan include custom domains?
const planAllowsCustomDomain = async (tenantId) => {
  const sub = await prisma.subscription.findUnique({ where: { tenantId }, include: { plan: true } });
  if (!sub || sub.status !== 'ACTIVE') return false;
  if (sub.expiresAt && new Date(sub.expiresAt) <= new Date()) return false;
  return Boolean(sub.plan?.customDomain);
};
const UPGRADE_MESSAGE = 'Custom domains are not included in your current plan. Upgrade to a plan with custom-domain support to connect your own domain.';

const audit = (req, tenantId, action, details) => prisma.auditLog.create({
  data: {
    tenantId, actorId: req.user?.id || 'unknown', actorEmail: req.user?.email || 'merchant', action, entityType: 'TENANT', entityId: tenantId,
    detailsJson: JSON.stringify({ ...details, at: new Date().toISOString() })
  }
}).catch(() => {});

const newToken = () => `gjv-${randomBytes(20).toString('hex')}`;

const tlsInfo = (t, verified) => {
  if (!verified) return { autoConfigured: tlsAutoConfigured(), state: 'NOT_VERIFIED', message: 'HTTPS is only set up after the domain is verified.' };
  if (tlsAutoConfigured()) {
    return { autoConfigured: true, state: 'AUTO', message: 'DNS verified — HTTPS is issued automatically once routing points here.' };
  }
  return {
    autoConfigured: false, state: 'MANUAL',
    message: 'DNS verified. HTTPS needs a certificate for this domain to be set up on the host (automatic issuance is not enabled on this deployment), so the site will not load over HTTPS until that is done.'
  };
};

const serialize = (t, planAllowed, check = null) => {
  const verified = t.customDomainStatus === 'VERIFIED' && t.customDomainVerifiedFor === t.customDomain;
  const domain = t.customDomain || null;
  const status = !domain ? null : (verified ? 'VERIFIED' : (t.customDomainStatus === 'FAILED' ? 'FAILED' : 'PENDING'));
  return {
    domain,
    status,
    verified,
    routingOk: Boolean(domain && verified && t.customDomainRoutingOk),
    likelyApex: domain ? isLikelyApex(domain) : false,
    verificationToken: domain ? t.customDomainToken : null,
    verifyRecordName: domain ? `${VERIFY_PREFIX}.${domain}` : null,
    records: domain && t.customDomainToken ? buildRecords(domain, t.customDomainToken) : [],
    edgeHostname: edgeHostname(),
    edgeIp: edgeIp(),
    addedAt: t.customDomainAddedAt,
    verifiedAt: verified ? t.customDomainVerifiedAt : null,
    lastCheckedAt: t.customDomainCheckedAt,
    lastError: t.customDomainLastError || null,
    url: verified ? `https://${domain}` : null,
    tls: tlsInfo(t, verified),
    planAllowsCustomDomain: planAllowed,
    planMessage: planAllowed ? null : UPGRADE_MESSAGE,
    ...(check ? { check } : {})
  };
};

// Legacy/seeded rows have a customDomain value but never went through verification:
// give them a token and PENDING status (they do NOT route until they verify).
const ensureToken = async (t) => {
  if (!t.customDomain || t.customDomainToken) return t;
  return prisma.tenant.update({
    where: { id: t.id },
    data: { customDomainToken: newToken(), customDomainStatus: 'PENDING', customDomainAddedAt: t.customDomainAddedAt || new Date() }
  });
};

const needTenant = (req, res) => {
  if (!req.tenantId) {
    res.status(400).json({ success: false, message: 'No store is selected. Switch to your store first.' });
    return false;
  }
  return true;
};

// GET /api/domains/custom/status — current custom-domain state + the exact DNS records to add
router.get('/custom/status', requireMerchantAdmin, async (req, res) => {
  try {
    if (!needTenant(req, res)) return;
    let tenant = await prisma.tenant.findUnique({ where: { id: req.tenantId } });
    if (!tenant) return res.status(404).json({ success: false, message: 'Store not found.' });
    tenant = await ensureToken(tenant);
    const allowed = await planAllowsCustomDomain(tenant.id);
    return res.json({ success: true, data: serialize(tenant, allowed) });
  } catch (error) {
    console.error('Custom domain status error:', error);
    return res.status(500).json({ success: false, message: 'Could not load the custom domain status.' });
  }
});

// POST /api/domains/custom  { domain } — claim a domain (PENDING until DNS proves ownership)
router.post('/custom', requireMerchantAdmin, async (req, res) => {
  try {
    if (!needTenant(req, res)) return;
    const tenantId = req.tenantId;
    if (!(await planAllowsCustomDomain(tenantId))) {
      return res.status(403).json({ success: false, code: 'PLAN_UPGRADE_REQUIRED', message: UPGRADE_MESSAGE });
    }
    const v = validateCustomDomain(req.body?.domain);
    if (v.error) return res.status(400).json({ success: false, code: 'INVALID_DOMAIN', message: v.error });
    const domain = v.domain;

    let tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return res.status(404).json({ success: false, message: 'Store not found.' });

    if (tenant.customDomain) {
      if (tenant.customDomain === domain) {
        tenant = await ensureToken(tenant);
        return res.json({ success: true, message: 'This domain is already connected to your store.', data: serialize(tenant, true) });
      }
      return res.status(409).json({ success: false, code: 'ALREADY_HAS_DOMAIN', message: `Your store already has a custom domain (${tenant.customDomain}). Remove it first to connect a different one.` });
    }

    const holder = await prisma.tenant.findFirst({ where: { customDomain: domain, NOT: { id: tenantId } } });
    if (holder) {
      // A VERIFIED claim is never taken over. An unverified claim only blocks others for a limited time,
      // so nobody can squat a brand's domain forever without proving they own it.
      const stale = holder.customDomainStatus !== 'VERIFIED' && holder.customDomainAddedAt
        && Date.now() - new Date(holder.customDomainAddedAt).getTime() > PENDING_CLAIM_TTL_MS;
      if (!stale) {
        return res.status(409).json({ success: false, code: 'DOMAIN_TAKEN', message: 'This domain is already connected to another store.' });
      }
      await prisma.tenant.update({
        where: { id: holder.id },
        data: { customDomain: null, customDomainStatus: null, customDomainToken: null, customDomainAddedAt: null, customDomainVerifiedAt: null, customDomainVerifiedFor: null, customDomainRoutingOk: false, customDomainCheckedAt: null, customDomainLastError: null }
      });
    }

    try {
      tenant = await prisma.tenant.update({
        where: { id: tenantId },
        data: {
          customDomain: domain, customDomainStatus: 'PENDING', customDomainToken: newToken(),
          customDomainAddedAt: new Date(), customDomainVerifiedAt: null, customDomainVerifiedFor: null,
          customDomainRoutingOk: false, customDomainCheckedAt: null, customDomainLastError: null
        }
      });
    } catch (e) {
      if (e?.code === 'P2002') return res.status(409).json({ success: false, code: 'DOMAIN_TAKEN', message: 'This domain is already connected to another store.' });
      throw e;
    }
    await audit(req, tenantId, 'CUSTOM_DOMAIN_ADDED', { domain });
    return res.status(201).json({ success: true, message: 'Domain added. Create the DNS records below, then click "Verify now".', data: serialize(tenant, true) });
  } catch (error) {
    console.error('Add custom domain error:', error);
    return res.status(500).json({ success: false, message: 'Could not add the custom domain.' });
  }
});

// POST /api/domains/custom/verify — real DNS lookup. VERIFIED only if the TXT token matches.
router.post('/custom/verify', requireMerchantAdmin, async (req, res) => {
  try {
    if (!needTenant(req, res)) return;
    const tenantId = req.tenantId;
    const wait = verifyLimiter(tenantId);
    if (wait) {
      res.set('Retry-After', String(wait));
      return res.status(429).json({ success: false, code: 'RATE_LIMITED', message: `Too many verification attempts. DNS changes can take a few minutes to spread - please try again in ${wait} seconds.`, retryAfter: wait });
    }
    let tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return res.status(404).json({ success: false, message: 'Store not found.' });
    if (!tenant.customDomain) return res.status(404).json({ success: false, code: 'NO_DOMAIN', message: 'No custom domain to verify. Add a domain first.' });
    if (!(await planAllowsCustomDomain(tenantId))) {
      return res.status(403).json({ success: false, code: 'PLAN_UPGRADE_REQUIRED', message: UPGRADE_MESSAGE });
    }
    tenant = await ensureToken(tenant);
    const domain = tenant.customDomain;
    const wasVerified = tenant.customDomainStatus === 'VERIFIED' && tenant.customDomainVerifiedFor === domain;

    const r = await checkDomain(domain, tenant.customDomainToken);
    const now = new Date();
    const data = { customDomainCheckedAt: now };
    let message;
    let verifiedNow = false;

    if (r.ownership.ok) {
      verifiedNow = !wasVerified;
      Object.assign(data, {
        customDomainStatus: 'VERIFIED', customDomainVerifiedFor: domain,
        customDomainVerifiedAt: wasVerified ? tenant.customDomainVerifiedAt : now,
        customDomainRoutingOk: r.routing.ok, customDomainLastError: null
      });
      message = r.routing.ok
        ? 'Domain ownership verified and DNS is pointed at Go Julex.'
        : `Domain ownership verified. Traffic routing is not set up yet - add a CNAME to ${edgeHostname()}${edgeIp() ? ` or an A record to ${edgeIp()}` : ''}.`;
    } else if (r.errors.length) {
      // transient resolver trouble (timeout/SERVFAIL): do not change the status
      data.customDomainLastError = `DNS lookup problem: ${r.errors[0]}`;
      message = 'We could not complete the DNS lookup just now. Your status is unchanged - please try again in a minute.';
    } else if (wasVerified) {
      data.customDomainRoutingOk = r.routing.ok;
      data.customDomainLastError = 'The ownership TXT record was not found on this check; the domain stays verified from its earlier check.';
      message = data.customDomainLastError;
    } else {
      data.customDomainStatus = 'FAILED';
      data.customDomainRoutingOk = false;
      data.customDomainLastError = r.ownership.found.length
        ? `A TXT record exists at ${VERIFY_PREFIX}.${domain} but its value does not match your verification token.`
        : `No TXT record found at ${VERIFY_PREFIX}.${domain} yet. DNS changes can take a while to spread - try again shortly.`;
      message = data.customDomainLastError;
    }

    tenant = await prisma.tenant.update({ where: { id: tenantId }, data });
    if (verifiedNow) await audit(req, tenantId, 'CUSTOM_DOMAIN_VERIFIED', { domain, routingOk: r.routing.ok });
    return res.json({
      success: true,
      message,
      data: serialize(tenant, true, {
        ownership: { ok: r.ownership.ok, recordName: `${VERIFY_PREFIX}.${domain}`, foundValues: r.ownership.found.length },
        routing: r.routing,
        dnsErrors: r.errors
      })
    });
  } catch (error) {
    console.error('Verify custom domain error:', error);
    return res.status(500).json({ success: false, message: 'Could not verify the custom domain.' });
  }
});

// DELETE /api/domains/custom — remove the store's custom domain (always allowed)
router.delete('/custom', requireMerchantAdmin, async (req, res) => {
  try {
    if (!needTenant(req, res)) return;
    const tenant = await prisma.tenant.findUnique({ where: { id: req.tenantId } });
    if (!tenant) return res.status(404).json({ success: false, message: 'Store not found.' });
    if (!tenant.customDomain) return res.status(404).json({ success: false, code: 'NO_DOMAIN', message: 'This store has no custom domain.' });
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { customDomain: null, customDomainStatus: null, customDomainToken: null, customDomainAddedAt: null, customDomainVerifiedAt: null, customDomainVerifiedFor: null, customDomainRoutingOk: false, customDomainCheckedAt: null, customDomainLastError: null }
    });
    await audit(req, tenant.id, 'CUSTOM_DOMAIN_REMOVED', { domain: tenant.customDomain });
    return res.json({ success: true, message: `${tenant.customDomain} was disconnected from your store.` });
  } catch (error) {
    console.error('Remove custom domain error:', error);
    return res.status(500).json({ success: false, message: 'Could not remove the custom domain.' });
  }
});

// ---- Host -> tenant (public) ------------------------------------------
// Only a VERIFIED domain whose verified hostname equals the stored hostname (exact,
// lowercase equality) and whose plan still includes custom domains can resolve.
const hostFromInput = (v) => {
  if (typeof v !== 'string') return null;
  const h = v.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const r = validateCustomDomain(h, { allowPlatform: true });
  return r.domain || null;
};
const findVerifiedTenantByHost = async (host) => {
  if (!host) return null;
  const tenant = await prisma.tenant.findFirst({
    where: { customDomain: host, customDomainStatus: 'VERIFIED', customDomainVerifiedFor: host }
  });
  if (!tenant || tenant.customDomain !== host) return null;
  if (!(await planAllowsCustomDomain(tenant.id))) return null;
  return tenant;
};

// GET /api/domains/resolve?host=shop.brand.com — which store does this hostname serve?
// (Falls back to the request's Host header when ?host is not given.)
router.get('/resolve', async (req, res) => {
  try {
    if (publicLimiter(`resolve:${req.ip}`)) return res.status(429).json({ success: false, message: 'Too many requests.' });
    res.set('Cache-Control', 'no-store');
    const host = hostFromInput(typeof req.query.host === 'string' ? req.query.host : req.headers.host);
    const tenant = await findVerifiedTenantByHost(host);
    if (!tenant) return res.status(404).json({ success: false, message: 'No store is connected to this domain.' });
    return res.json({ success: true, data: { slug: normSub(tenant.subdomain), subdomain: tenant.subdomain, name: tenant.name, domain: host } });
  } catch (error) {
    console.error('Resolve host error:', error);
    return res.status(500).json({ success: false, message: 'Could not resolve this domain.' });
  }
});

// GET /api/domains/tls-allowed?domain=shop.brand.com — for Caddy's on-demand TLS `ask` hook.
// 200 only for a VERIFIED custom domain; 404 for everything else (so Caddy never requests
// certificates for arbitrary hostnames pointed at the server).
router.get('/tls-allowed', async (req, res) => {
  try {
    if (publicLimiter(`tls:${req.ip}`)) return res.status(429).end();
    res.set('Cache-Control', 'no-store');
    const host = hostFromInput(typeof req.query.domain === 'string' ? req.query.domain : null);
    // 1) A VERIFIED merchant custom domain
    const tenant = await findVerifiedTenantByHost(host);
    if (tenant) return res.status(200).json({ success: true, allowed: true });
    // 2) {slug}.<STORE_DOMAIN_ROOT> for a store that exists (so the proxy can issue a certificate
    //    per store on demand without wildcard DNS-challenge setup). Unknown slugs are refused.
    const root = String(process.env.STORE_DOMAIN_ROOT || 'go.julex.shop').toLowerCase();
    if (host && host.endsWith(`.${root}`)) {
      const slug = host.slice(0, -(root.length + 1));
      if (/^[a-z0-9]{3,40}$/.test(slug)) {
        const all = await prisma.tenant.findMany({ select: { id: true, subdomain: true } });
        if (all.some((t) => normSub(t.subdomain) === slug)) return res.status(200).json({ success: true, allowed: true });
      }
    }
    return res.status(404).json({ success: false, allowed: false });
  } catch (error) {
    return res.status(500).json({ success: false, allowed: false });
  }
});

// ---- TEST-ONLY DNS injection ---------------------------------------------
// Mounted ONLY when DNS_VERIFY_MOCK=1 and NODE_ENV is not "production"; also needs a super admin
// token. Lets test/test-domains.mjs seed fake DNS answers without touching real DNS.
if (mockEnabled()) {
  console.warn('WARNING: DNS_VERIFY_MOCK=1 - custom-domain DNS lookups are served from an in-memory TEST map. Never use this in production.');
  router.put('/__test/dns-mock', requireSuperAdmin, (req, res) => {
    const { type, name, values } = req.body || {};
    if (!['TXT', 'CNAME', 'A'].includes(String(type).toUpperCase()) || typeof name !== 'string') {
      return res.status(400).json({ success: false, message: 'type (TXT|CNAME|A) and name are required.' });
    }
    mockSet(type, name, values ?? null);
    return res.json({ success: true });
  });
  router.delete('/__test/dns-mock', requireSuperAdmin, (req, res) => { mockClear(); res.json({ success: true }); });
}

export default router;
