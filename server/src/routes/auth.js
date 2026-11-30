import express from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../db.js';
import { generateToken, requireAuth, requireSuperAdmin, JWT_SECRET } from '../middleware/auth.js';
import { generateTotpSecret, verifyTotp, totpAuthUrl } from '../utils/totp.js';

const router = express.Router();

// Password policy shared by every place a password is set. Upper bound because
// bcrypt silently ignores everything past 72 bytes.
const passwordProblem = (pw) => {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (Buffer.byteLength(pw) > 72) return 'Password must be at most 72 characters.';
  return null;
};

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// Signup ticket: proof that THIS caller completed the email-OTP step. Issued by
// /otp/verify, required (and bound to the email) by /signup-store. Short-lived so
// a verified, store-less shell can never be adopted later by someone who merely
// knows the address.
const SIGNUP_TICKET_TTL = '30m';
const issueSignupTicket = (user) =>
  jwt.sign({ purpose: 'signup', email: user.email, uid: user.id }, JWT_SECRET, { expiresIn: SIGNUP_TICKET_TTL });
const readSignupTicket = (ticket, email) => {
  if (!ticket || typeof ticket !== 'string') return null;
  try {
    const payload = jwt.verify(ticket, JWT_SECRET);
    if (payload.purpose !== 'signup' || payload.email !== email) return null;
    return payload;
  } catch {
    return null;
  }
};
// An account that is NOT an OTP-created, store-less merchant shell is "registered":
// the signup/OTP endpoints must not reveal (or act on) it.
const isRegisteredAccount = (user) => Boolean(user) && (Boolean(user.tenantId) || user.role !== 'MERCHANT_OWNER');

// OTP codes are echoed back in the response ONLY for local development: needs
// ALLOW_DEV_OTP=1 and is hard-disabled whenever NODE_ENV=production.
const devOtpAllowed = () => process.env.ALLOW_DEV_OTP === '1' && process.env.NODE_ENV !== 'production';

// ----------------------------------------------------
// 1. Dual Login (Super Admin & Merchant)
// ----------------------------------------------------
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { tenant: true }
    });

    if (!user) {
      // Same answer as a wrong password so the endpoint cannot be used to probe for accounts
      await bcrypt.compare(String(password), DUMMY_HASH).catch(() => false); // equalise timing with the wrong-password path
      return res.status(401).json({ success: false, message: 'Invalid credentials. Please verify your email and password.' });
    }

    // Strict credential check — no universal password backdoors.
    // bcrypt.compare alone decides; a null passwordHash (OAuth-only account)
    // can never log in via password.
    const isMatch = user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials. Please verify your email and password.' });
    }

    // Two-factor gate: a TOTP-enabled account never receives its session
    // token from the password step alone. A short-lived challenge token is
    // issued instead and exchanged for the real session at POST /2fa/login.
    if (user.twoFactorEnabled && user.twoFactorSecret) {
      const challenge = jwt.sign(
        { sub: user.id, purpose: '2fa_challenge' },
        JWT_SECRET,
        { expiresIn: '5m' }
      );
      return res.json({ success: true, requiresTwoFactor: true, twoFactorToken: challenge });
    }

    const token = generateToken(user);

    // Audit log if Super Admin
    if (user.role === 'SUPER_ADMIN') {
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorEmail: user.email,
          action: 'SUPER_ADMIN_LOGIN',
          entityType: 'AUTH',
          entityId: user.id,
          ipAddress: req.ip || '127.0.0.1'
        }
      });
    }

    return res.json({
      success: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        avatarUrl: user.avatarUrl,
        twoFactorEnabled: user.twoFactorEnabled,
        tenant: user.tenant || null
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error during authentication.' });
  }
});

// ----------------------------------------------------
// 2. Super Admin Impersonation: "View as Merchant"
// ----------------------------------------------------
router.post('/impersonate', requireSuperAdmin, async (req, res) => {
  try {
    const { tenantId } = req.body;
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Target tenantId is required.' });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { invoiceConfig: true }
    });

    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Target tenant store not found.' });
    }

    // Generate impersonation token with claim
    const impersonationToken = generateToken(req.user, tenant.id);

    // Record in Audit Log
    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        actorId: req.user.id,
        actorEmail: req.user.email,
        action: 'SUPER_ADMIN_IMPERSONATION_START',
        entityType: 'TENANT',
        entityId: tenant.id,
        detailsJson: JSON.stringify({
          tenantName: tenant.name,
          subdomain: tenant.subdomain,
          timestamp: new Date().toISOString()
        }),
        ipAddress: req.ip || '127.0.0.1'
      }
    });

    return res.json({
      success: true,
      token: impersonationToken,
      tenant,
      message: `Now viewing as Merchant: ${tenant.name} (${tenant.subdomain})`
    });
  } catch (error) {
    console.error('Impersonation error:', error);
    return res.status(500).json({ success: false, message: 'Error initiating impersonation session.' });
  }
});

// ----------------------------------------------------
// 3. Stop Impersonation & Return to Super Admin
// ----------------------------------------------------
router.post('/stop-impersonate', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ success: false, message: 'Not in a Super Admin impersonation session.' });
    }

    const standardToken = generateToken(req.user, null);

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        actorEmail: req.user.email,
        action: 'SUPER_ADMIN_IMPERSONATION_END',
        entityType: 'AUTH',
        entityId: req.user.id,
        ipAddress: req.ip || '127.0.0.1'
      }
    });

    return res.json({
      success: true,
      token: standardToken,
      message: 'Impersonation ended. Returned to Master Super Admin console.'
    });
  } catch (error) {
    console.error('Stop impersonate error:', error);
    return res.status(500).json({ success: false, message: 'Error ending impersonation.' });
  }
});

// ----------------------------------------------------
// 4. Get Current User Session (`/api/auth/me`)
// ----------------------------------------------------
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        tenant: {
          include: { invoiceConfig: true }
        }
      }
    });

    return res.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: req.tenantId || user.tenantId,
        isImpersonating: Boolean(req.impersonatedTenantId),
        impersonatedTenantId: req.impersonatedTenantId || null,
        avatarUrl: user.avatarUrl,
        twoFactorEnabled: user.twoFactorEnabled,
        tenant: user.tenant || null
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Error fetching session data.' });
  }
});

// ----------------------------------------------------
// 5. Register Customer Account
// ----------------------------------------------------
router.post('/register', async (req, res) => {
  try {
    const { email, password, name, phone } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
    }

    const pwProblem = passwordProblem(password);
    if (pwProblem) return res.status(400).json({ success: false, message: pwProblem });

    const cleanEmail = email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email: cleanEmail,
        passwordHash,
        name: name.trim(),
        phone: phone || null,
        role: 'USER',
        avatarUrl: null
      }
    });

    const token = generateToken(user);

    return res.status(201).json({
      success: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });
  } catch (error) {
    console.error('Register error:', error);
    return res.status(500).json({ success: false, message: 'Registration failed.' });
  }
});

// ----------------------------------------------------
// OAuth (Google & Microsoft)
// ----------------------------------------------------
const OAUTH_PROVIDERS = {
  google: {
    clientId: () => process.env.GOOGLE_CLIENT_ID,
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
    scope: 'openid email profile'
  },
  microsoft: {
    clientId: () => process.env.MICROSOFT_CLIENT_ID,
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    userInfoUrl: 'https://graph.microsoft.com/oidc/userinfo',
    scope: 'openid email profile'
  }
};

const originUrl = (req) => process.env.APP_URL || `${req.protocol}://${req.get('host')}`;

const findOrCreateOAuthMerchant = async ({ email, name, avatarUrl, provider }) => {
  const cleanEmail = email.toLowerCase().trim();
  let user = await prisma.user.findUnique({ where: { email: cleanEmail }, include: { tenant: true } });
  if (user) {
    // Existing user without a store (e.g. OTP shell) — create their store now
    if (!user.tenantId) {
      const sub = ('oauth' + cleanEmail.split('@')[0]).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || 'oauthstore';
      const tenant = await prisma.tenant.create({
        data: {
          id: `store_${sub}`,
          name: `${(name || 'My Brand').split(' ')[0]}'s Store`,
          subdomain: `${sub}.go.julex.shop`,
          category: 'Custom E-Commerce Store',
          planTier: 'FREE',
          status: 'DRAFT'
        }
      });
      user = await prisma.user.update({
        where: { id: user.id },
        data: { tenantId: tenant.id },
        include: { tenant: true }
      });
    }
    return user;
  }

  const subdomain = ('oauth' + cleanEmail.split('@')[0]).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || 'oauthstore';
  const tenantId = `store_${subdomain}`;
  let tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) {
    try {
      tenant = await prisma.tenant.create({
        data: {
          id: tenantId,
          name: `${(name || 'My Brand').split(' ')[0]}'s Store`,
          subdomain: `${subdomain}.go.julex.shop`,
          category: 'Custom E-Commerce Store',
          planTier: 'FREE',
          status: 'DRAFT'
        }
      });
    } catch (e) {
      if (e.code !== 'P2002') throw e;
      tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    }
  }
  try {
    user = await prisma.user.create({
      data: {
        email: cleanEmail,
        // Random password — this account can only sign in via OAuth
        passwordHash: await bcrypt.hash(randomBytes(24).toString('hex'), 10),
        name: name || provider,
        role: 'MERCHANT_OWNER',
        tenantId: tenant.id,
        avatarUrl: avatarUrl || null
      },
      include: { tenant: true }
    });
  } catch (e) {
    console.error('OAuth user create failed:', e.code, e.meta || e.message);
    throw e;
  }
  return user;
};

const oauthSession = (user) => ({
  success: true,
  token: generateToken(user),
  user: {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    avatarUrl: user.avatarUrl,
    tenantId: user.tenantId,
    tenant: user.tenant || null
  }
});

// A TOTP-protected account must never get a session from a social login —
// that would bypass the second factor entirely.
const twoFactorBlocked = (user) => Boolean(user?.twoFactorEnabled && user?.twoFactorSecret);

// Google Sign-In via Firebase: the frontend signs in with the Firebase SDK
// (Google account chooser) and posts the ID token here. We verify it with
// Google's Identity Toolkit, then create/login the merchant from the verified
// profile — no client secrets in the browser.
router.post('/oauth/firebase-google', async (req, res) => {
  try {
    const { idToken } = req.body || {};
    const apiKey = process.env.FIREBASE_API_KEY;
    if (!idToken || !apiKey) {
      return res.status(503).json({ success: false, message: 'Google sign-in is not configured yet. Please use email and password.' });
    }
    const lookupRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    });
    const data = await lookupRes.json();
    const user = data && data.users && data.users[0];
    if (!user || !user.email || user.emailVerified !== true) {
      // An unverified Firebase email can be claimed by anyone - never log into an existing account with it
      return res.status(401).json({ success: false, message: 'Google sign-in could not be verified. Please try again.' });
    }
    const account = await findOrCreateOAuthMerchant({
      email: user.email,
      name: user.displayName || user.email.split('@')[0],
      avatarUrl: user.photoUrl || null,
      provider: 'google'
    });
    if (twoFactorBlocked(account)) {
      return res.status(403).json({ success: false, message: 'This account has two-factor authentication enabled — please sign in with your email and password.' });
    }
    return res.json(oauthSession(account));
  } catch (error) {
    console.error('Firebase Google sign-in error:', error);
    return res.status(500).json({ success: false, message: 'Google sign-in failed. Please try again.' });
  }
});


// Button click — real redirect when configured, honest
// "not configured" error otherwise (never a fabricated session)
router.post('/oauth/:provider', async (req, res) => {
  const cfg = OAUTH_PROVIDERS[(req.params.provider || '').toLowerCase()];
  if (!cfg) return res.status(400).json({ success: false, message: 'Unsupported provider.' });

  try {
    if (cfg.clientId()) {
      const redirectUri = `${originUrl(req)}/api/auth/oauth/${req.params.provider}/callback`;
      const url = new URL(cfg.authUrl);
      url.searchParams.set('client_id', cfg.clientId());
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', cfg.scope);
      // Always show the real account chooser, never silently reuse a session
      url.searchParams.set('prompt', 'select_account');
      url.searchParams.set('state', randomBytes(12).toString('hex'));
      return res.json({ success: true, mode: 'redirect', url: url.toString() });
    }
    // No OAuth app keys configured — never fabricate accounts or stores.
    const label = req.params.provider === 'google' ? 'Google' : 'Microsoft';
    return res.status(503).json({
      success: false,
      message: `${label} sign-in is not configured yet. Please use email and password.`
    });
  } catch (error) {
    console.error('OAuth error:', error);
    return res.status(500).json({ success: false, message: 'OAuth sign-in failed.' });
  }
});

// Real OAuth callback — exchange code, fetch profile, create/find merchant, bounce to app
router.get('/oauth/:provider/callback', async (req, res) => {
  const provider = (req.params.provider || '').toLowerCase();
  const cfg = OAUTH_PROVIDERS[provider];
  if (!cfg || !cfg.clientId()) {
    return res.redirect(`${originUrl(req)}/admin/login?oauth_error=1`);
  }
  // User closed the chooser or clicked "Cancel" — not an error
  if (req.query.error === 'access_denied' || req.query.error === 'consent_required' || req.query.error === 'login_required') {
    return res.redirect(`${originUrl(req)}/admin/login?oauth_cancelled=1`);
  }
  if (!req.query.code) {
    return res.redirect(`${originUrl(req)}/admin/login?oauth_error=1`);
  }
  try {
    const redirectUri = `${originUrl(req)}/api/auth/oauth/${provider}/callback`;
    const tokenRes = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId(),
        client_secret: process.env[provider === 'google' ? 'GOOGLE_CLIENT_SECRET' : 'MICROSOFT_CLIENT_SECRET'] || '',
        code: req.query.code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri
      })
    });
    const tokens = await tokenRes.json();
    if (!tokens.access_token) throw new Error('token exchange failed');
    const profileRes = await fetch(cfg.userInfoUrl, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    const profile = await profileRes.json();
    const email = profile.email;
    if (!email) throw new Error('no email in profile');
    // Google states whether it verified the address; never trust an unverified one
    if (provider === 'google' && profile.email_verified !== true) throw new Error('email not verified');
    // Microsoft's `email` claim is NOT proof of mailbox ownership (nOAuth: any
    // Entra tenant admin can set it to someone else's address). Only trust it when
    // the ID token carries the explicit "email domain owner verified" signal
    // (`xms_edov`, an optional claim) and was issued for our own app. Without it we
    // refuse - no linking to, logging into, or pre-creating an account by that email.
    if (provider === 'microsoft') {
      const idc = tokens.id_token ? jwt.decode(tokens.id_token) : null; // straight from Microsoft's token endpoint over TLS
      const edov = idc && (idc.xms_edov === true || idc.xms_edov === 1 || idc.xms_edov === '1' || idc.xms_edov === 'true');
      const sameApp = idc && idc.aud === cfg.clientId();
      const sameEmail = idc && String(idc.email || '').toLowerCase().trim() === String(email).toLowerCase().trim();
      if (!(edov && sameApp && sameEmail)) {
        console.warn('Microsoft sign-in refused: email claim is not verified by Microsoft (no xms_edov).');
        return res.redirect(`${originUrl(req)}/admin/login?oauth_error=unverified`);
      }
    }
    const user = await findOrCreateOAuthMerchant({
      email,
      name: profile.name || profile.given_name || email.split('@')[0],
      avatarUrl: profile.picture || null,
      provider
    });
    if (twoFactorBlocked(user)) {
      return res.redirect(`${originUrl(req)}/admin/login?oauth_error=2fa`);
    }
    const session = oauthSession(user);
    const params = new URLSearchParams({ oauth_token: session.token, role: session.user.role });
    return res.redirect(`${originUrl(req)}/login?${params.toString()}`);
  } catch (error) {
    console.error('OAuth callback error:', error);
    return res.redirect(`${originUrl(req)}/admin/login?oauth_error=1`);
  }
});

// Create Store signup: creates the REAL tenant + owner account in the
// database so the merchant can actually log in with email + password.
// ----------------------------------------------------
// Email OTP verification
// ----------------------------------------------------
const { sendMail, otpEmailHtml } = await import('../utils/mailer.js');

const OTP_TTL_MIN = 10;
const OTP_RESEND_COOLDOWN_SEC = 60;
const OTP_MAX_ATTEMPTS = 5;

const genOtp = () => String(randomInt(100000, 1000000)); // CSPRNG, not Math.random

// POST /api/auth/otp/send  { email }
// Creates/updates the account with a fresh OTP. Rate limited.
router.post('/otp/send', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    let user = await prisma.user.findUnique({ where: { email } });
    // One response shape for every outcome (unknown email, pending signup, REGISTERED
    // account) so this endpoint cannot be used to probe who has an account.
    const sentResponse = (mail, devCode) => res.json({
      success: true,
      message: mail.sent
        ? `Verification code sent to ${email}. It expires in ${OTP_TTL_MIN} minutes.`
        : 'Could not send the email right now — please try again shortly.',
      emailSent: mail.sent,
      ...(devCode ? { devCode } : {})
    });
    if (user?.otpLastSentAt && (Date.now() - new Date(user.otpLastSentAt).getTime()) < OTP_RESEND_COOLDOWN_SEC * 1000) {
      return res.status(429).json({ success: false, message: 'Please wait a minute before requesting another code.' });
    }
    if (isRegisteredAccount(user)) {
      // Never create/refresh a signup OTP on a real account. The same cooldown
      // applies (uniform 429) and the genuine owner is told by email instead.
      await prisma.user.update({ where: { id: user.id }, data: { otpLastSentAt: new Date() } });
      await bcrypt.hash(randomBytes(8).toString('hex'), 10); // keep timing close to the real path
      const notice = await sendMail({
        to: email,
        subject: 'Go Julex: someone tried to start a store with your email',
        text: 'Someone asked to start a new Go Julex store using this email address, but it already belongs to an account. Please sign in instead (use "Forgot password" if needed). If this was not you, you can ignore this message.'
      });
      return sentResponse(notice);
    }
    const code = genOtp();
    const otpHash = await bcrypt.hash(code, 10);
    if (!user) {
      user = await prisma.user.create({
        data: { email, passwordHash: await bcrypt.hash(randomBytes(24).toString('hex'), 10), name: email.split('@')[0], role: 'MERCHANT_OWNER' }
      });
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { otpHash, otpExpiresAt: new Date(Date.now() + OTP_TTL_MIN * 60000), otpAttempts: 0, otpLastSentAt: new Date() }
    });
    const mail = await sendMail({
      to: email,
      subject: `Your Go Julex verification code: ${code}`,
      text: `Your Go Julex verification code is ${code}. It expires in ${OTP_TTL_MIN} minutes.`,
      html: otpEmailHtml(code)
    });
    // When SMTP is unavailable (dev), reveal the code in the response so the
    // flow stays testable. NEVER do this in production — gated by NODE_ENV.
    // Dev-only convenience: reveal the code when SMTP is down AND explicitly
    // enabled via ALLOW_DEV_OTP=1 (never set in production).
    const devCode = (!mail.sent && devOtpAllowed()) ? code : undefined;
    return sentResponse(mail, devCode);
  } catch (error) {
    console.error('OTP send error:', error);
    return res.status(500).json({ success: false, message: 'Could not send the verification code.' });
  }
});

// POST /api/auth/otp/verify  { email, code }
// Marks the email verified. Resets attempts; invalidates the OTP.
router.post('/otp/verify', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    const code = String(req.body?.code || '').trim();
    const user = await prisma.user.findUnique({ where: { email } });
    // Every failure (no such email, registered account, no pending code, expired,
    // too many attempts, wrong code) is the same 401 so this endpoint reveals nothing.
    const bad = () => res.status(401).json({ success: false, message: 'Incorrect or expired code. Request a new one.' });
    if (!user || isRegisteredAccount(user) || !user.otpHash || !user.otpExpiresAt) {
      await bcrypt.compare(code, DUMMY_HASH).catch(() => false); // equalise timing
      return bad();
    }
    if (user.otpAttempts >= OTP_MAX_ATTEMPTS || new Date(user.otpExpiresAt) < new Date()) return bad();
    const ok = await bcrypt.compare(code, user.otpHash);
    if (!ok) {
      await prisma.user.update({ where: { id: user.id }, data: { otpAttempts: { increment: 1 } } });
      return bad();
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, otpHash: null, otpExpiresAt: null, otpAttempts: 0 }
    });
    // The ticket (30 min, bound to this email) is what /signup-store requires.
    return res.json({ success: true, message: 'Email verified! Continue creating your store.', signupTicket: issueSignupTicket(user) });
  } catch (error) {
    console.error('OTP verify error:', error);
    return res.status(500).json({ success: false, message: 'Could not verify the code.' });
  }
});

// POST /api/auth/otp/status  { email } — light probe for the UI
router.post('/otp/status', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    // Only the holder of a valid signup ticket (i.e. someone who just proved the
    // mailbox) learns the verified state; everyone else always gets `false`,
    // whether or not the email is known or registered.
    if (!readSignupTicket(req.body?.signupTicket, email)) return res.json({ success: true, verified: false });
    const user = await prisma.user.findUnique({ where: { email } });
    return res.json({ success: true, verified: Boolean(user?.emailVerified) && !isRegisteredAccount(user) });
  } catch (e) {
    return res.json({ success: true, verified: false });
  }
});

// ----------------------------------------------------
// 6b. Forgot / Reset Password (6-digit email code)
// Mirrors the email-verification OTP flow but on dedicated
// fields, so a reset code can never verify an email (or
// vice versa). Unknown emails get the SAME success answer
// so outsiders can't probe which addresses have accounts.
// ----------------------------------------------------
router.post('/forgot-password', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    const genericOk = { success: true, message: `If an account exists for ${email}, a 6-digit reset code is on its way. It expires in ${OTP_TTL_MIN} minutes.` };
    if (!user) return res.json(genericOk);

    // Cooldown is swallowed silently: a 429 here would only ever happen for
    // EXISTING accounts and so reveal them. Same generic answer, no new code.
    if (user.resetOtpLastSentAt && (Date.now() - new Date(user.resetOtpLastSentAt).getTime()) < OTP_RESEND_COOLDOWN_SEC * 1000) {
      return res.json(genericOk);
    }

    const issueResetCode = async () => {
      const code = genOtp();
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetOtpHash: await bcrypt.hash(code, 10),
          resetOtpExpiresAt: new Date(Date.now() + OTP_TTL_MIN * 60000),
          resetOtpAttempts: 0,
          resetOtpLastSentAt: new Date()
        }
      });
      const mail = await sendMail({
        to: email,
        subject: `Your Go Julex password reset code: ${code}`,
        text: `Your Go Julex password reset code is ${code}. It expires in ${OTP_TTL_MIN} minutes. If you didn't request it, ignore this email.`,
        html: otpEmailHtml(code, 'Use this code to set a new password for your Go Julex account.')
      });
      // Dev-only convenience when SMTP is down (same gate as the verify flow).
      return (!mail.sent && devOtpAllowed()) ? code : undefined;
    };
    if (!devOtpAllowed()) {
      // Answer immediately (same latency as the unknown-email path) and do the
      // hashing + mail work afterwards, so response timing cannot reveal the account.
      res.json(genericOk);
      issueResetCode().catch((e) => console.error('Forgot password background error:', e));
      return;
    }
    // (no `emailSent` field: the unknown-email answer cannot carry one, so neither does this)
    const devCode = await issueResetCode();
    return res.json({ ...genericOk, ...(devCode ? { devCode } : {}) });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ success: false, message: 'Could not send the reset code. Please try again.' });
  }
});

// POST /auth/reset-password  { email, code, newPassword }
router.post('/reset-password', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ success: false, message: 'Enter the 6-digit code from your email.' });
    }
    const resetPwProblem = passwordProblem(newPassword);
    if (resetPwProblem) {
      return res.status(400).json({ success: false, message: resetPwProblem });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    // Same 401 for unknown email / no pending code / expired / locked / wrong code.
    const badReset = () => res.status(401).json({ success: false, message: 'Incorrect or expired code. Request a new one.' });
    if (!user || !user.resetOtpHash || !user.resetOtpExpiresAt) {
      await bcrypt.compare(code, DUMMY_HASH).catch(() => false); // equalise timing
      return badReset();
    }
    if (user.resetOtpAttempts >= OTP_MAX_ATTEMPTS || new Date(user.resetOtpExpiresAt) < new Date()) return badReset();
    const ok = await bcrypt.compare(code, user.resetOtpHash);
    if (!ok) {
      await prisma.user.update({ where: { id: user.id }, data: { resetOtpAttempts: { increment: 1 } } });
      return badReset();
    }
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(newPassword, 10),
        tokenVersion: { increment: 1 }, // revoke every session issued before the reset
        resetOtpHash: null,
        resetOtpExpiresAt: null,
        resetOtpAttempts: 0
      }
    });
    return res.json({ success: true, message: 'Password updated! Sign in with your new password.' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ success: false, message: 'Could not reset the password. Please try again.' });
  }
});

// ----------------------------------------------------
// 6c. Account Deletion (merchant self-service, verified
// by a 6-digit email code). Deleting a store owner's
// account removes their ENTIRE store — products, orders,
// coupons, invoice config and staff logins cascade with
// the tenant — so the code proves control of the mailbox.
// Every deletion raises an AdminNotification for the
// super admin portal.
// ----------------------------------------------------
export const notifySuperAdmins = async (type, title, message, meta = null) => {
  try {
    await prisma.adminNotification.create({
      data: { type, title, message, metaJson: meta ? JSON.stringify(meta) : null }
    });
  } catch (e) {
    console.error('[notifySuperAdmins] failed:', e.message);
  }
};

router.post('/delete-account/request', requireAuth, async (req, res) => {
  try {
    if (req.user.role === 'SUPER_ADMIN') {
      return res.status(403).json({ success: false, message: 'Super admin accounts cannot be self-deleted.' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, include: { tenant: true } });
    if (!user) return res.status(404).json({ success: false, message: 'Account not found.' });
    if (user.deleteOtpLastSentAt && (Date.now() - new Date(user.deleteOtpLastSentAt).getTime()) < OTP_RESEND_COOLDOWN_SEC * 1000) {
      return res.status(429).json({ success: false, message: 'Please wait a minute before requesting another code.' });
    }
    const code = genOtp();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        deleteOtpHash: await bcrypt.hash(code, 10),
        deleteOtpExpiresAt: new Date(Date.now() + OTP_TTL_MIN * 60000),
        deleteOtpAttempts: 0,
        deleteOtpLastSentAt: new Date()
      }
    });
    const storeLabel = user.tenant?.name || 'their store';
    const ownsStore = Boolean(user.tenantId) && user.role === 'MERCHANT_OWNER';
    const mail = await sendMail({
      to: user.email,
      subject: `Go Julex account deletion code: ${code}`,
      text: `Your Go Julex account deletion code is ${code}. It expires in ${OTP_TTL_MIN} minutes. Entering it on the settings page PERMANENTLY deletes your account${ownsStore ? ` and your entire store "${storeLabel}"` : ''}. If you didn't request this, ignore this email.`,
      html: otpEmailHtml(code, `Use this code to PERMANENTLY delete your Go Julex account${ownsStore ? ` and your store "${storeLabel}" with all products and orders` : ''}.`)
    });
    const devCode = (!mail.sent && devOtpAllowed()) ? code : undefined;
    return res.json({
      success: true,
      message: mail.sent
        ? `Deletion code sent to ${user.email}. It expires in ${OTP_TTL_MIN} minutes.`
        : 'Could not send the email right now — please try again shortly.',
      emailSent: mail.sent,
      storeName: user.tenant?.name || null,
      ...(devCode ? { devCode } : {})
    });
  } catch (error) {
    console.error('Delete account request error:', error);
    return res.status(500).json({ success: false, message: 'Could not send the deletion code.' });
  }
});

router.post('/delete-account/confirm', requireAuth, async (req, res) => {
  try {
    if (req.user.role === 'SUPER_ADMIN') {
      return res.status(403).json({ success: false, message: 'Super admin accounts cannot be self-deleted.' });
    }
    const code = String(req.body?.code || '').trim();
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ success: false, message: 'Enter the 6-digit code from your email.' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, include: { tenant: true } });
    if (!user) return res.status(404).json({ success: false, message: 'Account not found.' });
    if (!user.deleteOtpHash || !user.deleteOtpExpiresAt) {
      return res.status(400).json({ success: false, message: 'Request a deletion code first.' });
    }
    if (user.deleteOtpAttempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ success: false, message: 'Too many incorrect attempts. Request a new code.' });
    }
    if (new Date(user.deleteOtpExpiresAt) < new Date()) {
      return res.status(400).json({ success: false, message: 'This code has expired. Request a new one.' });
    }
    const ok = await bcrypt.compare(code, user.deleteOtpHash);
    if (!ok) {
      await prisma.user.update({ where: { id: user.id }, data: { deleteOtpAttempts: { increment: 1 } } });
      const left = OTP_MAX_ATTEMPTS - (user.deleteOtpAttempts + 1);
      return res.status(401).json({ success: false, message: `Incorrect code. ${left > 0 ? left + ' attempt(s) left.' : 'Request a new code.'}` });
    }

    // Deleting the store owner's tenant cascades products, orders, coupons,
    // invoice config, subscriptions and the store's other user accounts.
    const ownedStore = user.role === 'MERCHANT_OWNER' ? user.tenant : null;
    const storeName = ownedStore?.name || null;
    const storeSubdomain = ownedStore?.subdomain || null;
    const deletedEmail = user.email;
    const deletedName = user.name;

    // Only the store OWNER's deletion removes the store; a staff/admin member
    // deleting their own login must never take the owner's store down with it.
    if (user.tenantId && user.tenant && user.role === 'MERCHANT_OWNER') {
      await prisma.tenant.delete({ where: { id: user.tenantId } });
    } else {
      await prisma.user.delete({ where: { id: user.id } });
    }

    await notifySuperAdmins(
      'ACCOUNT_DELETED',
      'Merchant account deleted',
      storeName
        ? `The account of ${deletedName} (${deletedEmail}) was deleted by the owner — store "${storeName}"${storeSubdomain ? ` (${storeSubdomain})` : ''} and all its data were removed.`
        : `The account of ${deletedName} (${deletedEmail}) was deleted by the owner.`,
      { email: deletedEmail, name: deletedName, storeName, storeSubdomain }
    );

    return res.json({ success: true, message: 'Your account has been permanently deleted. Goodbye!' });
  } catch (error) {
    console.error('Delete account confirm error:', error);
    return res.status(500).json({ success: false, message: 'Could not delete the account. Please try again.' });
  }
});

router.post('/signup-store', async (req, res) => {
  try {
    const { name, email, password, storeName, category } = req.body || {};
    if (!email || !password || !storeName) {
      return res.status(400).json({ success: false, message: 'Store name, email and password are required.' });
    }
    const cleanEmail = String(email).toLowerCase().trim();
    // The caller must hold the 30-minute signup ticket that /otp/verify issued for
    // THIS email. Knowing the address of a verified shell is not enough.
    const ticket = readSignupTicket(req.body?.signupTicket, cleanEmail);
    if (!ticket) {
      return res.status(403).json({ success: false, message: 'Please verify your email with the OTP code first.', needsVerification: true });
    }
    // Email must be OTP-verified before an account can be created
    const existingUser = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!existingUser?.emailVerified || existingUser.id !== ticket.uid) {
      return res.status(403).json({ success: false, message: 'Please verify your email with the OTP code first.', needsVerification: true });
    }
    // One store per account — a retry after a completed signup must not
    // create a second orphan tenant for the same owner.
    if (existingUser.tenantId) {
      return res.status(409).json({ success: false, message: 'This account already has a store — please sign in instead.' });
    }
    // Only the OTP-created merchant shell may be adopted. Any other verified,
    // store-less account (a customer, a super admin) must never be re-passworded
    // and handed a session by this unauthenticated endpoint.
    if (existingUser.role !== 'MERCHANT_OWNER') {
      return res.status(409).json({ success: false, message: 'An account with this email already exists — please sign in instead.' });
    }
    // A verified shell (created during OTP) is ADOPTED: set the real password
    // and profile instead of rejecting as duplicate.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    const signupPwProblem = passwordProblem(String(password));
    if (signupPwProblem) {
      return res.status(400).json({ success: false, message: signupPwProblem });
    }
    const passwordHash = await bcrypt.hash(String(password), 10);
    if (existingUser) {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: { passwordHash, name: (name && String(name).trim()) || String(storeName).trim() }
      });
    }

    const { makeSlug, validateSlug, uniqueSlug } = await import('../utils/slug.js');
    const desired = makeSlug(storeName);
    const slugErr = validateSlug(desired);
    if (slugErr) return res.status(400).json({ success: false, message: slugErr });
    const uniq = await uniqueSlug(prisma, desired);
    if (uniq.error) return res.status(409).json({ success: false, message: uniq.error });

    const tenant = await prisma.tenant.create({
      data: {
        id: `store_${uniq.slug}`,
        name: String(storeName).trim(),
        subdomain: `${uniq.slug}.go.julex.shop`,
        category: category || 'Custom E-Commerce Store',
        planTier: 'FREE',
        // New stores start UNPUBLISHED — they only go live after plan
        // payment + publishing (legacy stores keep their ACTIVE status).
        status: 'DRAFT'
      }
    });

    // The OTP flow pre-creates a shell account, so the normal path here is
    // ADOPTING it — which must also link the new tenant to the owner,
    // otherwise the merchant lands on a dashboard with no store.
    const user = existingUser
      ? await prisma.user.update({
          where: { id: existingUser.id },
          data: { tenantId: tenant.id },
          include: { tenant: true }
        })
      : await prisma.user.create({
          data: {
            email: cleanEmail,
            passwordHash,
            name: (name && String(name).trim()) || String(storeName).trim(),
            role: 'MERCHANT_OWNER',
            tenantId: tenant.id
          },
          include: { tenant: true }
        });

    // Super admin visibility: every new merchant signup raises a portal
    // notification. Fire-and-forget — never blocks the signup response.
    notifySuperAdmins(
      'MERCHANT_SIGNUP',
      'New merchant account created',
      `${user.name} (${user.email}) just created the store "${tenant.name}" (${tenant.subdomain}).`,
      { email: user.email, name: user.name, storeName: tenant.name, storeSubdomain: tenant.subdomain, tenantId: tenant.id }
    ).catch(() => {});

    return res.status(201).json({
      success: true,
      message: `Store created — ${tenant.subdomain}`,
      token: generateToken(user),
      user: {
        id: user.id, email: user.email, name: user.name, role: user.role,
        tenantId: user.tenantId, tenant: user.tenant
      },
      store: { id: tenant.id, name: tenant.name, subdomain: tenant.subdomain, slug: uniq.slug }
    });
  } catch (error) {
    console.error('Signup-store error:', error);
    return res.status(500).json({ success: false, message: 'Could not create the store. Please try again.' });
  }
});

// ----------------------------------------------------
// 6. Update User Profile
// ----------------------------------------------------
router.put('/profile', requireAuth, async (req, res) => {
  try {
    const { name, phone, address, avatarUrl } = req.body;
    const updateData = {};
    if (name !== undefined) updateData.name = name.trim();
    if (phone !== undefined) updateData.phone = phone || null;
    if (address !== undefined) updateData.address = address || null;
    if (avatarUrl !== undefined) updateData.avatarUrl = avatarUrl || null;

    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: updateData,
      include: { tenant: true }
    });

    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        phone: updated.phone,
        address: updated.address,
        avatarUrl: updated.avatarUrl,
        tenantId: updated.tenantId,
        twoFactorEnabled: updated.twoFactorEnabled,
        tenant: updated.tenant || null
      }
    });
  } catch (error) {
    console.error('Profile update error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update profile.' });
  }
});

// ----------------------------------------------------
// 7. Change Password
// ----------------------------------------------------
router.put('/password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Both current and new password are required.' });
    }

    const changePwProblem = passwordProblem(newPassword);
    if (changePwProblem) {
      return res.status(400).json({ success: false, message: changePwProblem });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);

    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    // Bump the session generation: every other device/token is signed out. The
    // caller gets a fresh token so THIS session stays signed in.
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: { passwordHash: newHash, tokenVersion: { increment: 1 } }
    });

    return res.json({ success: true, message: 'Password changed successfully.', token: generateToken(updated, req.impersonatedTenantId || null) });
  } catch (error) {
    console.error('Password change error:', error);
    return res.status(500).json({ success: false, message: 'Failed to change password.' });
  }
});

// ----------------------------------------------------
// 8. Two-Factor Authentication (TOTP — Google Authenticator)
// ----------------------------------------------------
// POST /auth/2fa/setup — generate a fresh secret + otpauth URL (QR target).
// The account is NOT protected until /2fa/enable verifies a real code.
router.post('/2fa/setup', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: 'Two-factor authentication is already enabled.' });
    }
    const secret = generateTotpSecret();
    await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorSecret: secret, twoFactorEnabled: false }
    });
    return res.json({
      success: true,
      secret,
      otpauthUrl: totpAuthUrl(secret, user.email)
    });
  } catch (error) {
    console.error('2FA setup error:', error);
    return res.status(500).json({ success: false, message: 'Could not start 2FA setup.' });
  }
});

// POST /auth/2fa/enable { code } — confirm the authenticator with one code.
router.post('/2fa/enable', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: 'Two-factor authentication is already enabled.' });
    }
    if (!user.twoFactorSecret) {
      return res.status(400).json({ success: false, message: 'Start the 2FA setup first.' });
    }
    if (!verifyTotp(user.twoFactorSecret, req.body?.code)) {
      return res.status(401).json({ success: false, message: 'That code is not valid. Check your authenticator app and try again.' });
    }
    const secured = await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: true, tokenVersion: { increment: 1 } }
    });
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        actorEmail: user.email,
        action: 'TWO_FACTOR_ENABLED',
        entityType: 'AUTH',
        entityId: user.id,
        ipAddress: req.ip || '127.0.0.1'
      }
    });
    return res.json({ success: true, message: 'Two-factor authentication is now active on your account.', token: generateToken(secured, req.impersonatedTenantId || null) });
  } catch (error) {
    console.error('2FA enable error:', error);
    return res.status(500).json({ success: false, message: 'Could not enable 2FA.' });
  }
});

// POST /auth/2fa/disable { code } — one valid code turns it off.
router.post('/2fa/disable', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: 'Two-factor authentication is not enabled.' });
    }
    if (!verifyTotp(user.twoFactorSecret, req.body?.code)) {
      return res.status(401).json({ success: false, message: 'That code is not valid. Check your authenticator app and try again.' });
    }
    const relaxed = await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: false, twoFactorSecret: null, tokenVersion: { increment: 1 } }
    });
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        actorEmail: user.email,
        action: 'TWO_FACTOR_DISABLED',
        entityType: 'AUTH',
        entityId: user.id,
        ipAddress: req.ip || '127.0.0.1'
      }
    });
    return res.json({ success: true, message: 'Two-factor authentication has been turned off.', token: generateToken(relaxed, req.impersonatedTenantId || null) });
  } catch (error) {
    console.error('2FA disable error:', error);
    return res.status(500).json({ success: false, message: 'Could not disable 2FA.' });
  }
});

// POST /auth/2fa/login { twoFactorToken, code } — second login step.
// Exchanges the short-lived challenge token + a valid TOTP code for the
// real session. A wrong code burns nothing; the challenge stays valid
// until it expires so the user can retry.
router.post('/2fa/login', async (req, res) => {
  try {
    const { twoFactorToken, code } = req.body || {};
    if (!twoFactorToken || !code) {
      return res.status(400).json({ success: false, message: 'Verification code is required.' });
    }
    let payload;
    try {
      payload = jwt.verify(twoFactorToken, JWT_SECRET);
    } catch (e) {
      return res.status(401).json({ success: false, message: 'This sign-in attempt expired. Please sign in again.' });
    }
    if (payload.purpose !== '2fa_challenge') {
      return res.status(401).json({ success: false, message: 'Invalid sign-in challenge.' });
    }
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { tenant: true }
    });
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
      return res.status(400).json({ success: false, message: 'Two-factor is not active on this account.' });
    }
    if (!verifyTotp(user.twoFactorSecret, code)) {
      return res.status(401).json({ success: false, message: 'Incorrect code. Please check your authenticator app and try again.' });
    }
    const token = generateToken(user);
    if (user.role === 'SUPER_ADMIN') {
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorEmail: user.email,
          action: 'SUPER_ADMIN_LOGIN',
          entityType: 'AUTH',
          entityId: user.id,
          ipAddress: req.ip || '127.0.0.1'
        }
      });
    }
    return res.json({
      success: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        avatarUrl: user.avatarUrl,
        twoFactorEnabled: user.twoFactorEnabled,
        tenant: user.tenant || null
      }
    });
  } catch (error) {
    console.error('2FA login error:', error);
    return res.status(500).json({ success: false, message: 'Could not verify the code.' });
  }
});

// ----------------------------------------------------
// 8. List All Users (Super Admin / Admin only)
// ----------------------------------------------------
router.get('/users', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'SUPER_ADMIN' && req.user.role !== 'MERCHANT_OWNER' && req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Admin access required.' });
    }

    // A store-less merchant shell must not fall through to `tenantId: null`,
    // which would list every customer and platform admin account.
    if (req.user.role !== 'SUPER_ADMIN' && !req.tenantId) {
      return res.status(403).json({ success: false, message: 'No store is linked to this account.' });
    }
    const where = req.user.role === 'SUPER_ADMIN' ? {} : { tenantId: req.tenantId };
    const users = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { tenant: { select: { id: true, name: true, subdomain: true } } }
    });

    return res.json({
      success: true,
      count: users.length,
      data: users.map(u => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        phone: u.phone,
        avatarUrl: u.avatarUrl,
        twoFactorEnabled: u.twoFactorEnabled,
        tenantId: u.tenantId,
        tenant: u.tenant,
        createdAt: u.createdAt
      }))
    });
  } catch (error) {
    console.error('List users error:', error);
    return res.status(500).json({ success: false, message: 'Failed to list users.' });
  }
});

export default router;
