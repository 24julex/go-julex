import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../db.js';
import { requireMerchantAdmin } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';

// ----------------------------------------------------------------------------
// Online plan payments via Razorpay (plain REST + HMAC — no SDK dependency).
//
// Env (all optional; when absent the app keeps working and payment endpoints
// answer 503):
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET  - API credentials (order creation + checkout signature)
//   RAZORPAY_WEBHOOK_SECRET               - webhook signature secret
//   RAZORPAY_API_BASE                     - override for tests (default https://api.razorpay.com/v1)
//
// Security rules:
//   * the tenant is ALWAYS derived from the verified session token, never the body
//   * a subscription is activated only after a verified HMAC signature
//     (browser callback) or a verified webhook, and at most once per order
// ----------------------------------------------------------------------------
const router = Router();

const NOT_CONFIGURED = { success: false, message: 'Online payments are not configured yet.' };
const keyId = () => String(process.env.RAZORPAY_KEY_ID || '').trim();
const keySecret = () => String(process.env.RAZORPAY_KEY_SECRET || '').trim();
const webhookSecret = () => String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
const isConfigured = () => Boolean(keyId() && keySecret());

const hmacHex = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const safeEqualHex = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

// The ONLY place that talks to Razorpay. Tests point RAZORPAY_API_BASE at a mock.
const razorpayRequest = async (method, path, body) => {
  const base = (process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1').replace(/\/$/, '');
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${keyId()}:${keySecret()}`).toString('base64')
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json?.error?.description || `Razorpay request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return json;
};

const monthsFor = (plan) => {
  switch (plan.billingPeriod) {
    case 'MONTHLY': return 1;
    case 'SIX_MONTH': return 6;
    case 'ONE_YEAR': return 12;
    case 'TWO_YEAR': return 24;
    default: return 1;
  }
};

// Mirrors the Super Admin activation (store.js /super-admin/activate): the
// subscription becomes ACTIVE with an expiry, the store becomes PUBLISHED and
// planTier follows the plan's billing period. A store a Super Admin has
// SUSPENDED stays suspended (payment must not override an enforcement action).
//
// Idempotent: the PlanOrder is flipped CREATED -> PAID with a conditional
// update, and only the caller that wins that flip activates the subscription.
const settleOrder = async (order, paymentId) => {
  const claimed = await prisma.planOrder.updateMany({
    where: { id: order.id, status: { not: 'PAID' } },
    data: { status: 'PAID', providerPaymentId: paymentId || null, paidAt: new Date() }
  });
  if (claimed.count === 0) return { activated: false, alreadyPaid: true };
  try {
    return await activateFor(order, paymentId);
  } catch (error) {
    // Hand the order back so a retry (webhook redelivery / user retry) can activate it
    await prisma.planOrder.updateMany({ where: { id: order.id }, data: { status: 'CREATED', providerPaymentId: null, paidAt: null } }).catch(() => {});
    throw error;
  }
};

const activateFor = async (order, paymentId) => {
  const plan = await prisma.plan.findUnique({ where: { id: order.planId } });
  const tenant = await prisma.tenant.findUnique({ where: { id: order.tenantId } });
  if (!plan || !tenant) throw new Error('Plan or store no longer exists.');

  const now = new Date();
  const existing = await prisma.subscription.findUnique({ where: { tenantId: order.tenantId } });
  // Renewal of the same live plan extends from the current expiry instead of losing paid days
  const base = existing?.status === 'ACTIVE' && existing.planId === plan.id && existing.expiresAt && new Date(existing.expiresAt) > now
    ? new Date(existing.expiresAt) : new Date(now);
  const expiresAt = new Date(base);
  expiresAt.setMonth(expiresAt.getMonth() + (order.months || monthsFor(plan)));
  const paymentMetaJson = JSON.stringify({
    paymentProvider: 'RAZORPAY',
    providerOrderId: order.providerOrderId,
    paymentRef: paymentId || null,
    amountPaise: order.amountPaise,
    verifiedAt: now.toISOString()
  });
  await prisma.subscription.upsert({
    where: { tenantId: order.tenantId },
    create: { tenantId: order.tenantId, planId: plan.id, status: 'ACTIVE', selectedAt: now, activatedAt: now, expiresAt, paymentMetaJson },
    update: { planId: plan.id, status: 'ACTIVE', activatedAt: now, expiresAt, paymentMetaJson }
  });
  if (String(tenant.status || '').toUpperCase() !== 'SUSPENDED') {
    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: 'PUBLISHED', planTier: plan.billingPeriod } });
  }
  await prisma.auditLog.create({
    data: {
      tenantId: tenant.id,
      actorEmail: 'razorpay',
      action: 'PLAN_PAYMENT_VERIFIED',
      entityType: 'TENANT',
      entityId: tenant.id,
      detailsJson: JSON.stringify({ planId: plan.id, providerOrderId: order.providerOrderId, paymentId: paymentId || null, amountPaise: order.amountPaise })
    }
  }).catch(() => {});
  return { activated: true, alreadyPaid: false, expiresAt };
};

// GET /api/payments/config — public. Never exposes the secret.
router.get('/config', (req, res) => {
  const configured = isConfigured();
  res.json({ success: true, configured, keyId: configured ? keyId() : null });
});

// POST /api/payments/create-order — merchant. Body: { planId } only.
router.post('/create-order', rateLimit({ windowMs: 5 * 60 * 1000, max: 40 }), requireMerchantAdmin, async (req, res) => {
  if (!isConfigured()) return res.status(503).json(NOT_CONFIGURED);
  try {
    const tenantId = req.tenantId;
    if (!tenantId) return res.status(400).json({ success: false, message: 'No store selected.' });
    const planId = String(req.body?.planId || '');
    const plan = planId ? await prisma.plan.findUnique({ where: { id: planId } }) : null;
    if (!plan || !plan.isActive) return res.status(404).json({ success: false, message: 'Plan not found.' });
    if (!(plan.priceInr > 0) || plan.allowsPublish === false) {
      return res.status(400).json({ success: false, message: 'This plan cannot be purchased online.' });
    }
    const amountPaise = Math.round(plan.priceInr * 100);
    const rzp = await razorpayRequest('POST', '/orders', {
      amount: amountPaise,
      currency: 'INR',
      receipt: `gj_${crypto.randomBytes(8).toString('hex')}`,
      notes: { tenantId, planId: plan.id }
    });
    if (!rzp?.id || typeof rzp.id !== 'string') throw new Error('Payment provider returned no order id.');
    await prisma.planOrder.create({
      data: {
        tenantId, userId: req.user?.id || null, planId: plan.id,
        providerOrderId: rzp.id, amountPaise, months: monthsFor(plan)
      }
    });
    // Record the choice (never downgrades an ACTIVE subscription)
    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (sub?.status !== 'ACTIVE') {
      await prisma.subscription.upsert({
        where: { tenantId },
        create: { tenantId, planId: plan.id, status: 'PAYMENT_PENDING', selectedAt: new Date() },
        update: { planId: plan.id, status: 'PAYMENT_PENDING', selectedAt: new Date() }
      });
    }
    return res.json({
      success: true,
      data: {
        orderId: rzp.id, amount: amountPaise, currency: 'INR', keyId: keyId(),
        plan: { id: plan.id, name: plan.name, priceINR: plan.priceInr }
      }
    });
  } catch (error) {
    console.error('Create payment order error:', error.message);
    return res.status(502).json({ success: false, message: 'Could not start the payment. Please try again shortly.' });
  }
});

// POST /api/payments/verify — merchant. Browser callback from Razorpay Checkout.
router.post('/verify', rateLimit({ windowMs: 5 * 60 * 1000, max: 40 }), requireMerchantAdmin, async (req, res) => {
  if (!isConfigured()) return res.status(503).json(NOT_CONFIGURED);
  try {
    const orderId = String(req.body?.razorpay_order_id || '');
    const paymentId = String(req.body?.razorpay_payment_id || '');
    const signature = String(req.body?.razorpay_signature || '');
    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ success: false, message: 'Payment details are incomplete.' });
    }
    const order = await prisma.planOrder.findUnique({ where: { providerOrderId: orderId } });
    // Same answer for "does not exist" and "belongs to someone else"
    if (!order || order.tenantId !== req.tenantId) {
      return res.status(404).json({ success: false, message: 'Payment order not found.' });
    }
    if (!safeEqualHex(hmacHex(keySecret(), `${orderId}|${paymentId}`), signature)) {
      return res.status(400).json({ success: false, message: 'Payment verification failed.' });
    }
    const plan = await prisma.plan.findUnique({ where: { id: order.planId } });
    if (!plan || Math.round(plan.priceInr * 100) !== order.amountPaise) {
      return res.status(409).json({ success: false, message: 'The plan price changed during checkout. Please contact support on WhatsApp 99404 15353 with your payment id.' });
    }
    const result = await settleOrder(order, paymentId);
    const sub = await prisma.subscription.findUnique({ where: { tenantId: order.tenantId } });
    return res.json({
      success: true,
      message: result.alreadyPaid ? 'This payment was already applied to your plan.' : 'Payment verified. Your plan is active.',
      data: { status: sub?.status, planId: sub?.planId, activatedAt: sub?.activatedAt, expiresAt: sub?.expiresAt, alreadyApplied: result.alreadyPaid }
    });
  } catch (error) {
    console.error('Verify payment error:', error);
    return res.status(500).json({ success: false, message: 'Could not verify the payment. If you were charged, contact support on WhatsApp 99404 15353.' });
  }
});

// POST /api/payments/webhook — Razorpay server-to-server. Signature is
// HMAC_SHA256(raw body, RAZORPAY_WEBHOOK_SECRET); the raw body is captured by
// the JSON parser's `verify` hook in index.js (req.rawBody).
router.post('/webhook', async (req, res) => {
  const secret = webhookSecret();
  if (!secret) return res.status(503).json(NOT_CONFIGURED);
  try {
    const raw = req.rawBody;
    const signature = String(req.headers['x-razorpay-signature'] || '');
    if (!raw || !signature || !safeEqualHex(hmacHex(secret, raw), signature)) {
      return res.status(400).json({ success: false, message: 'Invalid signature.' });
    }
    const event = req.body?.event;
    if (event !== 'payment.captured' && event !== 'order.paid') return res.json({ success: true, ignored: true });
    const payment = req.body?.payload?.payment?.entity || {};
    const orderId = payment.order_id || req.body?.payload?.order?.entity?.id;
    if (!orderId) return res.json({ success: true, ignored: true });
    const order = await prisma.planOrder.findUnique({ where: { providerOrderId: String(orderId) } });
    if (!order) return res.json({ success: true, ignored: true }); // not one of ours
    if (payment.amount !== undefined && Number(payment.amount) !== order.amountPaise) {
      console.error('Razorpay webhook amount mismatch for', orderId);
      return res.status(400).json({ success: false, message: 'Amount mismatch.' });
    }
    if (payment.status && payment.status !== 'captured') return res.json({ success: true, ignored: true });
    const result = await settleOrder(order, payment.id);
    return res.json({ success: true, activated: result.activated });
  } catch (error) {
    console.error('Razorpay webhook error:', error);
    // 5xx makes Razorpay retry; settleOrder is idempotent so retries are safe
    return res.status(500).json({ success: false, message: 'Webhook processing failed.' });
  }
});

export default router;
