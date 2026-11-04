import { Router } from 'express';
import { prisma } from '../db.js';
import { makeSlug, validateSlug, uniqueSlug } from '../utils/slug.js';

const router = Router();

// GET /api/handles/check?slug=mybrand
// PUBLIC availability preview for the landing-page claim bar. Unlike
// /api/domains/check (merchant-only, scoped to the caller's own store) this
// has no tenant context, so it only ever answers "is this handle free?" and
// returns nothing else about existing stores.
router.get('/check', async (req, res) => {
  try {
    const desired = makeSlug(req.query.slug || '');
    if (!desired) return res.json({ success: true, available: false, slug: '', message: 'Enter a store handle.' });
    const err = validateSlug(desired);
    if (err) return res.json({ success: true, available: false, slug: desired, message: err });
    const r = await uniqueSlug(prisma, desired, {});
    if (r.error) return res.json({ success: true, available: false, slug: desired, message: r.error });
    const available = r.slug === desired;
    return res.json({
      success: true,
      available,
      slug: desired,
      message: available ? `"${desired}.go.julex.shop" is available.` : `"${desired}" is already taken.`
    });
  } catch (error) {
    console.error('Handle check error:', error);
    return res.status(500).json({ success: false, message: 'Could not check availability.' });
  }
});

export default router;
