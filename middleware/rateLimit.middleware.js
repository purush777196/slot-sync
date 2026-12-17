const buckets = new Map();

/**
 * Sliding-window in-memory rate limiter for authentication & sensitive endpoints.
 */
function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 20,
  keyPrefix = 'rl',
  message = 'Too many requests. Please try again later.',
} = {}) {
  return function rateLimiter(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const existing = buckets.get(key) || [];
    const recent = existing.filter(ts => ts > cutoff);

    if (recent.length >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Remaining', '0');
      return res.status(429).json({
        error: message,
        code: 'RATE_LIMITED',
        retryAfterSeconds: retryAfterSec,
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - recent.length)));
    return next();
  };
}

function resetRateLimiterStore() {
  buckets.clear();
}

module.exports = {
  createRateLimiter,
  resetRateLimiterStore,
};
