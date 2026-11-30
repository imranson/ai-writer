import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppConfig } from './config.js';

const COOKIE = 'aw_session';
const MAX_AGE = 60 * 60 * 24 * 30;

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function createAuth(cfg: AppConfig) {
  const secret = cfg.sessionSecret || createHash('sha256').update(`ai-writer:${cfg.appPassword}`).digest('hex');
  const sign = (payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');
  const required = cfg.appPassword.length > 0;

  function isAuthenticated(c: Context): boolean {
    if (!required) return true;
    const value = getCookie(c, COOKIE);
    if (!value) return false;
    const [exp, sig] = value.split('.');
    if (!exp || !sig || !safeEqual(sig, sign(exp))) return false;
    return Number(exp) > Date.now() / 1000;
  }

  function login(c: Context, password: string): boolean {
    const a = createHash('sha256').update(password).digest();
    const b = createHash('sha256').update(cfg.appPassword).digest();
    if (!timingSafeEqual(a, b)) return false;
    const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
    setCookie(c, COOKIE, `${exp}.${sign(exp)}`, { httpOnly: true, secure: cfg.isProd, sameSite: 'Lax', path: '/', maxAge: MAX_AGE });
    return true;
  }

  function logout(c: Context) {
    deleteCookie(c, COOKIE, { path: '/' });
  }

  const requireAuth: MiddlewareHandler = async (c, next) => {
    if (!isAuthenticated(c)) return c.json({ error: 'Please sign in.' }, 401);
    await next();
  };

  return { required, isAuthenticated, login, logout, requireAuth };
}

export function clientIp(c: Context): string {
  const xff = c.req.header('x-forwarded-for');
  return (xff?.split(',')[0] ?? c.req.header('x-real-ip') ?? 'local').trim();
}

/** Fixed-window, per-IP limiter (in memory: fine for a single Railway instance). */
export function rateLimit(perMinute: number): MiddlewareHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  return async (c, next) => {
    const key = clientIp(c);
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + 60_000 });
    else if (++entry.count > perMinute) {
      c.header('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return c.json({ error: 'Too many requests. Please wait a minute.' }, 429);
    }
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    await next();
  };
}

/** Locks an IP out of login for 15 minutes after 8 failures. */
export function createLoginGuard() {
  const failures = new Map<string, { count: number; until: number }>();
  return {
    blocked(ip: string) {
      const f = failures.get(ip);
      return !!f && f.count >= 8 && f.until > Date.now();
    },
    fail(ip: string) {
      const f = failures.get(ip);
      const now = Date.now();
      if (!f || f.until < now) failures.set(ip, { count: 1, until: now + 15 * 60_000 });
      else f.count++;
    },
    clear(ip: string) {
      failures.delete(ip);
    },
  };
}
