# GO JULEX

GO JULEX is a multi-tenant D2C storefront platform for Indian merchants. It has a React/Vite customer and merchant interface and an Express/Prisma API. Customer checkout supports **cash on delivery and WhatsApp ordering**. Merchant plan billing (Razorpay), custom-domain verification, transactional email and TLS are built but need your credentials / server setup (see "Configuration"). Invoices include a GST breakdown (CGST/SGST or IGST) when the seller's state is known; have the rules reviewed by an accountant before relying on them.

## What works today

- Merchants can configure storefronts, themes, products, stock, coupons, and order fulfillment.
- Storefront checkout calculates prices and discounts on the server, reserves stock transactionally, and creates a pending-payment order. Repeated checkout requests use an idempotency key. Merchants can record cash collection after delivery with an audit entry.
- Authenticated merchant endpoints enforce tenant ownership. Customers cannot view another customer's order.
- Product reviews require a signed-in customer with a paid purchase.
- The default interface uses white, cream, and golden yellow. Storefront themes remain individually customizable.
- Merchant products, orders, customers, and coupons now load from the API. Analytics exclude unpaid orders from collected sales, apply the selected date range, and export the displayed orders as CSV.
- Invoice settings load and save merchant legal details and the selected layout. Layout previews are samples; invoices for real orders require recorded payment and a configured legal name and address.

## Local development

Use two terminals:

```bash
cd server
cp ../.env.example .env
npm ci
npm run prisma:generate
npm run prisma:push
node src/bootstrap.js
npm start
```

```bash
npm ci
npm run dev
```

App: http://localhost:3000. API: http://localhost:5000/api/health. Set a unique `JWT_SECRET` in `server/.env`. To create the first platform admin, set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` before running bootstrap; the password must have at least 16 characters. `npm run db:setup` intentionally seeds demo data and should only be used in disposable development databases.

## Docker / deployment

See **[DEPLOY.md](DEPLOY.md)** for the full step-by-step guide (server prerequisites, `.env`, plain-HTTP or automatic-HTTPS start, first login, Razorpay and email setup, updates, backups). Quick start:

```bash
cp .env.production.example .env      # fill in JWT_SECRET, BOOTSTRAP_ADMIN_*, SMTP_*, domains
docker compose up -d --build
```

Demo accounts and stores are **off by default** (`SEED_DEMO_DATA=0`). SQLite data and uploaded images live in the `julex-db` Docker volume; back it up before upgrades.

## Configuration (server/.env)

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | Required in production (>= 32 chars). The server refuses to start without it. |
| `NODE_ENV=production` | Turns off dev OTP echo, permissive CORS and `POST /admin/reset`. |
| `CORS_ORIGIN` | Comma-separated allowed origins (only needed if a separate origin calls the API). |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | Sign-up codes, password resets and order emails. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Merchant plan billing. Without them payment endpoints return 503 and the UI says payments are not enabled. Webhook URL: `/api/payments/webhook`. |
| `EDGE_HOSTNAME` / `PLATFORM_EDGE_IP` / `TLS_AUTO` | Custom-domain DNS records shown to merchants. Set `TLS_AUTO=1` only when your host issues certificates automatically (see `docs/custom-domains.md`). |

## Backups

`cd server && npm run db:backup` writes a consistent copy of the SQLite database (safe while the API runs) to `server/backups/` and keeps the newest 14 (`BACKUP_DIR`, `BACKUP_KEEP`). Schedule it and copy the files off the server.

## Checks

```bash
npm run check          # production build (also run by CI)
cd server
node test-tenant-isolation.mjs   # cross-store access, auth hardening, production-mode behaviour
node test-orders-invoices.mjs    # checkout totals, stock, coupons, GST split, invoices, PDFs
node test-auth-hardening.mjs     # token revocation, signup tickets, coupon/product scoping
node test-payments.mjs           # plan billing against a mock Razorpay
node test-domains.mjs            # custom-domain verification (mock DNS)
```

The suites start their own throw-away stores and delete them afterwards, but run them against a development database with `ALLOW_DEV_OTP=1` and a raised `AUTH_RATE_LIMIT_MAX` (for example `PORT=5051 AUTH_RATE_LIMIT_MAX=1000 node src/index.js`, then `TEST_API_BASE=http://localhost:5051/api node test-tenant-isolation.mjs`). Each file's header lists any extra environment it needs. The older `test-api.mjs`, `test-mutations.mjs` and `test-critical.mjs` mutate data and need an isolated seeded database.

## Before a public launch

1. Add Razorpay credentials and test a real plan purchase and webhook delivery (the flow is built and tested against a mock only). Customer checkout is still cash on delivery; add refund handling if you take online payments for orders.
2. Complete merchant legal and tax details before issuing invoices. Validate GST treatment and invoice rules with a qualified professional.
3. Configure SMTP and test order, password-reset, and operational email delivery. The UI does not claim an email was sent when no sender is configured.
4. Custom domains: DNS ownership verification is built. Configure TLS issuance on your host (Caddy on-demand TLS, `docs/custom-domains.md`) and block `/admin` on customer domains before enabling it for merchants.
5. Replace remaining local-only channel, theme, and platform-admin workflows with persisted APIs. Add monitoring, backups, recovery drills, and deployment-specific CORS/HTTPS settings.
6. Add browser end-to-end tests for checkout, admin operations, accessibility, and mobile devices. Rotate seeded demo passwords and never enable `SEED_DEMO_DATA` in production.

## Landing page (Gojulex hallway UI)

The site root `/` shows the standalone **Gojulex landing** (WebGL hallway hero + marketplace
simulator), not the React SPA. It exists in two served forms:

- `index.html` at the repo root — served at `/` by the lightweight static server (`npm start`, which
  runs `node server.cjs`, port 3001). Use this to preview the landing without installing anything.
- `public/landing.html` — served at `/` by nginx in Docker (see `nginx.conf`, `location = /`).
  Every other URL is the React SPA (shell: `app.html`, entry `src/main.jsx`); SPA routes like
  `/admin/login` still work from the landing's CTAs.

Landing assets (`hallway.js`, `styles.css`, `rough-notation.iife.js`, `favicon.png`, `images/`)
are duplicated in the repo root (for the static server) **and** in `public/` (for nginx). When you
edit the landing or its assets, update both copies — nothing syncs them automatically.

## Layout

- `src/`: React customer, merchant, and platform admin interfaces
- `server/src/routes/`: API routes
- `server/prisma/schema.prisma`: data model
- `docker-compose.yml`: local container deployment
- `index.html` + `public/landing.html`: the Gojulex landing page (see section above)

