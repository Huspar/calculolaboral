/**
 * Mini proxy server-side (Vercel Serverless Function) para Suite Contadores v2 <-> SII Gateway.
 *
 * - Mantiene SII_GATEWAY_API_KEY exclusivamente en variables de entorno del servidor.
 * - Reenvía x-api-key + x-account-id hacia SII_GATEWAY_BASE_URL (https://connect.calculolaboral.cl).
 * - Aplica lista blanca estricta de rutas y query params permitidos (sin SSRF).
 * - Exige siempre una sesión: la del Asistente Pyme (cookie cl_pyme, la de /app) o una cl_studio_session
 *   firmada con APP_SESSION_SECRET. La cuenta del Gateway (x-account-id) es la de esa sesión, nunca una
 *   cuenta común. Sin sesión no reenvía nada (cerrado por defecto) y la Suite queda en modo demo local.
 * - Escrituras: Origin propio obligatorio y límite por hora de la cuenta.
 */
'use strict';

const crypto = require('crypto');

const DEFAULT_BASE_URL = 'https://connect.calculolaboral.cl';
const TIMEOUT_MS = 15000;

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

const ALLOWED_PATH_PATTERNS = [
  /^\/api\/v1\/me$/,
  /^\/api\/v1\/companies(\/[a-zA-Z0-9_-]{1,100}(\/status)?)?$/,
  /^\/api\/v1\/accounting\/[a-zA-Z0-9_-]{1,100}\/(sync|sync-range|sync\/[a-zA-Z0-9_-]{1,100}|rcv|bhe|bhe\/annual|f29|alerts|previred|tgr|ddjj|f22|situacion|parser-health)$/,
  /^\/api\/v1\/studio\/chart$/,
  /^\/api\/v1\/studio\/morning-report(\/(history|generate))?$/,
  /^\/api\/v1\/studio\/companies\/[a-zA-Z0-9_-]{1,100}\/(supplier-rules|bank-rules|period-closures|lre-history|aux-docs(\/[a-zA-Z0-9_-]{1,100})?)$/,
  /^\/api\/v1\/mcp\/tokens(\/[a-zA-Z0-9_-]{1,100})?$/,
  /^\/api\/v1\/mcp\/access-logs$/,
  /^\/api\/v1\/sync\/batch(\/[a-zA-Z0-9_-]{1,100})?$/
];

const PYME_COOKIE = 'cl_pyme';

const CREDENTIALS_PATH_PATTERN = /^\/api\/v1\/companies\/[a-zA-Z0-9_-]{1,100}\/credentials$/;

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
  });
  return out;
}

function verifySessionToken(token, secret) {
  if (!token || !secret) return null;
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expected = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    const h = u.hostname.toLowerCase();
    return h === 'calculolaboral.cl' || h.endsWith('.calculolaboral.cl') || h.endsWith('.vercel.app') || h === 'localhost' || h === '127.0.0.1';
  } catch (_) {
    return false;
  }
}

function splitPathAndQuery(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s.startsWith('/api/v1/') || s.includes('..') || s.includes('\\')) return null;
  const qIdx = s.indexOf('?');
  const pathname = qIdx >= 0 ? s.slice(0, qIdx) : s;
  const search = qIdx >= 0 ? s.slice(qIdx) : '';
  return { pathname, search };
}

/**
 * Sesión del Asistente Pyme (cookie cl_pyme, la misma de /app). Se arma una vez por instancia y solo si
 * hay cookie: necesita Neon (DATABASE_URL) y PYME_SESSION_SECRET. Si falta algo, no hay sesión (cerrado).
 */
let pymeAuthMemo = null;
function defaultPymeAuth(env) {
  if (pymeAuthMemo) return pymeAuthMemo;
  const T = require('./_pyme/tokens');
  const Servicios = require('./_pyme/servicios');
  const { crear } = require('./_pyme/auth');
  pymeAuthMemo = crear({
    almacen: Servicios.almacen(),
    enviarCorreo: async () => {},
    notificarRegistro: null,
    secreto: T.secretoDesdeEntorno(env),
    siteUrl: 'https://calculolaboral.cl'
  });
  return pymeAuthMemo;
}

function createHandler({ env = process.env, fetchFn = globalThis.fetch, timeoutMs = TIMEOUT_MS, pymeAuth = null } = {}) {
  function getPymeAuth() {
    return pymeAuth || defaultPymeAuth(env);
  }

  /**
   * Devuelve { accountId, permitirEscritura? } o null.
   * 1) cl_studio_session firmada con APP_SESSION_SECRET (debe traer accountId).
   * 2) Sesión del Asistente Pyme (cl_pyme): la cuenta del Gateway es la cuenta del Asistente, la misma
   *    que usan las rutas /api/pyme/sii-*, así cada estudio ve solo sus empresas.
   */
  async function resolveSession(cookies, sessionSecret, res) {
    const studio = sessionSecret ? verifySessionToken(cookies.cl_studio_session, sessionSecret) : null;
    if (studio && studio.accountId) return { accountId: String(studio.accountId) };

    const pymeToken = cookies[PYME_COOKIE];
    if (!pymeToken) return null;
    try {
      const auth = getPymeAuth();
      const s = await auth.leerSesion(pymeToken);
      if (!s || !s.autenticado || !s.cuentaId) return null;
      if (s.renovada) {
        const segundos = Math.max(0, Math.floor((s.renovada.vence - Date.now()) / 1000));
        res.setHeader('Set-Cookie', `${PYME_COOKIE}=${s.renovada.token}; Path=/; Max-Age=${segundos}; HttpOnly; Secure; SameSite=Lax`);
      }
      const cuentaId = String(s.cuentaId);
      return {
        accountId: cuentaId,
        email: s.email ? String(s.email) : '',
        permitirEscritura: typeof auth.permitirEscritura === 'function' ? () => auth.permitirEscritura(cuentaId) : null
      };
    } catch (_) {
      return null; // sin base o sin secreto: cerrado
    }
  }

  return async function studioProxyHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const method = String(req.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE');
      return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    }

    const origin = req.headers && (req.headers.origin || req.headers.referer);
    if (origin && !isAllowedOrigin(origin)) {
      return res.status(403).json({ ok: false, error: 'ORIGIN_NOT_ALLOWED' });
    }

    const baseUrl = String(env.SII_GATEWAY_BASE_URL || env.SII_GATEWAY_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const apiKey = String(env.SII_GATEWAY_API_KEY || '').trim();
    const sessionSecret = String(env.APP_SESSION_SECRET || '').trim();

    const query = req.query || {};
    const cookies = parseCookies(req.headers && req.headers.cookie);
    const session = await resolveSession(cookies, sessionSecret, res);

    if (query.action === 'status' && method === 'GET') {
      return res.status(200).json({
        ok: true,
        configured: Boolean(apiKey),
        sessionRequired: true,
        authenticated: Boolean(session),
        mode: apiKey && session ? 'connected' : 'demo-local',
        email: session && session.email ? session.email : undefined,
        loginUrl: '/app'
      });
    }

    // Cerrado por defecto: sin sesión válida no se reenvía nada al Gateway.
    if (!session) {
      return res.status(401).json({ ok: false, error: 'SESSION_REQUIRED', loginUrl: '/app' });
    }

    // Escrituras: solo desde páginas propias (Origin presente y permitido) y con límite por hora de la cuenta.
    if (method !== 'GET') {
      const writeOrigin = req.headers && req.headers.origin;
      if (!writeOrigin || !isAllowedOrigin(writeOrigin)) {
        return res.status(403).json({ ok: false, error: 'ORIGIN_REQUIRED' });
      }
      if (session.permitirEscritura && !(await session.permitirEscritura())) {
        return res.status(429).json({ ok: false, error: 'WRITE_RATE_LIMIT' });
      }
    }

    if (!apiKey) {
      return res.status(503).json({
        ok: false,
        error: 'SII_GATEWAY_NOT_CONFIGURED',
        message: 'Falta SII_GATEWAY_API_KEY en las variables de entorno del servidor.'
      });
    }

    const parsed = splitPathAndQuery(query.path);
    if (!parsed) {
      return res.status(400).json({ ok: false, error: 'INVALID_UPSTREAM_PATH' });
    }

    const isCredsRoute = CREDENTIALS_PATH_PATTERN.test(parsed.pathname);
    const isStandardRoute = ALLOWED_PATH_PATTERNS.some((re) => re.test(parsed.pathname));
    if (!isStandardRoute && !isCredsRoute) {
      return res.status(403).json({ ok: false, error: 'PATH_NOT_ALLOWED' });
    }

    const accountId = String(session.accountId);
    const upstreamUrl = baseUrl + parsed.pathname + parsed.search;

    if (typeof fetchFn !== 'function') {
      return res.status(503).json({ ok: false, error: 'FETCH_UNAVAILABLE' });
    }

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;

    try {
      const headers = {
        'x-api-key': apiKey,
        'x-account-id': accountId,
        'accept': 'application/json'
      };
      const opts = { method, headers };
      if (ctrl) opts.signal = ctrl.signal;
      if (method !== 'GET' && method !== 'DELETE' && req.body !== undefined) {
        headers['content-type'] = 'application/json';
        opts.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      }

      const upstream = await fetchFn(upstreamUrl, opts);
      ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'].forEach((h) => {
        const val = upstream.headers && typeof upstream.headers.get === 'function' ? upstream.headers.get(h) : null;
        if (val !== null) res.setHeader(h, val);
      });

      const text = await upstream.text();
      let data = null;
      try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { raw: text }; }
      return res.status(upstream.status).json(data);
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      return res.status(aborted ? 504 : 502).json({
        ok: false,
        error: aborted ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE'
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

const handler = createHandler();
handler.createHandler = createHandler;
handler.verifySessionToken = verifySessionToken;
module.exports = handler;
