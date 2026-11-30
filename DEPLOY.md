# Deploying Go Julex

This package deploys with Docker Compose on any Linux server (a small VPS with 1 GB RAM is enough to start).
Everything runs in two containers — `frontend` (nginx + the built React app) and `backend` (Express + SQLite) —
and the database lives in a Docker volume.

## 0. What you need

* A Linux server with **Docker Engine 24+ and the Compose plugin** (`docker compose version`).
* A domain. The app serves stores at `{store}.go.julex.shop`-style addresses, controlled by `STORE_DOMAIN_ROOT`
  and a pattern in `src/main.jsx` (`/^([a-z0-9]+)\.go\.julex\.shop$/`). If you use a different domain, change
  that one regular expression, the `makeSlug`/`normSub` suffix list in `server/src/utils/slug.js`, and set
  `STORE_DOMAIN_ROOT` + `APP_DOMAIN` in `.env`.
* DNS records pointing at the server's IPv4: `A  <APP_DOMAIN>` and (for stores) `A  *.<STORE_DOMAIN_ROOT>`,
  plus `A  edge.<yourdomain>` for merchant custom domains.
* An SMTP account (sign-up verification codes and password resets are emailed; **without SMTP nobody can
  verify an email to create a store in production**).

## 1. Configure

```bash
cp .env.production.example .env
nano .env        # fill in JWT_SECRET, BOOTSTRAP_ADMIN_*, SMTP_*, domains
```

Generate the secret with `openssl rand -hex 32`. `BOOTSTRAP_ADMIN_PASSWORD` must be at least 16 characters.
`SEED_DEMO_DATA` must stay `0`.

## 2. Start

**Option A — plain HTTP** (testing, or you already have a TLS proxy/CDN in front):

```bash
docker compose up -d --build
```

The site is on port `WEB_PORT` (default 80).

**Option B — automatic HTTPS with Caddy** (recommended on a public server). In `.env` set
`WEB_BIND=127.0.0.1`, `WEB_PORT=8081`, `APP_DOMAIN`, `ACME_EMAIL`, then:

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

Caddy gets Let's Encrypt certificates for `APP_DOMAIN`, and on demand for each store subdomain and each verified
merchant custom domain (the API's `/api/domains/tls-allowed` approves only those). Ports 80/443 must be open.
Set `TLS_AUTO=1` in `.env` once this is working so the dashboard tells merchants HTTPS is automatic.

**Hostinger-style VPS where Docker bridge traffic can't reach the internet:**
`docker compose -f docker-compose.yml -f docker-compose.vps.yml up -d --build` (API on host port 5001).

First start takes a few minutes (it builds both images). Check it:

```bash
docker compose ps                       # backend should be "healthy"
curl http://127.0.0.1:5000/api/health   # {"status":"healthy",...}
docker compose logs -f backend
```

## 3. First login and setup

1. Open the site → **Sign In** → use `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`. You land in the
   super-admin portal. Change the password.
2. Four plans are created automatically (Free Preview, Starter ₹999, Business ₹1,999, Pro Enterprise ₹3,499 per
   month). Edit them under **Plans & Tiers**.
3. **Payments:** put Razorpay keys in `.env`, run `docker compose up -d`, and register the webhook
   `https://<APP_DOMAIN>/api/payments/webhook` (events `payment.captured`, `order.paid`) with the same
   `RAZORPAY_WEBHOOK_SECRET`. Do a real test purchase in Razorpay test mode before going live. Until keys are set
   the app says "Online payment isn't enabled yet" and a super admin can activate plans by hand.
4. **Email:** register a test store and confirm the verification code arrives.

## 4. Updating

```bash
# upload the new package over the old folder (keep your .env), then:
docker compose up -d --build
```

The database schema is updated automatically on start (`prisma db push`), and data stays in the `julex-db` volume.
**Back up first.**

## 5. Backups (do this on day one)

```bash
docker compose exec backend node scripts/backup-db.mjs        # writes /app/backups inside the container
docker cp julex-api:/app/backups ./backups                     # copy them off the server
```

Better: schedule a daily cron job that runs both and uploads the copy elsewhere. To back up the raw volume instead:
`docker run --rm -v go-julex_julex-db:/data -v $PWD:/out alpine tar czf /out/julex-data.tgz /data`
(the volume name is `<folder name>_julex-db`; see `docker volume ls`). Uploaded images live in the same volume.

## 6. Known limits (be aware before real customers)

* Customer checkout is cash on delivery / WhatsApp ordering. Online payment exists for **merchant plan billing** only.
* SQLite on one server is fine to start; plan a move to Postgres before heavy traffic.
* Invoices show the GST included in each order with a CGST+SGST (same state) or IGST (other state) split. The split needs the seller's state: set the store's state or enter its GSTIN in invoice settings; otherwise invoices show "GST included" without a split. Shipping GST is not modelled. Have an accountant review invoice rules before relying on them.
* The Caddy/Docker files were written without being run on this machine (no Docker here) — do a dry run on a
  throw-away server first. The application code itself was tested (see below).
* Remove demo/test accounts: this package starts with an empty database, so none exist unless you set `SEED_DEMO_DATA=1`.

## 7. Tests (optional, development database only)

```bash
cd server && npm ci && npx prisma generate && npx prisma db push
PORT=5051 AUTH_RATE_LIMIT_MAX=1000 ALLOW_DEV_OTP=1 DNS_VERIFY_MOCK=1 node src/index.js &
TEST_API_BASE=http://localhost:5051/api node test-tenant-isolation.mjs
TEST_API_BASE=http://localhost:5051/api node test-auth-hardening.mjs
TEST_API_BASE=http://localhost:5051/api node test-orders-invoices.mjs
TEST_API_BASE=http://localhost:5051/api node test-payments.mjs
TEST_API_BASE=http://localhost:5051/api node test-domains.mjs
```
