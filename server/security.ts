import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { config } from './config.js';

const COOKIE = 'aw_session';
const MAX_AGE = 60 * 60 * 24 * 30;

function secret(): string {
  return config.sessionSecret || createHash('sha256').update(`ai-writer:${config.appPassword}`).digest('hex');
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export const authRequired = () => config.appPassword.length > 0;

export function isAuthenticated(c: Context): boolean {
  if (!authRequired()) return true;
  const v = getCookie(c, COOKIE);
  if (!v) return false;
  const [exp, sig] = v.split('.');
  if (!exp || !sig || !safeEqual(sig, sign(exp))) return false;
  return Number(exp) > Date.now() / 1000;
}

export function login(c: Context, password: string): boolean {
  const a = createHash('sha256').update(password).digest();
  const b = createHash('sha256').update(config.appPassword).digest();
  if (!timingSafeEqual(a, b)) return false;
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  setCookie(c, COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'Lax',
    path: '/',
    maxAge: MAX_AGE,
  });
  return true;
}

export function logout(c: Context) {
  deleteCookie(c, COOKIE, { path: '/' });
}

export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (!isAuthenticated(c)) return c.json({ error: 'Not signed in' }, 401);
  await next();
};

/* ------------------------------------------------------- rate limiting */

const hits = new Map<string, { count: number; reset: number }>();

export function clientIp(c: Context): string {
  const xff = c.req.header('x-forwarded-for');
  return (xff?.split(',')[0] ?? c.req.header('x-real-ip') ?? 'local').trim();
}

export function rateLimit(perMinute: number): MiddlewareHandler {
  return async (c, next) => {
    const key = clientIp(c);
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + 60_000 });
    else if (++entry.count > perMinute) {
      c.header('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return c.json({ error: 'Too many requests — please wait a minute.' }, 429);
    }
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    await next();
  };
}

/* ----------------------------------------------- login brute-force guard */

const failures = new Map<string, { count: number; until: number }>();

export function loginBlocked(ip: string): boolean {
  const f = failures.get(ip);
  return !!f && f.count >= 8 && f.until > Date.now();
}

export function recordLoginFailure(ip: string) {
  const f = failures.get(ip);
  const now = Date.now();
  if (!f || f.until < now) failures.set(ip, { count: 1, until: now + 15 * 60_000 });
  else f.count++;
}
