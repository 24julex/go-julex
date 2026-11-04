const attempts = new Map();

// Small single-process guard for public mutation endpoints. A shared store is
// needed if the API is later run with multiple replicas.
export const rateLimit = ({ windowMs, max }) => (req, res, next) => {
  const now = Date.now();
  const key = `${req.ip}:${req.baseUrl}`;
  const current = attempts.get(key);
  const bucket = current && current.expiresAt > now ? current : { count: 0, expiresAt: now + windowMs };
  bucket.count++;
  attempts.set(key, bucket);
  if (bucket.count > max) {
    res.set('Retry-After', String(Math.ceil((bucket.expiresAt - now) / 1000)));
    return res.status(429).json({ success: false, message: 'Too many requests. Please try again shortly.' });
  }
  if (attempts.size > 5000) {
    for (const [id, value] of attempts) if (value.expiresAt <= now) attempts.delete(id);
  }
  next();
};

// Failure-based limiter for credential endpoints (login, 2FA, OTP, reset).
// Only responses with status 401 (wrong credential/code) count; a successful
// request clears the bucket. Once `max` failures are recorded inside `windowMs`
// further attempts get 429 *before* any password/code is checked, so a correct
// guess made while locked out is not confirmed to the attacker.
// `key(req)` narrows the bucket (e.g. per account); the client IP is always part of it.
// Pass resetOnSuccess:false for per-IP aggregate buckets so a successful login on the
// attacker's own account cannot be used to wipe the count.
const failures = new Map();

export const failureLimit = ({ windowMs, max, key = () => '', resetOnSuccess = true }) => (req, res, next) => {
  const now = Date.now();
  const id = `${req.baseUrl}${req.path}|${req.ip}|${key(req)}`;
  let bucket = failures.get(id);
  if (bucket && bucket.expiresAt <= now) { failures.delete(id); bucket = null; }
  if (bucket && bucket.count >= max) {
    res.set('Retry-After', String(Math.ceil((bucket.expiresAt - now) / 1000)));
    return res.status(429).json({ success: false, message: 'Too many failed attempts. Please wait a few minutes and try again.' });
  }
  res.on('finish', () => {
    if (res.statusCode === 401) {
      const current = failures.get(id);
      const fresh = current && current.expiresAt > Date.now() ? current : { count: 0, expiresAt: Date.now() + windowMs };
      fresh.count++;
      failures.set(id, fresh);
      if (failures.size > 5000) {
        const t = Date.now();
        for (const [k, v] of failures) if (v.expiresAt <= t) failures.delete(k);
      }
    } else if (resetOnSuccess && res.statusCode < 400) {
      failures.delete(id);
    }
  });
  next();
};
