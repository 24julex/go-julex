import bcrypt from 'bcryptjs';
import { prisma } from './db.js';

async function bootstrap() {
  await prisma.plan.upsert({
    where: { id: 'plan_free_preview' },
    update: {},
    create: {
      id: 'plan_free_preview',
      name: 'Free Preview',
      description: 'Build and preview a store before publishing.',
      priceInr: 0,
      billingPeriod: 'FREE',
      allowsPublish: false,
      featuresJson: JSON.stringify(['Store draft', 'Theme preview', 'Product setup'])
    }
  });
  // Paid monthly plans. `update: {}` so a Super Admin's later edits (price,
  // features, limits) are never overwritten by a restart.
  const paidPlans = [
    {
      id: 'plan_starter', name: 'Starter', priceInr: 999, sortOrder: 1,
      description: 'Everything you need to launch your first online store.',
      productLimit: 100, customDomain: false, isPopular: false, badge: null,
      features: ['Publish your store live', '0% platform & transaction fee', 'Up to 100 products', 'Free go.julex.shop subdomain', 'Full storefront theme builder', 'Cash on delivery checkout']
    },
    {
      id: 'plan_business', name: 'Business', priceInr: 1999, sortOrder: 2,
      description: 'For growing brands that want their own domain and more room.',
      productLimit: 1000, customDomain: true, isPopular: true, badge: 'Most Popular',
      features: ['Everything in Starter', 'Up to 1,000 products', 'Custom domain support', 'Coupons & discount campaigns', 'GST invoice templates', 'Priority support']
    },
    {
      id: 'plan_pro_enterprise', name: 'Pro Enterprise', priceInr: 3499, sortOrder: 3,
      description: 'High-volume stores with unlimited catalogue and premium support.',
      productLimit: null, customDomain: true, isPopular: false, badge: 'Best for Scale',
      features: ['Everything in Business', 'Unlimited products', 'Custom domain support', 'Advanced analytics', 'Team accounts', 'Dedicated onboarding & support']
    }
  ];
  for (const { features, ...p } of paidPlans) {
    await prisma.plan.upsert({
      where: { id: p.id },
      update: {},
      create: { ...p, billingPeriod: 'MONTHLY', allowsPublish: true, isActive: true, featuresJson: JSON.stringify(features) }
    });
  }
  await prisma.masterInvoiceTemplate.upsert({
    where: { id: 'tpl_classic_tax_a4' },
    // Align the slug with seed.js / the frontend catalog on volumes created
    // before they agreed, so the demo seed's slug-keyed upserts find this row.
    update: { slug: 'classic-tax-a4' },
    create: {
      id: 'tpl_classic_tax_a4',
      name: 'Classic A4',
      slug: 'classic-tax-a4',
      description: 'Basic print layout. Merchant legal and tax details must be configured.',
      isPublished: true,
      tierAccess: 'FREE',
      defaultLayoutJson: JSON.stringify({ headerStyle: 'split_left_right', accentColor: '#A87A00', showTaxBreakdown: false, defaultTerms: '' })
    }
  });
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '');
  if (!email || !password) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 16) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL must be valid and BOOTSTRAP_ADMIN_PASSWORD must have at least 16 characters.');
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    await prisma.user.create({
      data: { email, name: 'Platform Administrator', passwordHash: await bcrypt.hash(password, 12), role: 'SUPER_ADMIN', emailVerified: true }
    });
    console.log('Initial platform administrator created.');
  }
}

bootstrap().catch((error) => {
  console.error('Bootstrap failed:', error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
