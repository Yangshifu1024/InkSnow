export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  consume(
    key: string,
    maxRequests: number,
    windowMs: number,
    now = Date.now(),
  ): { allowed: boolean; remaining: number; retryAfterMs: number } {
    if (maxRequests <= 0) {
      return { allowed: true, remaining: 999, retryAfterMs: 0 };
    }
    const cutoff = now - windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0] ?? now;
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(100, oldest + windowMs - now),
      };
    }

    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - active.length),
      retryAfterMs: 0,
    };
  }

  prune(now = Date.now(), maxWindowMs = 120_000): void {
    const cutoff = now - maxWindowMs;
    for (const [key, list] of this.buckets.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, kept);
      }
    }
  }
}

export function sanitizeMoveInput(raw: unknown): {
  ok: boolean;
  dx: number;
  dz: number;
  yaw: number;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, dx: 0, dz: 0, yaw: 0 };
  }
  const obj = raw as Record<string, unknown>;
  const dx = Number(obj.dx);
  const dz = Number(obj.dz);
  const yaw = Number(obj.yaw ?? 0);
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || !Number.isFinite(yaw)) {
    return { ok: false, dx: 0, dz: 0, yaw: 0 };
  }
  const mag = Math.hypot(dx, dz);
  if (mag > 1.001) {
    return {
      ok: true,
      dx: dx / mag,
      dz: dz / mag,
      yaw,
    };
  }
  return { ok: true, dx, dz, yaw };
}
