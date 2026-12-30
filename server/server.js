'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createStore } = require('./db');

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
const DB_PATH = (process.env.DB_PATH || '').trim() || path.join(ROOT_DIR, 'data', 'alternativawsp.db');

if (!AUTH_USER || !AUTH_PASS) {
  console.error('[ERROR] Faltan AUTH_USER o AUTH_PASS en las variables de entorno (.env).');
  process.exit(1);
}

const store = createStore(DB_PATH);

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
    "img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob: http://127.0.0.1:* http://localhost:*; " +
    "object-src 'none'; base-uri 'self'; frame-ancestors 'none';"
};

const MAX_URL_LENGTH = 2048;
const MAX_BATCH_BODY_BYTES = 10 * 1024 * 1024; // 10 MB para planillas grandes
const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;
const MAX_SSE_CLIENTS = 50;

const SUSPICIOUS_PATH_RE = new RegExp(
  '(^|/)\\.' +
  '|\\.\\.' +
  '|\\\\' +
  '|//' +
  '|%2e%2e|%5c|%00' +
  '|/(admin|config|debug|phpinfo|phpmyadmin|wp-admin|wp-login|proc|etc)(/|$)' +
  '|(config\\.json|settings\\.py|secrets\\.|dockerfile|docker-compose|package\\.json|server\\.js|db\\.js|bash_history|etc/passwd|etc/shadow|windows/system32)',
  'i'
);

function isSuspiciousRequest(rawUrl, pathname) {
  if (typeof rawUrl !== 'string' || rawUrl.length > MAX_URL_LENGTH) return true;
  if (/[\x00-\x1f\x7f]/.test(rawUrl)) return true;

  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch (_) {
    return true;
  }

  if (/[\x00-\x1f\x7f]/.test(decoded)) return true;
  return SUSPICIOUS_PATH_RE.test(rawUrl) || SUSPICIOUS_PATH_RE.test(decoded);
}

// Lista explícita de archivos servibles (evita exponer .env, server/, Dockerfile, etc.)
const ASSET_MANIFEST = [
  { url: '/login', file: 'login.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: true },
  { url: '/styles.css', file: 'styles.css', type: 'text/css; charset=utf-8', cache: 'public, no-cache', isPublic: true },
  { url: '/js/login.js', file: 'js/login.js', type: 'application/javascript; charset=utf-8', cache: 'public, no-cache', isPublic: true },

  { url: '/', file: 'index.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: false },
  { url: '/index', file: 'index.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: false },
  { url: '/cola', file: 'cola.html', type: 'text/html; charset=utf-8', cache: 'no-store', isPublic: false },
  { url: '/js/templates.js', file: 'js/templates.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/phone.js', file: 'js/phone.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/excel.js', file: 'js/excel.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/app.js', file: 'js/app.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/js/cola.js', file: 'js/cola.js', type: 'application/javascript; charset=utf-8', cache: 'private, no-cache', isPublic: false },
  { url: '/vendor/xlsx.full.min.js', file: 'vendor/xlsx.full.min.js', type: 'application/javascript; charset=utf-8', cache: 'private, max-age=604800', isPublic: false }
];

// Redirecciones limpias para quitar ".html" y barras finales en las URLs de las vistas
const CLEAN_URL_REDIRECTS = new Map([
  ['/index.html', '/'],
  ['/index/', '/'],
  ['/cola.html', '/cola'],
  ['/cola/', '/cola'],
  ['/login.html', '/login'],
  ['/login/', '/login']
]);

const ASSETS = new Map();
for (const entry of ASSET_MANIFEST) {
  const fullPath = path.join(ROOT_DIR, entry.file);
  const raw = fs.readFileSync(fullPath);
  const gzip = raw.length >= 1024 ? zlib.gzipSync(raw, { level: 6 }) : null;
  const etag = '"' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) + '"';
  ASSETS.set(entry.url, {
    raw,
    gzip,
    etag,
    contentType: entry.type,
    cacheControl: entry.cache,
    isPublic: entry.isPublic
  });
}

// Canal SSE para sincronización en tiempo real entre PCs conectadas
const sseClients = new Set();

function broadcastSse(eventName, payload) {
  if (sseClients.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of Array.from(sseClients)) {
    try {
      client.write(serialized);
    } catch (_) {
      sseClients.delete(client);
      try {
        client.end();
      } catch (__) {
        // Ignore
      }
    }
  }
}

function broadcastPresence() {
  broadcastSse('presence', { clients: sseClients.size });
}

const sseHeartbeatTimer = setInterval(() => {
  if (sseClients.size === 0) return;
  for (const client of Array.from(sseClients)) {
    try {
      client.write(': ping\n\n');
    } catch (_) {
      sseClients.delete(client);
    }
  }
}, 25000);
sseHeartbeatTimer.unref();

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

async function readJsonBody(req, maxBytes) {
  const raw = await readRequestBody(req, maxBytes);
  if (!raw || !raw.trim()) return {};
  return JSON.parse(raw);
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

function sendEmpty(res, statusCode) {
  const headers = {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store'
  };
  if (statusCode !== 204 && statusCode !== 304) {
    headers['Content-Length'] = 0;
  }
  res.writeHead(statusCode, headers);
  res.end();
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
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': asset.contentType,
    'Cache-Control': asset.cacheControl
  };

  if (asset.etag && asset.cacheControl !== 'no-store') {
    headers.ETag = asset.etag;
    const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
    if (ifNoneMatch === asset.etag || ifNoneMatch === `W/${asset.etag}`) {
      if (asset.gzip) {
        headers.Vary = 'Accept-Encoding';
      }
      res.writeHead(304, headers);
      res.end();
      return;
    }
  }

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const useGzip = Boolean(asset.gzip) && /\bgzip\b/i.test(acceptEncoding);
  const body = useGzip ? asset.gzip : asset.raw;

  headers['Content-Length'] = body.length;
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
  if (pathname === '/' || pathname === '/index' || pathname === '/cola') return true;
  const accept = String(req.headers.accept || '');
  return accept.includes('text/html');
}

async function handleLogin(req, res) {
  if (!isValidSameOrigin(req)) {
    return sendEmpty(res, 403);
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
    return sendEmpty(res, code);
  }

  let creds;
  try {
    creds = parseLoginPayload(rawBody, req.headers['content-type']);
  } catch (_) {
    return sendEmpty(res, 400);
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
  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
}

function handleLogout(req, res) {
  if (!isValidSameOrigin(req)) {
    return sendEmpty(res, 403);
  }
  const clearCookie = buildSessionCookie(req, '', 0);
  const accept = String(req.headers.accept || '');
  if (!accept.includes('application/json') && accept.includes('text/html')) {
    return sendRedirect(res, '/login', { 'Set-Cookie': clearCookie });
  }
  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
}

function handleSseStream(req, res) {
  if (sseClients.size >= MAX_SSE_CLIENTS) {
    return sendEmpty(res, 503);
  }

  req.setTimeout(0);
  res.setTimeout(0);

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  sseClients.add(res);
  const state = store.getFullState();
  res.write(`event: ready\ndata: ${JSON.stringify({ revision: state.revision, clients: sseClients.size })}\n\n`);
  broadcastPresence();

  req.on('close', () => {
    sseClients.delete(res);
    broadcastPresence();
  });
}

async function handleApiRequest(req, res, pathname) {
  // Endpoints de solo lectura
  if (pathname === '/api/me' && req.method === 'GET') {
    return sendJson(res, 200, { authenticated: true, realtime: true });
  }

  if (pathname === '/api/state' && req.method === 'GET') {
    const state = store.getFullState();
    return sendJson(res, 200, {
      ok: true,
      clients: sseClients.size,
      ...state
    });
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    handleSseStream(req, res);
    return;
  }

  const batchGetMatch = pathname.match(/^\/api\/batches\/([0-9]+)$/);
  if (batchGetMatch && req.method === 'GET') {
    const batchId = Number.parseInt(batchGetMatch[1], 10);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return sendEmpty(res, 400);
    }
    const batch = store.getBatchById(batchId);
    if (!batch) {
      return sendEmpty(res, 404);
    }
    return sendJson(res, 200, { ok: true, batch });
  }

  // Endpoints de escritura: exigir protección anti-CSRF SameOrigin
  if (!isValidSameOrigin(req)) {
    return sendEmpty(res, 403);
  }

  if (pathname === '/api/batch' && req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req, MAX_BATCH_BODY_BYTES);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    if (!body || !Array.isArray(body.items) || body.items.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'El lote no contiene contactos.' });
    }

    const result = store.enqueueBatch(body);
    broadcastSse('state_refresh', {
      reason: 'batch_loaded',
      revision: result.revision,
      activityEntry: result.activityEntry
    });

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      addedBatch: result.addedBatch,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/batch' && req.method === 'DELETE') {
    const result = store.clearBatch();
    broadcastSse('state_refresh', {
      reason: 'batch_cleared',
      revision: result.revision,
      activityEntry: result.activityEntry
    });

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/batches/completed' && req.method === 'DELETE') {
    const result = store.clearCompletedBatches();
    if (result.deletedCount > 0) {
      broadcastSse('state_refresh', {
        reason: 'batch_cleared',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      deletedCount: result.deletedCount,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  const batchDeleteMatch = pathname.match(/^\/api\/batches\/([0-9]+)$/);
  if (batchDeleteMatch && req.method === 'DELETE') {
    const batchId = Number.parseInt(batchDeleteMatch[1], 10);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return sendEmpty(res, 400);
    }

    const result = store.deleteBatch(batchId);
    if (!result) {
      return sendEmpty(res, 404);
    }

    broadcastSse('state_refresh', {
      reason: 'batch_deleted',
      revision: result.revision,
      activityEntry: result.activityEntry
    });

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      deletedId: result.deletedId,
      promotedBatch: result.promotedBatch,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  const batchActivateMatch = pathname.match(/^\/api\/batches\/([0-9]+)\/activate$/);
  if (batchActivateMatch && req.method === 'POST') {
    const batchId = Number.parseInt(batchActivateMatch[1], 10);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return sendEmpty(res, 400);
    }

    // Drenar body opcional antes de responder para evitar cortes keep-alive detrás de Nginx
    try {
      await readRequestBody(req, 4096);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    const result = store.activateBatch(batchId);
    if (!result) {
      return sendEmpty(res, 404);
    }
    if (result.completed) {
      return sendJson(res, 400, { ok: false, error: 'El lote ya está completado.' });
    }

    if (!result.unchanged) {
      broadcastSse('state_refresh', {
        reason: 'batch_activated',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      pausedBatch: result.pausedBatch || null,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/batches/reorder' && req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req, 65536);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    if (!body || !Array.isArray(body.orderedIds)) {
      return sendJson(res, 400, { ok: false, error: 'Formato inválido (se espera orderedIds).' });
    }

    const result = store.reorderQueuedBatches(body.orderedIds);
    if (!result.unchanged) {
      broadcastSse('state_refresh', {
        reason: 'batch_reordered',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  const batchMoveMatch = pathname.match(/^\/api\/batches\/([0-9]+)\/move$/);
  if (batchMoveMatch && req.method === 'POST') {
    const batchId = Number.parseInt(batchMoveMatch[1], 10);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return sendEmpty(res, 400);
    }

    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (_) {
      return sendEmpty(res, 400);
    }

    const direction = body && (body.direction === 'up' || body.direction === 'down')
      ? body.direction
      : null;
    if (!direction) {
      return sendJson(res, 400, { ok: false, error: 'Dirección inválida (usar up o down).' });
    }

    const result = store.moveBatchInQueue(batchId, direction);
    if (result.notQueued) {
      return sendJson(res, 400, { ok: false, error: 'Solo se pueden reordenar lotes en cola de espera.' });
    }

    if (!result.unchanged) {
      broadcastSse('state_refresh', {
        reason: 'batch_reordered',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/batch/reroll' && req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req, MAX_BATCH_BODY_BYTES);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    if (!body || !Array.isArray(body.updates)) {
      return sendJson(res, 400, { ok: false, error: 'Formato inválido.' });
    }

    const result = store.bulkUpdateItemVariants(body.updates);
    broadcastSse('state_refresh', {
      reason: 'batch_rerolled',
      revision: result.revision,
      activityEntry: result.activityEntry
    });

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      count: result.count,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/items/claim-next' && req.method === 'POST') {
    let body = {};
    try {
      body = await readJsonBody(req, 4096);
    } catch (_) {
      return sendEmpty(res, 400);
    }

    const result = store.claimNextPending(body && body.preferredId, body && body.batchId);
    if (result.batchAdvanced) {
      broadcastSse('state_refresh', {
        reason: 'batch_advanced',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    } else if (result.item) {
      broadcastSse('item_updated', {
        revision: result.revision,
        item: result.item,
        queue: result.queue,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      item: result.item,
      queue: result.queue,
      batchAdvanced: Boolean(result.batchAdvanced),
      batchMismatch: Boolean(result.batchMismatch),
      batch: result.batch,
      activityEntry: result.activityEntry
    });
  }

  const itemMatch = pathname.match(/^\/api\/items\/([^/]+)$/);
  if (itemMatch && req.method === 'PATCH') {
    let itemId;
    try {
      itemId = decodeURIComponent(itemMatch[1]);
    } catch (_) {
      return sendEmpty(res, 400);
    }

    let body;
    try {
      body = await readJsonBody(req, 65536);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    const result = store.updateItem(itemId, body || {});
    if (!result) {
      return sendEmpty(res, 404);
    }
    if (result.invalid) {
      return sendJson(res, 400, { ok: false, error: 'Contacto con teléfono inválido.' });
    }

    if (result.batchAdvanced || result.queueChanged) {
      broadcastSse('state_refresh', {
        reason: result.batchAdvanced ? 'batch_advanced' : 'queue_updated',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    } else if (result.activityEntry) {
      broadcastSse('item_updated', {
        revision: result.revision,
        item: result.item,
        queue: result.queue,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      item: result.item,
      queue: result.queue,
      batchAdvanced: Boolean(result.batchAdvanced),
      queueChanged: Boolean(result.queueChanged),
      batch: result.batch,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/settings/name-order' && req.method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    const rawOrder = body && body.nameOrder;
    if (rawOrder !== 'nombre_apellido' && rawOrder !== 'apellido_nombre') {
      return sendJson(res, 400, { ok: false, error: 'Orden inválido (usar nombre_apellido o apellido_nombre).' });
    }

    const result = store.setNameOrder(rawOrder);
    if (!result.unchanged) {
      broadcastSse('state_refresh', {
        reason: 'name_order_updated',
        revision: result.revision,
        activityEntry: result.activityEntry
      });
    }

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      nameOrder: result.nameOrder,
      updatedCount: result.updatedCount,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  if (pathname === '/api/variants' && req.method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req, MAX_JSON_BODY_BYTES);
    } catch (err) {
      return sendEmpty(res, err && err.statusCode === 413 ? 413 : 400);
    }

    if (!body || !Array.isArray(body.variants) || body.variants.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'Ingresá al menos una variante.' });
    }

    const result = store.saveVariants(body.variants, body.pendingUpdates || [], body.nameOrder);
    broadcastSse('state_refresh', {
      reason: 'variants_updated',
      revision: result.revision,
      activityEntry: result.activityEntry
    });

    return sendJson(res, 200, {
      ok: true,
      revision: result.revision,
      variants: result.variants,
      nameOrder: result.nameOrder,
      batch: result.batch,
      queue: result.queue,
      activityEntry: result.activityEntry
    });
  }

  return sendEmpty(res, 404);
}

const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

const server = http.createServer((req, res) => {
  try {
    if (!ALLOWED_METHODS.has(req.method)) {
      return sendEmpty(res, 405);
    }

    const rawUrl = req.url || '/';
    let pathname;
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch (_) {
      return sendEmpty(res, 400);
    }

    // Bloqueo fail-closed y opaco ante rutas sospechosas, dotfiles o path traversal
    if (isSuspiciousRequest(rawUrl, pathname)) {
      return sendEmpty(res, 404);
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
      return sendEmpty(res, 204);
    }

    // Endpoints de autenticación públicos
    if (pathname === '/api/login' && req.method === 'POST') {
      handleLogin(req, res).catch(() => {
        if (!res.headersSent) {
          sendEmpty(res, 500);
        }
      });
      return;
    }

    if (pathname === '/api/logout' && req.method === 'POST') {
      handleLogout(req, res);
      return;
    }

    const session = verifySession(req);

    // Endpoints de la API compartida (todos requieren sesión válida)
    if (pathname.startsWith('/api/')) {
      if (!session) {
        return sendEmpty(res, 401);
      }
      handleApiRequest(req, res, pathname).catch(() => {
        if (!res.headersSent) {
          sendEmpty(res, 500);
        }
      });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendEmpty(res, 404);
    }

    // Normalizar URLs sin ".html" (ej: /cola.html -> /cola, /index.html -> /)
    const cleanTarget = CLEAN_URL_REDIRECTS.get(pathname);
    if (cleanTarget) {
      return sendRedirect(res, cleanTarget);
    }

    // Si ya inició sesión y entra a /login, redirigir al panel principal
    if (pathname === '/login' && session) {
      return sendRedirect(res, '/');
    }

    const asset = ASSETS.get(pathname);
    if (!asset) {
      return sendEmpty(res, 404);
    }

    if (!asset.isPublic && !session) {
      if (wantsHtml(req, pathname)) {
        return sendRedirect(res, '/login');
      }
      return sendEmpty(res, 401);
    }

    sendAsset(req, res, asset);
  } catch (_) {
    if (!res.headersSent) {
      sendEmpty(res, 500);
    }
  }
});

server.on('clientError', (_err, socket) => {
  if (socket.writable) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  }
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, HOST, () => {
  console.log(`[INFO] Alternativawsp escuchando en http://${HOST}:${PORT} (SQLite: ${store.dbPath})`);
});

function shutdown(signal) {
  console.log(`[INFO] Recibido ${signal}, cerrando servidor...`);
  clearInterval(sseHeartbeatTimer);
  for (const client of Array.from(sseClients)) {
    try {
      client.end();
    } catch (_) {
      // Ignore
    }
  }
  sseClients.clear();
  server.close(() => {
    store.close();
    process.exit(0);
  });
  setTimeout(() => {
    store.close();
    process.exit(0);
  }, 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
