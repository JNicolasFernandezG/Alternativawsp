'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const ROOT_DIR = path.resolve(__dirname, '..');

// Carga opcional de .env local cuando se ejecuta fuera de Docker
function loadDotEnvIfPresent() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) continue;

    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadDotEnvIfPresent();

const PORT = Number.parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
const AUTH_USER = (process.env.AUTH_USER || '').trim();
const AUTH_PASS = process.env.AUTH_PASS || '';

if (!AUTH_USER || !AUTH_PASS) {
  console.error('[ERROR] Faltan AUTH_USER o AUTH_PASS en las variables de entorno (.env).');
  process.exit(1);
}

const rawTtlHours = Number.parseFloat(process.env.SESSION_TTL_HOURS || '12');
const SESSION_TTL_HOURS = Number.isFinite(rawTtlHours)
  ? Math.min(Math.max(rawTtlHours, 1), 720)
  : 12;
const SESSION_TTL_SECONDS = Math.round(SESSION_TTL_HOURS * 3600);

let SESSION_SECRET = (process.env.SESSION_SECRET || '').trim();
if (SESSION_SECRET.length < 16) {
  SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[WARN] SESSION_SECRET no definido o muy corto (<16 chars); usando secreto efímero en memoria.');
}

const COOKIE_NAME = 'asistodo_session';
const COOKIE_SECURE_MODE = (process.env.COOKIE_SECURE || 'auto').trim().toLowerCase();

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; " +
    "object-src 'none'; base-uri 'self'; frame-ancestors 'none';"
};

// Lista explícita de archivos servibles (evita exponer .env, server/, Dockerfile, etc.)
const ASSET_MANIFEST = [
  { url: '/login', file: 'login.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: true },
  { url: '/styles.css', file: 'styles.css', type: 'text/css; charset=utf-8', cache: 'public, max-age=86400', isPublic: true },
  { url: '/js/login.js', file: 'js/login.js', type: 'application/javascript; charset=utf-8', cache: 'public, max-age=86400', isPublic: true },

  { url: '/', file: 'index.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: false },
  { url: '/index.html', file: 'index.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: false },
  { url: '/js/templates.js', file: 'js/templates.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/phone.js', file: 'js/phone.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/excel.js', file: 'js/excel.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/app.js', file: 'js/app.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/vendor/xlsx.full.min.js', file: 'vendor/xlsx.full.min.js', type: 'application/javascript; charset=utf-8', cache: 'private, max-age=604800', isPublic: false }
];

const ASSETS = new Map();
for (const entry of ASSET_MANIFEST) {
  const fullPath = path.join(ROOT_DIR, entry.file);
  const raw = fs.readFileSync(fullPath);
  const gzip = raw.length >= 1024 ? zlib.gzipSync(raw, { level: 6 }) : null;
  ASSETS.set(entry.url, {
    raw,
    gzip,
    contentType: entry.type,
    cacheControl: entry.cache,
    isPublic: entry.isPublic
  });
}

// Protección simple contra fuerza bruta en /api/login
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const failedLogins = new Map();

function getClientIp(req) {
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip) {
  const entry = failedLogins.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedLogins.delete(ip);
    return false;
  }
  return entry.count >= RATE_LIMIT_MAX_ATTEMPTS;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  if (failedLogins.size > 500) {
    for (const [key, val] of failedLogins.entries()) {
      if (now > val.resetAt) failedLogins.delete(key);
    }
  }
  const entry = failedLogins.get(ip);
  if (!entry || now > entry.resetAt) {
    failedLogins.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogins(ip) {
  failedLogins.delete(ip);
}

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function timingSafeEqualText(a, b) {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function signSessionToken(username) {
  const payload = {
    u: username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function parseCookies(cookieHeader) {
  const map = Object.create(null);
  if (typeof cookieHeader !== 'string' || !cookieHeader) return map;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = val;
  }
  return map;
}

function verifySession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || token.indexOf('.', dotIdx + 1) !== -1) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeEqualText(sigB64, expectedSigB64)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch (_) {
    return null;
  }

  if (
    !payload ||
    typeof payload.u !== 'string' ||
    typeof payload.exp !== 'number' ||
    payload.exp <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  if (!timingSafeEqualText(payload.u, AUTH_USER)) return null;
  return { username: payload.u, exp: payload.exp };
}

function isSecureRequest(req) {
  if (COOKIE_SECURE_MODE === 'true') return true;
  if (COOKIE_SECURE_MODE === 'false') return false;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https' || Boolean(req.socket.encrypted);
}

function buildSessionCookie(req, value, maxAgeSeconds) {
  const attrs = [
    `${COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

function isValidSameOrigin(req) {
  const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') {
    return false;
  }
  return true;
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('PAYLOAD_TOO_LARGE');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function parseLoginPayload(rawBody, contentType) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('application/json')) {
    const parsed = JSON.parse(rawBody || '{}');
    return {
      username: typeof parsed.username === 'string' ? parsed.username.trim() : '',
      password: typeof parsed.password === 'string' ? parsed.password : ''
    };
  }
  const params = new URLSearchParams(rawBody || '');
  return {
    username: (params.get('username') || '').trim(),
    password: params.get('password') || ''
  };
}

function sendJson(res, statusCode, payload, extraHeaders) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
    ...(extraHeaders || {})
  });
  res.end(body);
}

function sendRedirect(res, location, extraHeaders) {
  res.writeHead(302, {
    ...SECURITY_HEADERS,
    Location: location,
    'Cache-Control': 'no-store',
    ...(extraHeaders || {})
  });
  res.end();
}

function sendAsset(req, res, asset) {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const useGzip = Boolean(asset.gzip) && /\bgzip\b/i.test(acceptEncoding);
  const body = useGzip ? asset.gzip : asset.raw;

  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': asset.contentType,
    'Cache-Control': asset.cacheControl,
    'Content-Length': body.length
  };
  if (asset.gzip) {
    headers.Vary = 'Accept-Encoding';
  }
  if (useGzip) {
    headers['Content-Encoding'] = 'gzip';
  }

  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(body);
  }
}

function wantsHtml(req, pathname) {
  if (pathname === '/' || pathname === '/index.html') return true;
  const accept = String(req.headers.accept || '');
  return accept.includes('text/html');
}

async function handleLogin(req, res) {
  if (!isValidSameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: 'Origen no permitido.' });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return sendJson(res, 429, {
      ok: false,
      error: 'Demasiados intentos fallidos. Esperá unos minutos e intentá nuevamente.'
    });
  }

  let rawBody;
  try {
    rawBody = await readRequestBody(req, 4096);
  } catch (err) {
    const code = err && err.statusCode === 413 ? 413 : 400;
    return sendJson(res, code, { ok: false, error: 'Solicitud inválida.' });
  }

  let creds;
  try {
    creds = parseLoginPayload(rawBody, req.headers['content-type']);
  } catch (_) {
    return sendJson(res, 400, { ok: false, error: 'Formato de credenciales inválido.' });
  }

  const userOk = timingSafeEqualText(creds.username, AUTH_USER);
  const passOk = timingSafeEqualText(creds.password, AUTH_PASS);

  if (!userOk || !passOk) {
    recordFailedLogin(ip);
    const accept = String(req.headers.accept || '');
    if (!accept.includes('application/json') && accept.includes('text/html')) {
      return sendRedirect(res, '/login?error=1');
    }
    return sendJson(res, 401, { ok: false, error: 'Usuario o contraseña incorrectos.' });
  }

  clearFailedLogins(ip);
  const token = signSessionToken(AUTH_USER);
  const cookie = buildSessionCookie(req, token, SESSION_TTL_SECONDS);

  const accept = String(req.headers.accept || '');
  if (!accept.includes('application/json') && accept.includes('text/html')) {
    return sendRedirect(res, '/', { 'Set-Cookie': cookie });
  }
  return sendJson(res, 200, { ok: true, username: AUTH_USER }, { 'Set-Cookie': cookie });
}

function handleLogout(req, res) {
  if (!isValidSameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: 'Origen no permitido.' });
  }
  const clearCookie = buildSessionCookie(req, '', 0);
  const accept = String(req.headers.accept || '');
  if (!accept.includes('application/json') && accept.includes('text/html')) {
    return sendRedirect(res, '/login', { 'Set-Cookie': clearCookie });
  }
  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
    res.writeHead(405, {
      ...SECURITY_HEADERS,
      Allow: 'GET, HEAD, POST',
      'Content-Type': 'text/plain; charset=utf-8'
    });
    res.end('Method Not Allowed\n');
    return;
  }

  let pathname;
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch (_) {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request\n');
    return;
  }

  // Healthcheck público para Docker
  if (pathname === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
    const body = Buffer.from('ok\n', 'utf8');
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': body.length
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }

  if (pathname === '/favicon.ico' && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(204, SECURITY_HEADERS);
    res.end();
    return;
  }

  // Endpoints de autenticación
  if (pathname === '/api/login' && req.method === 'POST') {
    handleLogin(req, res).catch((err) => {
      console.error('[ERROR] /api/login:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'Error interno del servidor.' });
      }
    });
    return;
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    handleLogout(req, res);
    return;
  }

  const session = verifySession(req);

  if (pathname === '/api/me' && req.method === 'GET') {
    if (!session) {
      return sendJson(res, 401, { authenticated: false });
    }
    return sendJson(res, 200, { authenticated: true, username: session.username });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed\n');
    return;
  }

  // Si ya inició sesión y entra a /login, redirigir al panel principal
  if (pathname === '/login' && session) {
    return sendRedirect(res, '/');
  }

  const asset = ASSETS.get(pathname);
  if (!asset) {
    if (!session && wantsHtml(req, pathname)) {
      return sendRedirect(res, '/login');
    }
    res.writeHead(404, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : 'Not Found\n');
    return;
  }

  if (!asset.isPublic && !session) {
    if (wantsHtml(req, pathname)) {
      return sendRedirect(res, '/login');
    }
    return sendJson(res, 401, { ok: false, error: 'No autorizado.' });
  }

  sendAsset(req, res, asset);
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, HOST, () => {
  console.log(`[INFO] Alternativawsp escuchando en http://${HOST}:${PORT} (usuario configurado: ${AUTH_USER})`);
});

function shutdown(signal) {
  console.log(`[INFO] Recibido ${signal}, cerrando servidor...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
