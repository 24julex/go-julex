# AGENTS.md

GO JULEX — a 0% platform fee, multi-tenant D2C e-commerce SaaS / merchant marketplace (currency: INR ₹). React SPA frontend + Express/Prisma REST API backend.

## Repo layout

- `src/` — React 18 + Vite + Tailwind 3 frontend (port 3000)
  - `src/pages/customer/` — public storefront; `src/pages/admin/` — merchant console (`/admin`); `src/pages/super-admin/` — master portal (`/super-admin`)
  - `src/context/` — Auth, Cart, Product, MerchantAdmin, SuperAdmin, Theme contexts
  - `src/services/api.js` — all backend calls; base URL is `import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'` (Docker builds set `/api`, proxied to the backend by nginx)
  - `src/data/` — mock/seed data still used by some super-admin pages
- `server/` — Express REST API (port 5000), separate package.json/lockfile
  - `server/src/routes/` — auth, products, brands, orders, admin, coupons, invoices, upload, superAdmin, customers, store, themes, domains, plans (mounted under `/api/*`)
  - `server/src/middleware/` — `auth.js` (JWT guards: `requireMerchantAdmin`, `requireSuperAdmin`), `rateLimit.js`
  - `server/src/utils/` — `mailer.js` (nodemailer), `slug.js`, `totp.js` (email-OTP login)
  - `server/src/bootstrap.js` — idempotent startup upserts (plans, master invoice templates); run on boot in Docker
  - `server/prisma/` — schema + SQLite `dev.db`; migrations dir contains SQL but `db push` is the workflow
  - `server/src/generated/client/` — Prisma generated client, committed; never hand-edit, regenerate with `prisma generate`
- `server/.env` — `PORT`, `DATABASE_URL`, `JWT_SECRET` (exists locally, do not commit secrets)
- `Dockerfile` + `nginx.conf` + `docker-compose.yml` — frontend container (nginx serves SPA, proxies `/api`); `server/Dockerfile` + `entrypoint.sh` — backend container
- `scripts/apply-theme-images.mjs` — downloads theme imagery to `public/theme-images/` and rewrites `src/data/themeRegistry.js`; run from inside `scripts/` (resolves repo root as `cwd/..`)

## Commands

Frontend (repo root):
- `npm run dev` — Vite dev server on port 3000
- `npm run build` / `npm run preview`

Backend (from `server/`):
- `npm start` (or `npm run dev`) — `node src/index.js`, no nodemon; restart manually after edits
- `npm run db:setup` — prisma generate + db push + seed (`src/seed.js`)

Landing only (no install needed):
- `npm start` at repo root — `node server.cjs`, a zero-dependency static server on port 3001 serving the landing (`/`) and `admin/login.html` (`/admin/login`); increments the port if busy. It answers every unknown path with `index.html` (200), so a missing asset shows up as `Unexpected token '<'` in the browser console, not a 404.

No lint, typecheck, or test runner is configured. `server/test-api.mjs`, `server/test-mutations.mjs`, and `server/test-critical.mjs` are ad-hoc manual scripts (`test-critical.mjs` mutates data — run it only against a disposable, seeded DB; base URL via `TEST_API_BASE`). Run both frontend and backend together for anything touching auth/orders/products.

Deployment (Docker):
- `docker compose up -d --build` — backend on `127.0.0.1:5000`, frontend via nginx on port 80 proxying `/api`
- VPS override: `docker compose -f docker-compose.yml -f docker-compose.vps.yml up -d --build` — backend on host network, port 5001 (Hostinger VPS firewall drops Docker bridge outbound traffic)
- Backend entrypoint runs `prisma db push --skip-generate` + `bootstrap.js` on every start; demo seed is opt-in via `SEED_DEMO_DATA=1` (guarded by `/data/.seeded` marker)

## Landing page (merged from the standalone Gojulex site)

The site root `/` is NOT the React SPA — it is the standalone Gojulex landing (WebGL hallway hero +
marketplace simulator). The same page exists as `index.html` (repo root, served by `node server.cjs`
at `/`) and `public/landing.html` (served by nginx at `/`; every other route falls through to the
SPA). Both copies must be kept in sync by hand, along with the landing assets, which are duplicated
in the repo root AND in `public/`:

- `hallway.js` — self-contained Framer WebGL2 hallway engine; exposes `window.createHallway(mount, opts)` and injects its own `.hw-*` CSS. Restyle the hallway there; the card list passed to `createHallway` lives in `index.html`'s last inline script.
- `styles.css` — a frozen one-line snapshot of old Tailwind output (nothing regenerates it; never hand-edit). The landing actually styles via the Tailwind Play CDN, so new utility classes work online but are missing offline.
- `rough-notation.iife.js`, `favicon.png`, `images/` (hero-card-*, product-*, card-photo-*, pin.png, portal-gateway.jpg, go-julex-logo.png).

The landing keeps working via `file://` because its asset paths are relative; its CTAs link to `/admin/login`, which is the SPA's merchant login (or `admin/login.html` under the static server).

This directory also contains ~150 scratch files at the root (screenshot `*.jpg`, one-off `verify_*.js`/`capture_*.js` scripts) from the landing's standalone era — history, not a suite. ~32 of those scripts hardcode the old `D:\gojulux` path and fail on file I/O until fixed; a few rewrite project files in place (`update_service_cards.js` overwrites `index.html`). There is no git in this folder — pre-merge copies of the four replaced files live in `../_merge-backup/`, and the pristine upstream clone with full git history is `../go-julex/`.

## Conventions & gotchas

- Components use **named exports** (`export const App`), not default exports — follow this in new files.
- `vite.config.js` sets `path.resolve()` as root and defines the `@` alias (`@` → `src/`). Prefer `@/` imports.
- JWT auth: frontend reads token from localStorage keys `gojulex_jwt_token` or `chronos_jwt_token` (legacy fallback) and sends `Authorization: Bearer`.
- Auth also supports Google Sign-In via Firebase (`src/firebase.js`, backend verifies with `FIREBASE_API_KEY`), Google/Microsoft OAuth (env-provided client IDs/secrets), and email-OTP login (`totp.js`; `ALLOW_DEV_OTP` exposes the OTP in the response for dev only).
- Route protection lives in `src/App.jsx` (`ProtectedAdminRoute`, `ProtectedSuperAdminRoute`); super-admin requires `isSuperAdmin` from AuthContext. Impersonation flow exists (`/auth/impersonate`).
- Styling: Tailwind theme tokens `julex.*`, `gold.*`, `obsidian.*` plus font families (Cinzel, Playfair Display, Plus Jakarta Sans, Great Vibes) defined in `tailwind.config.js`; fonts loaded via Google Fonts in `index.html`. Dark mode is `class`-based; `<html>` starts with `class="dark"`.
- Tailwind scans only `app.html` (the SPA shell) and `src/**` — the landing (`index.html` / `public/landing.html`) styles itself via the Tailwind Play CDN and is invisible to the compiled CSS; classes used in `server/` or other standalone HTML files are not compiled either.
- Multi-tenant model: core Prisma models are User, Tenant, Product, Brand, Order/OrderItem, Coupon, AuditLog, plus invoice template configs. Tenant scoping matters in admin/super-admin routes.
