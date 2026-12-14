'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const scrypt = promisify(crypto.scrypt);

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DECK_DIR = path.join(DATA_DIR, 'decks');
const DB_FILE = path.join(DATA_DIR, 'venturesprig.sqlite');
const LEGACY_FILE = path.join(DATA_DIR, 'store.json');
const PORT = Number(process.env.PORT || 3000);
const MAX_DECK_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = 15 * 1024 * 1024;
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const sessions = new Map();

fs.mkdirSync(DECK_DIR, { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
db.exec(
  'CREATE TABLE IF NOT EXISTS users (' +
  'id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, ' +
  'age INTEGER NOT NULL CHECK(age >= 13 AND age <= 100), qualification TEXT NOT NULL DEFAULT "", ' +
  'situation TEXT NOT NULL DEFAULT "", password_hash TEXT NOT NULL, created_at TEXT NOT NULL' +
  ') STRICT; ' +
  'CREATE TABLE IF NOT EXISTS ideas (' +
  'id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, stage TEXT NOT NULL, summary TEXT NOT NULL, ' +
  'author_name TEXT NOT NULL, user_id TEXT REFERENCES users(id) ON DELETE SET NULL, deck_file TEXT, created_at TEXT NOT NULL' +
  ') STRICT; ' +
  'CREATE TABLE IF NOT EXISTS visits (' +
  'visit_date TEXT NOT NULL, page_path TEXT NOT NULL, view_count INTEGER NOT NULL DEFAULT 0, ' +
  'PRIMARY KEY(visit_date, page_path)' +
  ') STRICT; ' +
  'CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;'
);

function migrateLegacyJson() {
  if (db.prepare('SELECT value FROM metadata WHERE key = ?').get('legacy_json_migrated')) return;
  let legacy = { users: [], ideas: [] };
  if (fs.existsSync(LEGACY_FILE)) {
    try { legacy = JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8')); }
    catch { console.warn('Legacy JSON data could not be read; leaving it untouched.'); }
  }
  const addUser = db.prepare('INSERT OR IGNORE INTO users (id,name,email,phone,age,qualification,situation,password_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const addIdea = db.prepare('INSERT OR IGNORE INTO ideas (id,title,category,stage,summary,author_name,user_id,deck_file,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const user of (Array.isArray(legacy.users) ? legacy.users : [])) {
      if (!user.id || !user.email || !user.passwordHash) continue;
      addUser.run(user.id, user.name || 'Member', String(user.email).toLowerCase(), user.phone || '', Number(user.age) || 13, user.qualification || '', user.situation || '', user.passwordHash, user.createdAt || new Date().toISOString());
    }
    for (const idea of (Array.isArray(legacy.ideas) ? legacy.ideas : [])) {
      if (!idea.id || !idea.title) continue;
      addIdea.run(idea.id, idea.title, idea.category || 'Other', idea.stage || 'Just an idea', idea.summary || '', idea.authorName || idea.author || 'Community member', idea.userId || null, idea.deckFile || null, idea.createdAt || new Date().toISOString());
    }
    db.prepare('INSERT INTO metadata (key,value) VALUES (?,?)').run('legacy_json_migrated', new Date().toISOString());
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
migrateLegacyJson();
function seedExampleIdeasIfEmpty() {
  const total = db.prepare('SELECT COUNT(*) AS total FROM ideas').get().total;
  if (Number(total) > 0) return;
  const insert = db.prepare('INSERT INTO ideas (id,title,category,stage,summary,author_name,user_id,deck_file,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const now = Date.now();
  const examples = [
    ['StudyLoop','Education','Building a prototype','A peer study matching space that helps students find a focused study partner for the subjects they are learning.','Aarav'],
    ['SecondServe','Social impact','Researching','Connecting local cafes with community fridges so good food can reach people who need it instead of going to waste.','Mira'],
    ['GreenSteps','Technology','Just an idea','A simple app that helps neighbourhoods track small climate actions and celebrate the progress they make together.','Dev']
  ];
  examples.forEach((idea, index) => insert.run(crypto.randomUUID(), idea[0], idea[1], idea[2], idea[3], idea[4], null, null, new Date(now - index * 1000).toISOString()));
}
seedExampleIdeasIfEmpty();

const json = (res, status, body, extra = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(body));
};
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request is too large.'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); }
      catch { reject(Object.assign(new Error('Invalid request.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
function cookieMap(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    try { result[decodeURIComponent(part.slice(0, separator).trim())] = decodeURIComponent(part.slice(separator + 1).trim()); }
    catch { /* Ignore malformed cookies. */ }
  }
  return result;
}
function currentUser(req) {
  const sid = cookieMap(req).venturesprig_session;
  const entry = sid && sessions.get(sid);
  if (!entry) return null;
  if (entry.expires < Date.now()) { sessions.delete(sid); return null; }
  entry.expires = Date.now() + SESSION_MS;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(entry.userId) || null;
}
function publicUser(user) {
  return { name: user.name, email: user.email, phone: user.phone, age: user.age, qualification: user.qualification, situation: user.situation };
}
function issueSession(res, user) {
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, { userId: user.id, expires: Date.now() + SESSION_MS });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', 'venturesprig_session=' + sid + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (SESSION_MS / 1000) + secure);
}
function clearSession(req, res) {
  const sid = cookieMap(req).venturesprig_session;
  if (sid) sessions.delete(sid);
  res.setHeader('Set-Cookie', 'venturesprig_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
  return origin === proto + '://' + host;
}
function recordPageView() {
  const date = new Date().toISOString().slice(0, 10);
  db.prepare('INSERT INTO visits (visit_date,page_path,view_count) VALUES (?, ?, 1) ON CONFLICT(visit_date,page_path) DO UPDATE SET view_count = view_count + 1').run(date, '/');
}
function siteStats() {
  const visits = db.prepare('SELECT COALESCE(SUM(view_count),0) AS total FROM visits').get().total;
  const members = db.prepare('SELECT COUNT(*) AS total FROM users').get().total;
  return { totalVisits: Number(visits), members: Number(members) };
}
async function api(req, res, url) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !sameOrigin(req)) return json(res, 403, { error: 'Request origin is not allowed.' });
  if (req.method === 'GET' && url.pathname === '/api/me') {
    const user = currentUser(req);
    return json(res, 200, { user: user ? publicUser(user) : null });
  }
  if (req.method === 'GET' && url.pathname === '/api/stats') return json(res, 200, siteStats());
  if (req.method === 'POST' && url.pathname === '/api/register') {
    const b = await readBody(req);
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const phone = String(b.phone || '').trim();
    const password = String(b.password || '');
    const age = Number(b.age);
    if (name.length < 2 || name.length > 80 || !/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return json(res, 400, { error: 'Enter a valid name and email.' });
    if (!/^\+?[0-9 ()-]{7,20}$/.test(phone) || phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15) return json(res, 400, { error: 'Enter a valid phone number.' });
    if (password.length < 10 || password.length > 200) return json(res, 400, { error: 'Use a password with at least 10 characters.' });
    if (!Number.isInteger(age) || age < 13 || age > 100) return json(res, 400, { error: 'Age must be between 13 and 100.' });
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return json(res, 409, { error: 'An account already uses that email.' });
    const salt = crypto.randomBytes(16);
    const derived = await scrypt(password, salt, 64);
    const user = {
      id: crypto.randomUUID(), name, email, phone, age,
      qualification: String(b.qualification || '').trim().slice(0, 120),
      situation: String(b.situation || '').slice(0, 80),
      passwordHash: salt.toString('hex') + ':' + derived.toString('hex'),
      createdAt: new Date().toISOString()
    };
    db.prepare('INSERT INTO users (id,name,email,phone,age,qualification,situation,password_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(user.id, user.name, user.email, user.phone, user.age, user.qualification, user.situation, user.passwordHash, user.createdAt);
    issueSession(res, user);
    return json(res, 201, { user: publicUser(user) });
  }
  if (req.method === 'POST' && url.pathname === '/api/login') {
    const b = await readBody(req);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return json(res, 401, { error: 'Email or password is incorrect.' });
    const hashParts = user.password_hash.split(':');
    const actual = await scrypt(password, Buffer.from(hashParts[0], 'hex'), 64);
    const expected = Buffer.from(hashParts[1], 'hex');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return json(res, 401, { error: 'Email or password is incorrect.' });
    issueSession(res, user);
    return json(res, 200, { user: publicUser(user) });
  }
  if (req.method === 'POST' && url.pathname === '/api/logout') {
    clearSession(req, res);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && url.pathname === '/api/ideas') {
    const ideas = db.prepare('SELECT id,title,category,stage,summary,author_name AS authorName,deck_file AS deckFile,created_at AS createdAt FROM ideas ORDER BY created_at DESC').all();
    return json(res, 200, { ideas: ideas.map(idea => ({ id: idea.id, title: idea.title, category: idea.category, stage: idea.stage, summary: idea.summary, authorName: idea.authorName, hasDeck: Boolean(idea.deckFile), createdAt: idea.createdAt })) });
  }
  if (req.method === 'POST' && url.pathname === '/api/ideas') {
    const user = currentUser(req);
    if (!user) return json(res, 401, { error: 'Log in to share an idea.' });
    const b = await readBody(req);
    const title = String(b.title || '').trim();
    const summary = String(b.summary || '').trim();
    if (title.length < 2 || title.length > 100 || summary.length < 10 || summary.length > 1000) return json(res, 400, { error: 'Add an idea name and a summary of at least 10 characters.' });
    let deckFile = null;
    if (b.deckData) {
      if (typeof b.deckData !== 'string' || b.deckData.length > Math.ceil(MAX_DECK_BYTES * 4 / 3) + 100) return json(res, 413, { error: 'Pitch deck must be 10 MB or smaller.' });
      const match = b.deckData.match(/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return json(res, 400, { error: 'Pitch deck must be a PDF.' });
      const bytes = Buffer.from(match[1], 'base64');
      if (bytes.length > MAX_DECK_BYTES || bytes.subarray(0, 5).toString() !== '%PDF-') return json(res, 400, { error: 'That file is not a valid PDF or is over 10 MB.' });
      deckFile = crypto.randomUUID() + '.pdf';
      await fs.promises.writeFile(path.join(DECK_DIR, deckFile), bytes, { flag: 'wx', mode: 0o600 });
    }
    const idea = {
      id: crypto.randomUUID(), title,
      category: String(b.category || 'Other').slice(0, 40),
      stage: String(b.stage || 'Just an idea').slice(0, 50),
      summary, authorName: user.name, userId: user.id, deckFile,
      createdAt: new Date().toISOString()
    };
    db.prepare('INSERT INTO ideas (id,title,category,stage,summary,author_name,user_id,deck_file,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(idea.id, idea.title, idea.category, idea.stage, idea.summary, idea.authorName, idea.userId, idea.deckFile, idea.createdAt);
    return json(res, 201, { idea: { id: idea.id, title: idea.title, category: idea.category, stage: idea.stage, summary: idea.summary, authorName: idea.authorName, hasDeck: Boolean(idea.deckFile), createdAt: idea.createdAt } });
  }
  const deckMatch = url.pathname.match(/^\/api\/ideas\/([a-f0-9-]+)\/deck$/i);
  if (req.method === 'GET' && deckMatch) {
    if (!currentUser(req)) return json(res, 401, { error: 'Log in to view shared pitch decks.' });
    const idea = db.prepare('SELECT deck_file FROM ideas WHERE id = ?').get(deckMatch[1]);
    if (!idea || !idea.deck_file) return json(res, 404, { error: 'Pitch deck not found.' });
    const file = path.join(DECK_DIR, path.basename(idea.deck_file));
    if (!fs.existsSync(file)) return json(res, 404, { error: 'Pitch deck not found.' });
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="' + deckMatch[1] + '-pitch-deck.pdf"', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    return fs.createReadStream(file).pipe(res);
  }
  return json(res, 404, { error: 'Not found.' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' });
    const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const referenceDeck = /^reference-decks\/(studyloop|greensteps|secondserve)-reference\.pdf$/.test(relative);
    if (!['index.html', 'app.js'].includes(relative) && !referenceDeck) return json(res, 404, { error: 'Not found.' });
    const filePath = path.join(ROOT, relative);
    let pdfBody = null;
    if (referenceDeck && !fs.existsSync(filePath)) {
      const encodedPath = filePath + '.b64';
      if (!fs.existsSync(encodedPath)) return json(res, 404, { error: 'Not found.' });
      pdfBody = Buffer.from(fs.readFileSync(encodedPath, 'utf8').trim(), 'base64');
    }
    if (!pdfBody && (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile())) return json(res, 404, { error: 'Not found.' });
    if (req.method === 'GET' && relative === 'index.html') recordPageView();
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': ext === '.html' ? 'text/html; charset=utf-8' : ext === '.pdf' ? 'application/pdf' : 'text/javascript; charset=utf-8', ...(ext === '.pdf' ? { 'Content-Disposition': 'attachment' } : {}), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    if (req.method === 'HEAD') return res.end();
    if (pdfBody) return res.end(pdfBody);
    fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    if (!res.headersSent) json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong on the server.' });
    else res.destroy();
  }
});

server.listen(PORT, '0.0.0.0', () => console.log('VentureSprig is running on port ' + PORT));


