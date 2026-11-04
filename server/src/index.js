import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { prisma } from './db.js';
import { rateLimit, failureLimit } from './middleware/rateLimit.js';
import { isPrivilegedBearer } from './middleware/auth.js';

// Route imports
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import brandRoutes from './routes/brands.js';
import orderRoutes from './routes/orders.js';
import adminRoutes from './routes/admin.js';
import couponRoutes from './routes/coupons.js';
import invoiceRoutes from './routes/invoices.js';
import uploadRoutes, { uploadDir } from './routes/upload.js';
import superAdminRoutes from './routes/superAdmin.js';
import customerRoutes from './routes/customers.js';
import domainsRoutes from './routes/domains.js';
import handlesRoutes from './routes/handles.js';
import plansRoutes from './routes/plans.js';
import paymentsRoutes from './routes/payments.js';
import storeRoutes from './routes/store.js';
import themeRoutes from './routes/themes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Middleware
// CORS: `*` is a local-development convenience only. In production the default is
// "no cross-origin access" (the nginx container serves the SPA and proxies /api
// same-origin); set CORS_ORIGIN=https://a.example,https://b.example to allow specific origins.
const IS_PROD = process.env.NODE_ENV === 'production';
const CORS_ORIGIN = (process.env.CORS_ORIGIN || (IS_PROD ? '' : '*')).trim();
if (IS_PROD && CORS_ORIGIN === '*') console.warn('WARNING: CORS_ORIGIN=* in production lets any website call this API from a browser.');
app.use(cors({
  origin: CORS_ORIGIN === '*' ? '*' : (CORS_ORIGIN ? CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean) : false),
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
// 85 MB JSON body so base64-encoded theme/reel videos (≤60 MB raw) upload
// in one request - but only for signed-in merchants/super admins. Anonymous and
// customer requests get a 1 MB cap so nobody can exhaust memory with a huge body.
const largeJson = express.json({ limit: '85mb' });
// The payment webhook is HMAC-signed over the exact raw bytes, so keep them.
const smallJson = express.json({ limit: '1mb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/payments/webhook')) req.rawBody = buf; } });
app.use((req, res, next) => (isPrivilegedBearer(req) ? largeJson : smallJson)(req, res, next));
app.use(express.urlencoded({ limit: '1mb', extended: true }));
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.use(morgan('dev'));

// API Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'Go Julex Multi-Tenant D2C Commerce SaaS REST API',
    currency: 'INR (₹)',
    timestamp: new Date().toISOString()
  });
});

// Credential endpoints: lock out repeated wrong guesses (per account+IP, and per IP overall).
// 10 failures / 15 min per account, 100 / 15 min per IP; wrong 2FA codes: 5 per challenge token.
const FAIL_WINDOW = 15 * 60 * 1000;
const emailKey = (req) => String(req.body?.email || '').toLowerCase().trim();
const loginGuards = [
  failureLimit({ windowMs: FAIL_WINDOW, max: 10, key: emailKey }),
  failureLimit({ windowMs: FAIL_WINDOW, max: 100, resetOnSuccess: false })
];
app.post('/api/auth/login', ...loginGuards);
app.post('/api/auth/otp/verify', ...loginGuards);
app.post('/api/auth/reset-password', ...loginGuards);
app.post('/api/auth/2fa/login',
  failureLimit({ windowMs: 5 * 60 * 1000, max: 5, key: (req) => String(req.body?.twoFactorToken || '').slice(-40) }),
  failureLimit({ windowMs: FAIL_WINDOW, max: 30, resetOnSuccess: false }));

// API Routes
app.use('/api/auth', rateLimit({ windowMs: 5 * 60 * 1000, max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 60 }), authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/brands', brandRoutes);
app.use('/api/orders', rateLimit({ windowMs: 5 * 60 * 1000, max: 100 }), orderRoutes);
app.use('/api/uploads', express.static(uploadDir, { immutable: true, maxAge: '30d', fallthrough: false }));
app.use('/api/admin', adminRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api', invoiceRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/themes', themeRoutes);
app.use('/api/domains', domainsRoutes);
app.use('/api/handles', rateLimit({ windowMs: 60 * 1000, max: 60 }), handlesRoutes);
app.use('/api/plans', plansRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/store', storeRoutes);

// Global Error Handler
app.use((err, req, res, next) => {
  // Body-parser problems are the client's fault: 413 too large, 400 malformed JSON
  if (err && err.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ success: false, message: err.status === 413 ? 'Request body too large.' : 'Malformed request.' });
  }
  console.error('Unhandled server error:', err);
  res.status(500).json({ success: false, message: 'Internal Server Error.' });
});

// Start Server & Check Database
async function startServer() {
  try {
    app.listen(PORT, () => {
      console.log(`====================================================`);
      console.log(`🚀 Go Julex SaaS Backend API running on http://localhost:${PORT}`);
      console.log(`📡 Health Check: http://localhost:${PORT}/api/health`);
      console.log(`====================================================`);
    });
  } catch (error) {
    console.error('Failed to start Go Julex server:', error);
    process.exit(1);
  }
}

startServer();
