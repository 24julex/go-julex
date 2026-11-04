import jwt from 'jsonwebtoken';
import { prisma } from '../db.js';

const DEV_FALLBACK_SECRET = 'gojulex_saas_multi_tenant_super_secret_jwt_key_2026';
// Single source of truth for every JWT this API signs or verifies (sessions AND
// the 2FA challenge token). The public dev fallback is for local development
// only: production refuses to start without a real secret.
export const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? null : DEV_FALLBACK_SECRET);
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET must be set in production.');
  process.exit(1);
}
if (JWT_SECRET === DEV_FALLBACK_SECRET) {
  console.warn('WARNING: JWT_SECRET is not set - using the public development secret. Never run this way outside local development.');
}
if (process.env.NODE_ENV === 'production' && (JWT_SECRET.length < 32 || /change-me|gojulex_saas_multi_tenant_super_secret/i.test(JWT_SECRET))) {
  console.error('FATAL: Configure a unique JWT_SECRET of at least 32 characters before production startup.');
  process.exit(1);
}

export const generateToken = (user, impersonatedTenantId = null) => {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      tenantId: impersonatedTenantId || user.tenantId,
      impersonatedTenantId: impersonatedTenantId || null,
      isImpersonating: Boolean(impersonatedTenantId),
      // Session generation: bumping User.tokenVersion (password change/reset,
      // 2FA enable/disable) invalidates every token issued before it.
      tv: user.tokenVersion || 0
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
};

// Resolves the bearer token to a DB user. Returns { user, decoded } or
// { status, message } - shared by requireAuth (hard 401) and optionalAuth (soft).
const authenticate = async (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { status: 401, message: 'Authentication required. No token provided.' };
  }

  const token = authHeader.split(' ')[1];
  // Signature verification is mandatory - never fall back to jwt.decode,
  // which accepts forged/unsigned tokens (full account takeover)
  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (e) {
    return { status: 401, message: 'Invalid or expired session. Please sign in again.' };
  }

  // Purpose-scoped tokens (2FA challenge, signup ticket) are NOT sessions -
  // a signup ticket carries an email, so without this check it would
  // authenticate as that user.
  if (!decoded || decoded.purpose || (!decoded.id && !decoded.email)) {
    return { status: 401, message: 'Invalid authentication token structure.' };
  }

  let user = null;
  if (decoded.id) {
    user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: { tenant: true }
    });
  }

  if (!user && decoded.email) {
    user = await prisma.user.findUnique({
      where: { email: decoded.email.toLowerCase().trim() },
      include: { tenant: true }
    });
  }

  if (!user) {
    return { status: 401, message: 'User account not found.' };
  }

  // Revoked session: password/2FA changed after this token was issued. Tokens
  // minted before tokenVersion existed carry no `tv` and count as version 0.
  if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
    return { status: 401, message: 'Your session is no longer valid. Please sign in again.' };
  }

  return { user, decoded };
};

const attachSession = (req, { user, decoded }) => {
  req.user = user;
  // Only a super admin can ever act inside another tenant; a tenant claim on
  // any other role's token is ignored rather than trusted.
  req.impersonatedTenantId = user.role === 'SUPER_ADMIN' ? (decoded.impersonatedTenantId || null) : null;
  req.tenantId = req.impersonatedTenantId || user.tenantId || null;
};

export const requireAuth = async (req, res, next) => {
  let session;
  try {
    session = await authenticate(req);
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(401).json({ success: false, message: 'Authentication failed. Please sign in again.' });
  }
  if (!session.user) {
    return res.status(session.status).json({ success: false, message: session.message });
  }
  attachSession(req, session);
  next();
};

/**
 * Restricts access exclusively to Super Admins (role === 'SUPER_ADMIN')
 */
export const requireSuperAdmin = async (req, res, next) => {
  await requireAuth(req, res, () => {
    if (req.user && req.user.role === 'SUPER_ADMIN') {
      next();
    } else {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Super Administrator privileges required.'
      });
    }
  });
};

/**
 * Restricts access to Merchant Owners, Staff, or Super Admin impersonating a merchant.
 * Scopes query by req.tenantId.
 */
export const requireMerchantAdmin = async (req, res, next) => {
  await requireAuth(req, res, () => {
    const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
    const isMerchant = req.user.role === 'MERCHANT_OWNER' || req.user.role === 'MERCHANT_STAFF' || req.user.role === 'ADMIN';

    if (isMerchant && !req.user.tenantId) {
      return res.status(403).json({ success: false, message: 'No store is linked to this account.' });
    }
    if (isSuperAdmin || isMerchant) {
      req.tenantId = req.impersonatedTenantId || req.user.tenantId || null;
      next();
    } else {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Merchant credentials or active tenant scope required.'
      });
    }
  });
};

export const requireAdmin = requireMerchantAdmin;

// Public endpoints that behave differently for a signed-in caller. A missing,
// expired or revoked token just means "anonymous" here - it must never turn a
// public storefront request into a 401.
export const optionalAuth = async (req, res, next) => {
  if (req.headers.authorization) {
    try {
      const session = await authenticate(req);
      if (session.user) attachSession(req, session);
    } catch (error) {
      console.error('optionalAuth error:', error);
    }
  }
  next();
};

// A merchant's tenant comes only from the verified session. A super admin may
// work across tenants unless they explicitly entered an impersonation session.
export const tenantScope = (req) =>
  req.user?.role === 'SUPER_ADMIN' && !req.impersonatedTenantId
    ? {}
    : { tenantId: req.tenantId };

// Cheap, DB-free check used before body parsing: is this a validly signed
// session token of a merchant/super-admin account? Only those may send the very
// large JSON bodies (theme/reel uploads); everyone else gets the small cap.
export const isPrivilegedBearer = (req) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return false;
  try {
    const decoded = jwt.verify(header.slice(7), JWT_SECRET);
    return ['SUPER_ADMIN', 'MERCHANT_OWNER', 'MERCHANT_STAFF', 'ADMIN'].includes(decoded.role) && !decoded.purpose;
  } catch {
    return false;
  }
};
