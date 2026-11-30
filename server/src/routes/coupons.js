import express from 'express';
import { prisma } from '../db.js';
import { requireAdmin, optionalAuth, tenantScope } from '../middleware/auth.js';

const router = express.Router();

// Tenant lookup by subdomain (accepts slug or full domain forms)
const findTenantBySub = async (sub) => {
  const clean = String(sub || '').toLowerCase()
    .replace(/\.go\.julex\.shop$/, '').replace(/\.gojulex\.com$/, '').replace(/^store_/, '');
  if (!clean) return null;
  const all = await prisma.tenant.findMany();
  const norm = (v) => String(v || '').toLowerCase()
    .replace(/\.go\.julex\.shop$/, '').replace(/\.gojulex\.com$/, '').replace(/^store_/, '');
  return all.find((t) => norm(t.subdomain) === clean || norm(t.id) === clean) || null;
};

// usageLimit: null / '' / undefined -> unlimited; otherwise a positive whole number. Returns { ok, value }.
const parseUsageLimit = (raw) => {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  const n = Number(raw);
  if (typeof raw === 'object' || typeof raw === 'boolean' || !Number.isSafeInteger(n) || n < 1) return { ok: false };
  return { ok: true, value: n };
};

// GET /api/coupons?subdomain=xyz (Active coupons — scoped to ONE store when
// a subdomain is given; coupons are per-store, never platform-wide)
router.get('/', optionalAuth, async (req, res) => {
  try {
    const where = { isActive: true };
    if (req.query.subdomain) {
      const tenant = await findTenantBySub(req.query.subdomain);
      where.tenantId = tenant ? tenant.id : '__none__';
    } else if (req.user) {
      Object.assign(where, tenantScope(req));
    } else {
      return res.status(400).json({ success: false, message: 'Store subdomain is required.' });
    }
    const coupons = await prisma.coupon.findMany({ where, orderBy: { createdAt: 'desc' } });
    const now = new Date();
    const validCoupons = coupons.filter((c) => !c.expiresAt || new Date(c.expiresAt) > now);
    return res.json({ success: true, count: validCoupons.length, data: validCoupons });
  } catch (error) {
    console.error('Fetch active coupons error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve available coupons.' });
  }
});

// GET /api/coupons/public/:subdomain — storefront promo banner shows only
// the real coupons this store's owner created
router.get('/public/:subdomain', async (req, res) => {
  try {
    const tenant = await findTenantBySub(req.params.subdomain);
    if (!tenant) return res.json({ success: true, data: [] });
    const coupons = await prisma.coupon.findMany({
      where: { tenantId: tenant.id, isActive: true },
      orderBy: { createdAt: 'desc' }
    });
    const now = new Date();
    const valid = coupons
      .filter((c) => !c.expiresAt || new Date(c.expiresAt) > now)
      .map((c) => ({
        code: c.code,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderAmount: c.minOrderAmount,
        maxDiscountAmount: c.maxDiscountAmount
      }));
    return res.json({ success: true, data: valid });
  } catch (error) {
    console.error('Public store coupons error:', error);
    return res.json({ success: true, data: [] });
  }
});

// GET /api/coupons/all (Admin Only: Fetch all coupons including inactive & analytics)
router.get('/all', requireAdmin, async (req, res) => {
  try {
    const coupons = await prisma.coupon.findMany({
      where: tenantScope(req),
      orderBy: { createdAt: 'desc' }
    });

    return res.json({
      success: true,
      count: coupons.length,
      data: coupons
    });
  } catch (error) {
    console.error('Admin fetch coupons error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve coupon registry.' });
  }
});

// POST /api/coupons (Admin Only: Create new coupon)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const {
      code,
      description,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      expiresAt,
      isActive,
      usageLimit
    } = req.body;

    const cleanCode = code?.trim().toUpperCase();
    if (!cleanCode) {
      return res.status(400).json({ success: false, message: 'Coupon code is required.' });
    }

    if (!description?.trim()) {
      return res.status(400).json({ success: false, message: 'Coupon description is required.' });
    }

    const value = Number(discountValue);
    if (isNaN(value) || value <= 0) {
      return res.status(400).json({ success: false, message: 'Discount value must be greater than 0.' });
    }

    if (discountType === 'PERCENT' && value > 90) {
      return res.status(400).json({ success: false, message: 'Percentage discount cannot exceed 90%.' });
    }

    const limit = parseUsageLimit(usageLimit);
    if (!limit.ok) {
      return res.status(400).json({ success: false, message: 'Usage limit must be a whole number of at least 1 (leave empty for unlimited).' });
    }

    const existing = await prisma.coupon.findUnique({
      where: { code: cleanCode }
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: `Coupon code "${cleanCode}" already exists. Please use a unique code or update the existing one.`
      });
    }

    const newCoupon = await prisma.coupon.create({
      data: {
        code: cleanCode,
        tenantId: req.tenantId || null,
        description: description.trim(),
        discountType: discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
        discountValue: value,
        minOrderAmount: Number(minOrderAmount) || 0,
        maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        usageLimit: limit.value
      }
    });

    return res.status(201).json({
      success: true,
      message: `Privilege coupon "${newCoupon.code}" created successfully.`,
      data: newCoupon
    });
  } catch (error) {
    console.error('Create coupon error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create coupon: ' + error.message });
  }
});

// PUT /api/coupons/:id (Admin Only: Update coupon details or toggle active status)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const identifier = req.params.id;
    const {
      code,
      description,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      expiresAt,
      isActive,
      usageLimit
    } = req.body;

    const existing = await prisma.coupon.findFirst({
      where: {
        OR: [{ id: identifier }, { code: identifier.toUpperCase() }]
      }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Coupon not found in registry.' });
    }
    if (req.user.role !== 'SUPER_ADMIN' && existing.tenantId !== req.tenantId) {
      return res.status(404).json({ success: false, message: 'Coupon not found.' });
    }

    // Same rules as POST: numeric value > 0, percent capped at 90. The type may change in the
    // same request, so a percent cap is checked against the EFFECTIVE type + value.
    const bad = (message) => res.status(400).json({ success: false, message });
    const effectiveType = discountType ? (discountType === 'FIXED' ? 'FIXED' : 'PERCENT') : existing.discountType;
    if (discountValue !== undefined) {
      const value = typeof discountValue === 'string' && !discountValue.trim() ? NaN : Number(discountValue);
      if (typeof discountValue === 'object' || typeof discountValue === 'boolean' || !Number.isFinite(value) || value <= 0) {
        return bad('Discount value must be greater than 0.');
      }
    }
    if ((discountValue !== undefined || discountType) && effectiveType === 'PERCENT') {
      const value = discountValue !== undefined ? Number(discountValue) : existing.discountValue;
      if (value > 90) return bad('Percentage discount cannot exceed 90%.');
    }
    if (minOrderAmount !== undefined && minOrderAmount !== null && minOrderAmount !== '' && (typeof minOrderAmount === 'object' || !Number.isFinite(Number(minOrderAmount)) || Number(minOrderAmount) < 0)) {
      return bad('Minimum order amount must be a number of 0 or more.');
    }
    if (maxDiscountAmount !== undefined && maxDiscountAmount !== null && maxDiscountAmount !== '' && (typeof maxDiscountAmount === 'object' || !Number.isFinite(Number(maxDiscountAmount)) || Number(maxDiscountAmount) < 0)) {
      return bad('Maximum discount must be a number of 0 or more.');
    }
    const limit = parseUsageLimit(usageLimit);
    if (!limit.ok) return bad('Usage limit must be a whole number of at least 1 (leave empty for unlimited).');

    const updateData = {};
    if (usageLimit !== undefined) updateData.usageLimit = limit.value;
    if (code) updateData.code = code.trim().toUpperCase();
    if (description !== undefined) updateData.description = description.trim();
    if (discountType) updateData.discountType = discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
    if (discountValue !== undefined) updateData.discountValue = Number(discountValue);
    if (minOrderAmount !== undefined) updateData.minOrderAmount = Number(minOrderAmount);
    if (maxDiscountAmount !== undefined) {
      updateData.maxDiscountAmount = maxDiscountAmount ? Number(maxDiscountAmount) : null;
    }
    if (expiresAt !== undefined) {
      updateData.expiresAt = expiresAt ? new Date(expiresAt) : null;
    }
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);

    const updated = await prisma.coupon.update({
      where: { id: existing.id },
      data: updateData
    });

    return res.json({
      success: true,
      message: `Coupon "${updated.code}" updated successfully.`,
      data: updated
    });
  } catch (error) {
    console.error('Update coupon error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update coupon.' });
  }
});

// DELETE /api/coupons/:id (Admin Only: Delete coupon)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const identifier = req.params.id;

    const existing = await prisma.coupon.findFirst({
      where: {
        OR: [{ id: identifier }, { code: identifier.toUpperCase() }]
      }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Coupon not found.' });
    }
    if (req.user.role !== 'SUPER_ADMIN' && existing.tenantId !== req.tenantId) {
      return res.status(404).json({ success: false, message: 'Coupon not found.' });
    }

    await prisma.coupon.delete({ where: { id: existing.id } });

    return res.json({
      success: true,
      message: `Coupon "${existing.code}" removed from registry.`
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete coupon.' });
  }
});

// POST /api/coupons/validate (Public: Validate promo code against current cart valuation)
// PUT /api/coupons/:code — Admin: update coupon (status, terms)
router.put('/:code', requireAdmin, async (req, res) => {
  try {
    const { code } = req.params;
    const { isActive, discountValue, minOrderAmount, maxDiscountAmount, expiresAt, description } = req.body;
    const cleanCode = code?.trim().toUpperCase();
    const existing = await prisma.coupon.findUnique({ where: { code: cleanCode } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Coupon not found.' });
    }
    if (req.user.role !== 'SUPER_ADMIN' && existing.tenantId !== req.tenantId) {
      return res.status(404).json({ success: false, message: 'Coupon not found.' });
    }
    const updated = await prisma.coupon.update({
      where: { code: cleanCode },
      data: {
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
        ...(discountValue !== undefined ? { discountValue: Number(discountValue) } : {}),
        ...(minOrderAmount !== undefined ? { minOrderAmount: Number(minOrderAmount) || 0 } : {}),
        ...(maxDiscountAmount !== undefined ? { maxDiscountAmount: Number(maxDiscountAmount) || null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
        ...(description !== undefined ? { description } : {})
      }
    });
    return res.json({ success: true, message: `Coupon ${cleanCode} updated.`, data: { code: updated.code, isActive: updated.isActive } });
  } catch (error) {
    console.error('Update coupon error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update coupon.' });
  }
});

router.post('/validate', async (req, res) => {
  try {
    const { code, cartTotal, subdomain } = req.body;
    const cleanCode = code?.trim().toUpperCase();

    if (!cleanCode) {
      return res.status(400).json({ success: false, message: 'Please provide a coupon code.' });
    }

    // Coupons belong to a store: the store context is REQUIRED and the lookup is
    // scoped to that tenant. Without it a caller could probe every store's codes.
    if (!subdomain) {
      return res.status(400).json({ success: false, message: 'Store context is required to apply a promo code.' });
    }
    const tenant = await findTenantBySub(subdomain);
    const tenantIdFilter = tenant ? tenant.id : '__none__';

    // Code strings are globally unique, so another store's code is simply not
    // found here: "unknown code", "other store's code" and "unknown store" all
    // produce the byte-identical 404 below.
    const coupon = await prisma.coupon.findFirst({
      where: { code: cleanCode, isActive: true, tenantId: tenantIdFilter }
    });

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: `Promo code "${cleanCode}" is invalid or expired.`
      });
    }

    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      return res.status(400).json({
        success: false,
        message: `Promo code "${cleanCode}" expired on ${new Date(coupon.expiresAt).toLocaleDateString()}.`
      });
    }

    if (coupon.usageLimit != null && coupon.usageCount >= coupon.usageLimit) {
      return res.status(400).json({
        success: false,
        message: `Promo code "${cleanCode}" has reached its usage limit.`
      });
    }

    const currentTotal = Math.max(0, Number(cartTotal) || 0);
    if (coupon.minOrderAmount > 0 && currentTotal < coupon.minOrderAmount) {
      const needed = coupon.minOrderAmount - currentTotal;
      return res.status(400).json({
        success: false,
        message: `Code "${cleanCode}" requires a minimum order of ₹${coupon.minOrderAmount.toLocaleString('en-IN')}. Add ₹${needed.toLocaleString('en-IN')} more to qualify.`
      });
    }

    let calculatedDiscount = 0;
    if (coupon.discountType === 'PERCENT') {
      calculatedDiscount = (currentTotal * coupon.discountValue) / 100;
      if (coupon.maxDiscountAmount && calculatedDiscount > coupon.maxDiscountAmount) {
        calculatedDiscount = coupon.maxDiscountAmount;
      }
    } else {
      calculatedDiscount = Math.min(coupon.discountValue, currentTotal);
    }

    return res.json({
      success: true,
      data: {
        code: coupon.code,
        label: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        calculatedDiscount,
        minOrderAmount: coupon.minOrderAmount,
        maxDiscountAmount: coupon.maxDiscountAmount
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to validate coupon.' });
  }
});

export default router;
