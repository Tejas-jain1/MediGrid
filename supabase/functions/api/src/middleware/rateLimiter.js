// Edge-safe sliding-window rate limiter without background timers
function createEdgeLimiter({ windowMs, max, message }) {
  const hits = new Map();
  return (req, res, next) => {
    const forwarded = req.headers['x-forwarded-for'] || '';
    const clientKey = String(forwarded).split(',')[0].trim() || req.ip || 'edge-client';
    const now = Date.now();
    const entry = hits.get(clientKey);
    if (!entry || now > entry.resetAt) {
      hits.set(clientKey, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json(message);
    }
    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (now > v.resetAt) hits.delete(k);
      }
    }
    next();
  };
}

export const apiLimiter = createEdgeLimiter({
  windowMs: 60 * 1000,
  max: 300,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

export const authLimiter = createEdgeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { error: 'Too many authentication attempts. Please try again in 15 minutes.' },
});

export const aiLimiter = createEdgeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: { error: 'AI explanation rate limit reached. Please wait before trying again.' },
});
