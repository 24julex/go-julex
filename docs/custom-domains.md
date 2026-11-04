# Custom domains

A merchant on a plan that includes custom domains can serve their store from their own hostname
(for example `shop.mybrand.com`). This document explains what the application does, what it
**cannot** do on its own (TLS certificates), and the deployment steps that make it work end to end.

## What is real in the application

| Step | Where | Notes |
| --- | --- | --- |
| Claim a hostname | `POST /api/domains/custom` | Strict hostname validation, plan gate (`Plan.customDomain`), one domain per store, not already claimed by another store. Stored as `PENDING` with a random token. |
| See the DNS records | `GET /api/domains/custom/status` | TXT `_gojulex-verify.<domain>` = token, plus a CNAME to `EDGE_HOSTNAME` or an A record to `PLATFORM_EDGE_IP`. |
| Verify | `POST /api/domains/custom/verify` | Real lookups with Node's `dns/promises` (timeout, rate-limited per store). **Ownership = the TXT token matches.** Routing (CNAME/A pointed at us) is reported separately and does not grant ownership. |
| Remove | `DELETE /api/domains/custom` | Always allowed. |
| Serve | `GET /api/domains/resolve?host=` + `src/main.jsx` | Maps a VERIFIED hostname to the store's slug before React boots. Only an exact, VERIFIED hostname on a plan that still includes custom domains resolves. |
| Certificate gate | `GET /api/domains/tls-allowed?domain=` | For Caddy's on-demand TLS `ask` hook: `200` only for a VERIFIED domain, `404` otherwise. |

The tenant is always taken from the signed-in session. A `tenantId` or `domain` in a body or query
string is never used to pick whose domain is read, verified or deleted.

### Statuses

* `PENDING` - added, never checked.
* `FAILED` - checked, the TXT record was missing or did not match. Retry any time.
* `VERIFIED` - the TXT token matched. It stays verified if the TXT is later removed (the dashboard says so),
  and re-checks only refresh the routing flag.

An unverified claim only blocks other stores for `CUSTOM_DOMAIN_PENDING_TTL_DAYS` (default 7). After that another
store may claim the hostname (and must prove ownership with its own token). A VERIFIED claim is never taken over;
disputes go through support.

Legacy values in `Tenant.customDomain` (seed data, older super-admin edits) have no verification and therefore
**do not route** until their owner verifies them.

## What the application cannot do: TLS

Issuing a certificate for `shop.mybrand.com` happens at whatever terminates HTTPS in front of the app, not in
the Express API. Until that is set up, `https://shop.mybrand.com` will fail even though DNS is verified. The
dashboard therefore says:

* `TLS_AUTO=1` is **not** set: "DNS verified. HTTPS needs a certificate for this domain to be set up on the
  host ..." and the "open domain" link is not shown.
* `TLS_AUTO=1` is set (only do this once the Caddy setup below is running): "DNS verified - HTTPS is issued
  automatically once routing points here."

The dashboard never states that HTTPS is live; it cannot know.

## Recommended deployment: Caddy with on-demand TLS

Caddy obtains and renews a Let's Encrypt certificate the first time a visitor hits a hostname, but only if
the `ask` endpoint says that hostname is allowed. Our endpoint says yes only for VERIFIED custom domains, so
nobody can make the server request certificates for arbitrary names.

1. Pick the edge hostname merchants point at, e.g. `edge.gojulex.shop`, and create a normal A record for it to the
   server's public IPv4 address. Set the same values in the backend environment:

   ```
   EDGE_HOSTNAME=edge.gojulex.shop
   PLATFORM_EDGE_IP=203.0.113.10      # the server's public IPv4 (needed for apex domains that cannot use a CNAME)
   TLS_AUTO=1                         # only after Caddy below is working
   ```

2. Run Caddy on ports 80/443 and move the frontend container off them (for example publish nginx on
   `127.0.0.1:8080` instead of `80:80` in `docker-compose.yml`). The backend stays on `127.0.0.1:5000`
   (or `5001` with the VPS override).

3. `Caddyfile`:

   ```caddyfile
   {
     email ops@gojulex.shop

     on_demand_tls {
       # Caddy calls  GET <ask>?domain=shop.mybrand.com  before requesting any certificate.
       # 200 = allowed (VERIFIED custom domain on an active plan), anything else = refused.
       ask http://127.0.0.1:5000/api/domains/tls-allowed
     }
   }

   # Your own hostnames keep normal, explicitly configured certificates.
   gojulex.shop, www.gojulex.shop, edge.gojulex.shop, *.go.julex.shop {
     # (wildcard needs the DNS-challenge plugin; or list stores individually)
     reverse_proxy 127.0.0.1:8080
   }

   # Every other hostname = a merchant custom domain.
   https:// {
     tls {
       on_demand
     }

     # Optional hardening: do not expose the console on merchants' domains.
     @console path /admin* /super-admin*
     respond @console 404

     encode zstd gzip
     reverse_proxy 127.0.0.1:8080 {
       header_up Host {host}
       header_up X-Forwarded-Proto {scheme}
     }
   }
   ```

4. Check it:
   * `curl -i "http://127.0.0.1:5000/api/domains/tls-allowed?domain=not-a-customer.example"` returns `404`.
   * Add and verify a domain in the dashboard, then `curl -i "http://127.0.0.1:5000/api/domains/tls-allowed?domain=<that domain>"` returns `200`.
   * `curl -I https://<that domain>` (DNS must already point at the server) shows a valid certificate on the first request.

Notes: Let's Encrypt applies rate limits per registered domain and per account; Caddy's on-demand mode
queues and caches certificates. The `ask` endpoint is unauthenticated by design (Caddy cannot send a
token) and read-only; it is rate limited per client IP (`DOMAIN_PUBLIC_RATE_MAX`, default 600/min) and should
only be reachable from the proxy, so keep the backend bound to `127.0.0.1`.

## Alternative: nginx + certbot

nginx cannot issue certificates on demand, so each verified domain needs a manual (or scripted) step:

```
certbot certonly --webroot -w /var/www/certbot -d shop.mybrand.com
```

then add a `server { listen 443 ssl; server_name shop.mybrand.com; ssl_certificate ...; ... }` block that
proxies to the frontend/backend like the existing `nginx.conf`, reload nginx, and only then set `TLS_AUTO=1`
if you automate this for every verified domain. Without automation, leave `TLS_AUTO` unset so the dashboard
keeps telling merchants that HTTPS still needs setup. Scripted flows can list the domains to issue with
`SELECT customDomain FROM Tenant WHERE customDomainStatus='VERIFIED'` (plan check aside) or by polling
`/api/domains/tls-allowed`.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `EDGE_HOSTNAME` | `edge.gojulex.shop` | CNAME target shown to merchants (also reserved: nobody can claim it). |
| `PLATFORM_EDGE_IP` | unset | A-record target shown to merchants; also how an apex A record is recognised as "pointed at us". If unset, the A records of `EDGE_HOSTNAME` are used for the comparison. |
| `TLS_AUTO` | unset | Set to `1` only when automatic certificate issuance (Caddy above) is running. Changes dashboard wording only. |
| `PLATFORM_DOMAINS` | built-in list | Extra comma-separated domains that merchants may never claim (built-in: `go.julex.shop`, `julex.shop`, `gojulex.shop`, `gojulex.com`, the edge host). |
| `DNS_RESOLVERS` | system resolvers | Comma-separated resolver IPs for verification lookups (e.g. `1.1.1.1,8.8.8.8` to avoid stale local caches). |
| `DNS_TIMEOUT_MS` | `5000` | Per-lookup timeout. |
| `DOMAIN_VERIFY_RATE_MAX` / `DOMAIN_VERIFY_RATE_WINDOW_MS` | `8` / `300000` | Verify attempts per store per window (the dashboard auto-checks once a minute and stops after 15 checks). |
| `CUSTOM_DOMAIN_PENDING_TTL_DAYS` | `7` | After this, an unverified claim no longer blocks other stores. |
| `DOMAIN_PUBLIC_RATE_MAX` | `600` | Per-IP per-minute limit for `resolve` and `tls-allowed`. |
| `DNS_VERIFY_MOCK` | unset | **Tests only.** Serves DNS answers from memory; ignored when `NODE_ENV=production`. |

## Tests

`server/test-domains.mjs` runs against your own instance started with `DNS_VERIFY_MOCK=1` (see the header of
the file). It covers validation, the plan gate, cross-store isolation, host resolution (VERIFIED only) and
`tls-allowed`. It uses an in-memory DNS stand-in; real DNS and real certificate issuance are verified only by
following the steps above on a real deployment.

## Known limits

* One custom domain per store; `www` and the apex are separate hostnames (add the one you want to serve).
* The SPA maps only the root path (`/`) of a custom domain to the storefront, the same way store subdomains work.
* Ownership is checked at verification time; a verified domain is not re-proved if the TXT record is later removed.
* Real DNS propagation is outside our control; the dashboard re-checks every minute for 15 minutes and on demand.
