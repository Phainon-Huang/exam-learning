// REVIEW LAB · 本地服务
// 作用：① 托管 index.html  ② 转发 AI 批改到 DeepSeek（Key 只从环境变量读）
// 启动：DEEPSEEK_API_KEY=sk-xxx node server.mjs
// 无 Key 也能启动，只是 /api/ai/grade 会返回 503，前端会显示提示。
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQuestions, auditAll, TYPE_LABEL } from './parser.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// 读取同目录 .env（零依赖）。已存在的进程环境变量优先，不会被文件覆盖。
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnv(path.join(ROOT, '.env'));

// 本地默认只监听回环；云平台（只给 PORT）自动监听 0.0.0.0
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const PORT = Number(process.env.PORT || 5180);
const KEY = process.env.DEEPSEEK_API_KEY || '';
const BASE = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro';
const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 25000);
const MAX_ANSWER = 2000;
const RATE = { windowMs: 60000, max: 12 };
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 会话 30 天过期
// 允许跨域的前端来源（GitHub Pages 等）；默认 * ，可用 ALLOW_ORIGIN 收紧
const CORS_ORIGIN = process.env.ALLOW_ORIGIN || '*';

// 客观题识别接口（预留）：Key 存在服务端 .env，地址与格式按供应商文档配置。
// 未配置 OBJECTIVE_API_URL 时返回 501，前端显示「待接入」。
const OBJECTIVE_URL = process.env.OBJECTIVE_API_URL || '';
const OBJECTIVE_KEY = process.env.OBJECTIVE_API_KEY || '';
const OBJECTIVE_METHOD = (process.env.OBJECTIVE_API_METHOD || 'POST').toUpperCase();
const OBJECTIVE_PARAM = process.env.OBJECTIVE_API_PARAM || 'text';
const OBJECTIVE_AUTH = (process.env.OBJECTIVE_API_AUTH || 'bearer').toLowerCase();

// PaddleOCR 官方托管 API（AI Studio）· 异步任务：提交 → 轮询 → 下载 JSONL
// 鉴权用 AI Studio access token；Key 只在服务端。
const PADDLE_BASE = (process.env.PADDLEOCR_BASE_URL || 'https://paddleocr.aistudio-app.com').replace(/\/+$/, '');
const PADDLE_TOKEN = process.env.PADDLEOCR_ACCESS_TOKEN || '';
const PADDLE_MODEL = process.env.PADDLEOCR_OCR_MODEL || 'PP-OCRv6';
const PADDLE_FALLBACK = process.env.PADDLEOCR_FALLBACK_MODEL || 'PaddleOCR-VL-1.6';
const OCR_POLL_MS = Number(process.env.OCR_POLL_TIMEOUT_MS || 180000);
const OCR_MAX_BYTES = Number(process.env.OCR_MAX_BYTES || 10 * 1024 * 1024);

const TYPES = new Set(['translate', 'short', 'paraphrase', 'single', 'multi', 'judge']);

const SYSTEM_PROMPT = [
  '你是 REVIEW LAB 的英语练习批改助手，面向中国高校英语专业学生。',
  '任务：针对学生的作答，只说明“怎样改得更好”，不做分数排名，不写长篇分析，不重复题干。',
  '严格输出 JSON，不要输出任何 JSON 以外的字符，格式：',
  '{"verdict":"一句话总评，40 字以内","points":["改进点1","改进点2","改进点3","改进点4","改进点5"]}',
  '要求：',
  '1. points 必须正好 5 条；',
  '2. 每条 30 字以内，动词开头，具体可执行，能指到词、句式或结构；',
  '3. 语气是建议不是批评；不编造参考答案里没有的答案；',
  '4. 若学生答案明显空缺，就先给“先补出主干”类的建议。',
].join('\n');

const rateBuckets = new Map();

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(data),
  });
  res.end(data);
}

function clientIp(req) {
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function rateLimited(ip, key, max) {
  const bucketKey = (key || 'api') + ':' + ip;
  const limit = max || RATE.max;
  const now = Date.now();
  const b = rateBuckets.get(bucketKey);
  if (!b || now > b.reset) {
    rateBuckets.set(bucketKey, { count: 1, reset: now + RATE.windowMs });
    return false;
  }
  b.count += 1;
  return b.count > limit;
}

function readBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('body too large'), { code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')));
    req.on('error', reject);
  });
}

function clean(value, max) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

function extractJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('no json');
  return JSON.parse(raw.slice(start, end + 1));
}

function normalize(parsed) {
  const verdict = clean(parsed?.verdict, 160);
  const points = Array.isArray(parsed?.points)
    ? parsed.points.map((p) => clean(p, 120)).filter(Boolean)
    : [];
  if (!verdict && points.length === 0) throw new Error('empty result');
  return { verdict, points: points.slice(0, 5) };
}

async function callModel(messages, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const body = { model: MODEL, messages };
    if (opts.temperature != null) body.temperature = opts.temperature;
    if (opts.maxTokens) body.max_tokens = opts.maxTokens;
    if (opts.json) body.response_format = { type: 'json_object' };
    const res = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + KEY,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error('upstream ' + res.status);
      err.code = 'UPSTREAM';
      err.status = res.status;
      err.detail = text.slice(0, 300);
      throw err;
    }
    const data = JSON.parse(text);
    return { content: data?.choices?.[0]?.message?.content ?? '', usage: data?.usage ?? null };
  } catch (e) {
    if (e.name === 'AbortError') {
      const err = new Error('upstream timeout');
      err.code = 'TIMEOUT';
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function callDeepSeek(payload) {
  return callModel([{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: payload }], {
    temperature: 0.3,
    maxTokens: 1800,
    json: true,
  });
}

function buildUserMessage(body) {
  const lines = [
    '题型：' + (body.typeName || body.type || '未知'),
    '题库：' + clean(body.bank, 60),
    '题目：' + clean(body.stem, 1200),
  ];
  if (body.referenceAnswer) lines.push('参考答案：' + clean(body.referenceAnswer, 800));
  if (body.rubric) lines.push('评分要点：' + clean(body.rubric, 400));
  lines.push('学生作答：' + clean(body.studentAnswer || '（未填写）', MAX_ANSWER));
  lines.push('请按系统要求输出 JSON。');
  return lines.join('\n');
}

async function handleGrade(req, res) {
  const ip = clientIp(req);
  if (rateLimited(ip, 'ai', 20)) {
    return json(res, 429, { ok: false, code: 'RATE_LIMIT', message: '请求过于频繁，请稍后再试。' });
  }
  let body;
  try {
    body = JSON.parse((await readBody(req)) || '{}');
  } catch (e) {
    const code = e.code === 'TOO_LARGE' ? 'TOO_LARGE' : 'BAD_REQUEST';
    return json(res, 400, { ok: false, code, message: '请求体不是合法 JSON 或过大。' });
  }
  if (!TYPES.has(body.type)) {
    return json(res, 400, { ok: false, code: 'BAD_TYPE', message: '不支持的题型。' });
  }
  const answer = clean(body.studentAnswer, MAX_ANSWER);
  if (!answer) {
    return json(res, 400, { ok: false, code: 'EMPTY_ANSWER', message: '还没有填写作答内容。' });
  }
  if (!KEY) {
    return json(res, 503, {
      ok: false,
      code: 'NO_KEY',
      message: '后端未配置 DEEPSEEK_API_KEY，无法调用模型。',
    });
  }

  const started = Date.now();
  try {
    const upstream = await callDeepSeek(buildUserMessage({ ...body, studentAnswer: answer }));
    let parsed;
    try {
      parsed = extractJson(upstream.content);
    } catch {
      console.log('[grade] raw', String(upstream.content).slice(0, 300));
      return json(res, 502, { ok: false, code: 'BAD_OUTPUT', message: '模型返回内容无法解析为 JSON，请重试。' });
    }
    const result = normalize(parsed);
    if (result.points.length === 0) {
      return json(res, 502, { ok: false, code: 'BAD_OUTPUT', message: '模型没有返回改进建议，请重试。' });
    }
    console.log('[ai] grade ok', body.type, Date.now() - started + 'ms', 'points=' + result.points.length);
    return json(res, 200, { ok: true, result, model: MODEL, usage: upstream.usage });
  } catch (e) {
    const status = e.code === 'TIMEOUT' ? 504 : 502;
    console.log('[ai] grade fail', body.type, e.code || e.message, Date.now() - started + 'ms');
    return json(res, status, {
      ok: false,
      code: e.code || 'UPSTREAM',
      message: e.code === 'TIMEOUT' ? '模型响应超时，请稍后重试。' : '模型服务暂时不可用，请稍后重试。',
    });
  }
}

// 客观题识别接口：地址/格式按供应商文档配置，Key 只在服务端。
const ANSWER_KEYS = ['answer', 'data.answer', 'result.answer', 'text', 'content', 'data', 'result'];

function pickAnswer(data) {
  for (const key of ANSWER_KEYS) {
    let cur = data;
    for (const part of key.split('.')) {
      cur = cur && typeof cur === 'object' ? cur[part] : undefined;
    }
    if (typeof cur === 'string' && cur.trim()) return cur.trim();
    if (cur && typeof cur === 'object' && typeof cur.answer === 'string' && cur.answer.trim()) return cur.answer.trim();
  }
  return '';
}

function buildObjectiveRequest(text) {
  const url = new URL(OBJECTIVE_URL);
  const headers = { accept: 'application/json' };
  if (OBJECTIVE_KEY) {
    if (OBJECTIVE_AUTH === 'query') {
      url.searchParams.set('key', OBJECTIVE_KEY);
    } else if (OBJECTIVE_AUTH === 'header') {
      headers['X-API-Key'] = OBJECTIVE_KEY;
      headers['authorization'] = OBJECTIVE_KEY;
    } else {
      headers['authorization'] = 'Bearer ' + OBJECTIVE_KEY;
      headers['X-API-Key'] = OBJECTIVE_KEY;
    }
  }
  const payload = { [OBJECTIVE_PARAM]: text };
  if (OBJECTIVE_METHOD === 'GET') {
    for (const [k, v] of Object.entries(payload)) url.searchParams.set(k, v);
    return { url: url.toString(), init: { method: 'GET', headers } };
  }
  headers['content-type'] = 'application/json';
  return { url: url.toString(), init: { method: 'POST', headers, body: JSON.stringify(payload) } };
}

async function handleObjective(req, res) {
  if (!OBJECTIVE_URL) {
    return json(res, 501, {
      ok: false,
      code: 'NOT_CONFIGURED',
      message: '客观题识别接口尚未配置地址（OBJECTIVE_API_URL），暂不判定对错。',
    });
  }
  if (!OBJECTIVE_KEY) {
    return json(res, 503, {
      ok: false,
      code: 'NO_KEY',
      message: '识别接口已配置地址，但缺少 OBJECTIVE_API_KEY。',
    });
  }
  let text = '';
  try {
    const body = JSON.parse((await readBody(req)) || '{}');
    text = clean(body.text, 4000);
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON。' });
  }
  if (!text) {
    return json(res, 400, { ok: false, code: 'EMPTY_TEXT', message: '缺少待识别文本。' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const { url, init } = buildObjectiveRequest(text);
    const upstream = await fetch(url, { ...init, signal: controller.signal });
    const raw = await upstream.text();
    if (!upstream.ok) {
      console.log('[objective] upstream', upstream.status);
      return json(res, 502, {
        ok: false,
        code: 'UPSTREAM',
        message: '识别接口返回 ' + upstream.status + '，请检查地址、Key 与参数名。',
        upstreamStatus: upstream.status,
        upstreamBody: raw.slice(0, 300),
      });
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return json(res, 502, {
        ok: false,
        code: 'BAD_UPSTREAM_JSON',
        message: '识别接口返回的不是 JSON。',
        upstreamBody: raw.slice(0, 300),
      });
    }
    const answer = clean(pickAnswer(data), 16);
    if (!answer) {
      return json(res, 502, {
        ok: false,
        code: 'NO_ANSWER_FIELD',
        message: '识别接口没有返回可识别的答案字段。',
        upstreamBody: raw.slice(0, 300),
      });
    }
    console.log('[objective] ok', answer);
    return json(res, 200, { ok: true, answer, raw: data });
  } catch (e) {
    const timeout = e.name === 'AbortError';
    console.log('[objective] fail', timeout ? 'timeout' : e.message);
    return json(res, timeout ? 504 : 502, {
      ok: false,
      code: timeout ? 'TIMEOUT' : 'UPSTREAM',
      message: timeout ? '识别接口超时。' : '识别接口不可达：' + e.message,
    });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- AI 问答（学习助手 / 问问 AI） ----------
const CHAT_SYSTEM = [
  '你是 REVIEW LAB 的学习助手，面向中国高校英语专业学生。',
  '要求：用中文回答；先给结论再给理由；结合给出的题目上下文，不要脱离上下文空谈；',
  '不确定就直说不确定，不要编造课程标准答案；篇幅控制在 200 字内，除非学生要求展开；',
  '涉及语法或翻译时给最小可用的例句。',
].join('\n');

async function handleChat(req, res) {
  if (rateLimited(clientIp(req), 'ai', 20)) {
    return json(res, 429, { ok: false, code: 'RATE_LIMIT', message: '请求过于频繁，请稍后再试。' });
  }
  let body;
  try {
    body = JSON.parse((await readBody(req)) || '{}');
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON。' });
  }
  const history = Array.isArray(body.messages) ? body.messages.slice(-16) : [];
  const messages = history
    .map((m) => ({
      role: m && m.role === 'assistant' ? 'assistant' : 'user',
      content: String((m && m.content) || '').slice(0, 4000).trim(),
    }))
    .filter((m) => m.content);
  if (!messages.length) {
    return json(res, 400, { ok: false, code: 'NO_MESSAGE', message: '缺少提问内容。' });
  }
  if (!KEY) {
    return json(res, 503, { ok: false, code: 'NO_KEY', message: '后端未配置 DEEPSEEK_API_KEY，AI 问答不可用。' });
  }
  const ctx = body.context && typeof body.context === 'object' ? body.context : {};
  const ctxLines = [];
  if (ctx.bank) ctxLines.push('题库：' + clean(ctx.bank, 60));
  if (ctx.typeName) ctxLines.push('题型：' + clean(ctx.typeName, 20));
  if (ctx.stem) ctxLines.push('题目：' + clean(ctx.stem, 600));
  if (ctx.studentAnswer) ctxLines.push('学生作答：' + clean(ctx.studentAnswer, 600));
  if (ctx.referenceAnswer) ctxLines.push('参考答案：' + clean(ctx.referenceAnswer, 400));
  if (ctx.explanation) ctxLines.push('解析：' + clean(ctx.explanation, 400));
  const system = CHAT_SYSTEM + (ctxLines.length ? '\n\n当前题目上下文：\n' + ctxLines.join('\n') : '');

  const started = Date.now();
  try {
    const out = await callModel([{ role: 'system', content: system }, ...messages], {
      temperature: 0.6,
      maxTokens: 900,
      json: false,
    });
    console.log('[chat] ok', Date.now() - started + 'ms', 'msgs=' + messages.length);
    return json(res, 200, { ok: true, answer: out.content.trim(), model: MODEL, usage: out.usage });
  } catch (e) {
    console.log('[chat] fail', e.code || e.message);
    return json(res, e.code === 'TIMEOUT' ? 504 : 502, {
      ok: false,
      code: e.code || 'UPSTREAM',
      message: e.code === 'TIMEOUT' ? 'AI 响应超时，请重试。' : 'AI 服务暂时不可用，请稍后重试。',
    });
  }
}

// ---------- 账号与进度同步（本机文件存储） ----------
const DATA_DIR = path.join(ROOT, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESS_FILE = path.join(DATA_DIR, 'sessions.json');
const SYNC_DIR = path.join(DATA_DIR, 'sync');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
function readJsonFile(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJsonFile(file, obj) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8');
}
function normEmail(v) {
  return String(v || '').trim().toLowerCase();
}
function hashPassword(pw, salt) {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), useSalt, 32).toString('hex');
  return useSalt + ':' + hash;
}
function verifyPassword(pw, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const calc = crypto.scryptSync(String(pw), parts[0], 32);
  const want = Buffer.from(parts[1], 'hex');
  return calc.length === want.length && crypto.timingSafeEqual(calc, want);
}
function issueToken(email) {
  const sessions = readJsonFile(SESS_FILE, {});
  const token = crypto.randomBytes(24).toString('hex');
  sessions[token] = { email, createdAt: new Date().toISOString() };
  writeJsonFile(SESS_FILE, sessions);
  return token;
}
function currentUser(req) {
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  const sessions = readJsonFile(SESS_FILE, {});
  const hit = sessions[token];
  if (!hit) return null;
  if (hit.createdAt && Date.now() - Date.parse(hit.createdAt) > SESSION_TTL_MS) {
    delete sessions[token];
    writeJsonFile(SESS_FILE, sessions);
    return null;
  }
  const users = readJsonFile(USERS_FILE, {});
  if (!users[hit.email]) return null;
  return { email: hit.email, token };
}
function syncFileFor(email) {
  const key = crypto.createHash('sha1').update(email).digest('hex');
  return path.join(SYNC_DIR, key + '.json');
}

async function readJsonBody(req, limit = 2 * 1024 * 1024) {
  const raw = await readBody(req, limit);
  return raw ? JSON.parse(raw) : {};
}

async function handleRegister(req, res) {
  if (rateLimited(clientIp(req), 'auth', 10)) {
    return json(res, 429, { ok: false, code: 'RATE_LIMIT', message: '尝试太频繁，请稍后再试。' });
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON。' });
  }
  const email = normEmail(body.email);
  const password = String(body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(res, 400, { ok: false, code: 'BAD_EMAIL', message: '邮箱格式不正确。' });
  }
  if (password.length < 6) {
    return json(res, 400, { ok: false, code: 'WEAK_PASSWORD', message: '密码至少 6 位。' });
  }
  const users = readJsonFile(USERS_FILE, {});
  if (users[email]) {
    return json(res, 409, { ok: false, code: 'EXISTS', message: '这个邮箱已经注册过了。' });
  }
  users[email] = { email, password: hashPassword(password), createdAt: new Date().toISOString() };
  writeJsonFile(USERS_FILE, users);
  const token = issueToken(email);
  console.log('[auth] register', email);
  return json(res, 200, { ok: true, token, user: { email } });
}

async function handleLogin(req, res) {
  if (rateLimited(clientIp(req), 'auth', 10)) {
    return json(res, 429, { ok: false, code: 'RATE_LIMIT', message: '尝试太频繁，请稍后再试。' });
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON。' });
  }
  const email = normEmail(body.email);
  const password = String(body.password || '');
  const users = readJsonFile(USERS_FILE, {});
  const user = users[email];
  if (!user || !verifyPassword(password, user.password)) {
    return json(res, 401, { ok: false, code: 'BAD_CREDENTIALS', message: '邮箱或密码不对。' });
  }
  const token = issueToken(email);
  console.log('[auth] login', email);
  return json(res, 200, { ok: true, token, user: { email } });
}

function handleMe(req, res) {
  const who = currentUser(req);
  if (!who) return json(res, 401, { ok: false, code: 'UNAUTHORIZED', message: '未登录或登录已过期。' });
  return json(res, 200, { ok: true, user: { email: who.email } });
}

function handleLogout(req, res) {
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (token) {
    const sessions = readJsonFile(SESS_FILE, {});
    delete sessions[token];
    writeJsonFile(SESS_FILE, sessions);
  }
  return json(res, 200, { ok: true });
}

function handleSyncGet(req, res) {
  const who = currentUser(req);
  if (!who) return json(res, 401, { ok: false, code: 'UNAUTHORIZED', message: '未登录。' });
  const file = syncFileFor(who.email);
  const saved = readJsonFile(file, null);
  return json(res, 200, { ok: true, data: saved ? saved.data : null, updatedAt: saved ? saved.updatedAt : null });
}

async function handleSyncPut(req, res) {
  const who = currentUser(req);
  if (!who) return json(res, 401, { ok: false, code: 'UNAUTHORIZED', message: '未登录。' });
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON 或超过 2MB。' });
  }
  if (!body || typeof body.data !== 'object' || body.data === null) {
    return json(res, 400, { ok: false, code: 'NO_DATA', message: '缺少 data。' });
  }
  const file = syncFileFor(who.email);
  const saved = readJsonFile(file, null);
  const base = typeof body.baseUpdatedAt === 'string' ? body.baseUpdatedAt : null;
  const force = body.force === true;
  if (!force && saved && saved.updatedAt !== base) {
    console.log('[sync] conflict', who.email, 'base=' + base, 'server=' + saved.updatedAt);
    return json(res, 409, {
      ok: false,
      code: 'CONFLICT',
      message: '云端数据比你手上的新，请先选择覆盖方向。',
      updatedAt: saved.updatedAt,
    });
  }
  const updatedAt = new Date().toISOString();
  writeJsonFile(syncFileFor(who.email), { data: body.data, updatedAt });
  console.log('[sync] put', who.email, 'bytes=' + JSON.stringify(body.data).length);
  return json(res, 200, { ok: true, updatedAt });
}

// ---------- 拆题：OCR 文本 → 题目结构 ----------
async function handleParse(req, res) {
  let body;
  try {
    body = JSON.parse((await readBody(req, 512 * 1024)) || '{}');
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON。' });
  }
  const texts = Array.isArray(body.texts) ? body.texts : body.text ? [body.text] : [];
  if (!texts.length) {
    return json(res, 400, { ok: false, code: 'NO_TEXT', message: '缺少 texts 或 text。' });
  }
  try {
    const parsed = parseQuestions(texts);
    const questions = auditAll(parsed);
    const flagged = questions.filter((q) => q.issues.length).length;
    console.log('[parse] questions=' + questions.length + ' flagged=' + flagged + ' blocks=' + texts.length);
    return json(res, 200, { ok: true, count: questions.length, flagged, questions, labels: TYPE_LABEL });
  } catch (e) {
    console.log('[parse] fail', e.message);
    return json(res, 500, { ok: false, code: 'PARSE_FAILED', message: '拆题失败：' + e.message });
  }
}

// ---------- AI 复核：给拆出来的题做“体检” ----------
const REVIEW_PROMPT = [
  '你是试卷数字化质检助手。输入是 OCR + 规则拆出来的题目 JSON。',
  '任务：只判断每题是否存在「表述不合理」或「排版/结构错乱」，不要改写题目，不要补答案。',
  '重点看：题干不通顺或明显缺字、选项语义不通/与题干错位、答案与选项矛盾、多选却被标成单选、题目被截断、乱码。',
  '严格输出 JSON，无其他字符：{"items":[{"index":0,"level":"ok"|"check","reason":"不超过 20 字，ok 时留空"}]}',
  'rules：每题必须有一项；level 只能是 ok 或 check；reason 只写最要紧的一条。',
].join('\n');

async function handleReview(req, res) {
  if (rateLimited(clientIp(req), 'ai', 20)) {
    return json(res, 429, { ok: false, code: 'RATE_LIMIT', message: '请求过于频繁，请稍后再试。' });
  }
  let body;
  try {
    body = JSON.parse((await readBody(req, 256 * 1024)) || '{}');
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求体不是合法 JSON。' });
  }
  const questions = Array.isArray(body.questions) ? body.questions.slice(0, 40) : [];
  if (!questions.length) {
    return json(res, 400, { ok: false, code: 'NO_QUESTIONS', message: '缺少 questions。' });
  }
  if (!KEY) {
    return json(res, 503, { ok: false, code: 'NO_KEY', message: '后端未配置 DEEPSEEK_API_KEY，AI 复核不可用。' });
  }
  // 只把判断需要的字段发过去，避免泄露无关内容
  const compact = questions.map((q, i) => ({
    index: i,
    no: q.no,
    type: q.type,
    stem: String(q.stem || '').slice(0, 400),
    options: (q.options || []).map((o) => ({ key: o.key, text: String(o.text || '').slice(0, 200) })),
    answer: String(q.answer || ''),
  }));
  try {
    const upstream = await callDeepSeek(REVIEW_PROMPT + '\n\n题目 JSON：\n' + JSON.stringify(compact));
    let parsed;
    try {
      parsed = extractJson(upstream.content);
    } catch {
      return json(res, 502, { ok: false, code: 'BAD_OUTPUT', message: 'AI 返回内容无法解析。' });
    }
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    const out = compact.map((q, i) => {
      const hit = items.find((x) => Number(x.index) === i) || {};
      const level = hit.level === 'check' ? 'check' : 'ok';
      return { index: i, level, reason: level === 'check' ? clean(hit.reason, 60) || 'AI 认为需要核对' : '' };
    });
    console.log('[review] questions=' + out.length + ' flagged=' + out.filter((x) => x.level === 'check').length);
    return json(res, 200, { ok: true, items: out, model: MODEL });
  } catch (e) {
    console.log('[review] fail', e.code || e.message);
    return json(res, e.code === 'TIMEOUT' ? 504 : 502, {
      ok: false,
      code: e.code || 'UPSTREAM',
      message: e.code === 'TIMEOUT' ? 'AI 复核超时。' : 'AI 复核调用失败。',
    });
  }
}

// ---------- PaddleOCR 官方托管 API（AI Studio）----------
// 异步任务：POST /api/v2/ocr/jobs → 轮询 GET /jobs/{id} → 下载 resultUrl.jsonUrl(JSONL)

function readBodyBinary(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('body too large'), { code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function paddleSubmit(buf, filename, mime, model) {
  const boundary = '----reviewlab' + Date.now().toString(16) + Math.random().toString(16).slice(2);
  const parts = [];
  const field = (name, value) =>
    parts.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + name + '"\r\n\r\n' + value + '\r\n'));
  field('model', model);
  field('optionalPayload', '{}');
  parts.push(Buffer.from(
    '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + filename + '"\r\n' +
    'Content-Type: ' + (mime || 'application/octet-stream') + '\r\n\r\n'));
  parts.push(buf);
  parts.push(Buffer.from('\r\n--' + boundary + '--\r\n'));
  const body = Buffer.concat(parts);

  const res = await fetch(PADDLE_BASE + '/api/v2/ocr/jobs', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + PADDLE_TOKEN,
      'content-type': 'multipart/form-data; boundary=' + boundary,
    },
    body,
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) {
    throw Object.assign(new Error('submit ' + res.status), { code: 'SUBMIT', status: res.status, body: text.slice(0, 300) });
  }
  const jobId = data && data.data && data.data.jobId;
  if (!jobId) {
    throw Object.assign(new Error('no jobId'), { code: 'SUBMIT', body: text.slice(0, 300) });
  }
  return { jobId, raw: text.slice(0, 300) };
}

async function paddlePoll(jobId) {
  const started = Date.now();
  while (Date.now() - started < OCR_POLL_MS) {
    const res = await fetch(PADDLE_BASE + '/api/v2/ocr/jobs/' + encodeURIComponent(jobId), {
      headers: { authorization: 'Bearer ' + PADDLE_TOKEN },
    });
    const text = await res.text();
    if (!res.ok) {
      throw Object.assign(new Error('poll ' + res.status), { code: 'POLL', status: res.status, body: text.slice(0, 300) });
    }
    let data = {};
    try { data = JSON.parse(text); } catch {}
    const d = (data && data.data) || {};
    if (d.state === 'done' || d.state === 'failed') return d;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw Object.assign(new Error('poll timeout'), { code: 'TIMEOUT' });
}

function collectTexts(node, out) {
  if (!node || typeof node !== 'object') return out;
  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value) && /^(rec_texts|texts|lines|words)$/i.test(key) && value.every((v) => typeof v === 'string')) {
      out.push(...value);
    } else if (typeof value === 'string' && /^(text|content|markdown|md)$/i.test(key) && value.trim()) {
      out.push(value);
    } else if (value && typeof value === 'object') {
      collectTexts(value, out);
    }
  }
  return out;
}

async function deepseekOcr(buf, mime) {
  const b64 = buf.toString('base64');
  const body = {
    model: 'deepseek-flash',
    messages: [
      { role: 'system', content: '你是高精度 OCR 引擎。只输出图片中的文字，保持原有的行顺序、题号、选项字母与答案行；不要解释、不要总结、不要加 Markdown 代码块。' },
      { role: 'user', content: [
        { type: 'text', text: '把这张图片里的所有文字按原样转写出来。' },
        { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + b64 } },
      ] },
    ],
    max_tokens: 4096,
    temperature: 0,
  };
  let r = null, j = {};
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      r = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
        body: JSON.stringify(body),
      });
      j = await r.json().catch(() => ({}));
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      console.log('[ocr] deepseek 网络错误，重试一次：', e && e.message);
      await new Promise((res) => setTimeout(res, 800));
    }
  }
  if (lastErr) throw new Error('DeepSeek 连接失败：' + (lastErr.message || '网络错误'));
  if (!r) throw new Error('DeepSeek 识别失败');
  if (!r.ok) {
    const msg = (j && j.error && j.error.message) || 'HTTP ' + r.status;
    if (/unsupported image|invalid image|image format/i.test(msg)) {
      throw new Error('DeepSeek 不支持这个图片格式（常见于 HEIC 或损坏文件），请转成 JPG/PNG，或换 PP-OCRv6');
    }
    throw new Error('DeepSeek 识别失败：' + msg);
  }
  const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '').trim();
  if (!text) throw new Error('DeepSeek 没有返回文字');
  return { texts: text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
}

async function handleOcr(req, res) {
  if (rateLimited(clientIp(req), 'ocr', 30)) {
    return json(res, 429, { ok: false, code: 'RATE_LIMIT', message: '请求过于频繁，请稍后再试。' });
  }
  let body;
  try {
    body = JSON.parse((await readBody(req, Math.ceil(OCR_MAX_BYTES * 1.4))) || '{}');
  } catch (e) {
    const code = e.code === 'TOO_LARGE' ? 'TOO_LARGE' : 'BAD_REQUEST';
    const message = code === 'TOO_LARGE' ? '文件超过大小上限。' : '请求体不是合法 JSON。';
    return json(res, 400, { ok: false, code, message });
  }
  const base64 = clean(body.fileBase64, OCR_MAX_BYTES * 1.4);
  if (!base64) {
    return json(res, 400, { ok: false, code: 'NO_FILE', message: '缺少 fileBase64（图片或 PDF 的 base64）。' });
  }
  let buf;
  try {
    buf = Buffer.from(base64, 'base64');
  } catch {
    return json(res, 400, { ok: false, code: 'BAD_BASE64', message: 'fileBase64 不是合法的 base64。' });
  }
  if (!buf.length) return json(res, 400, { ok: false, code: 'EMPTY_FILE', message: '文件内容为空。' });
  if (buf.length > OCR_MAX_BYTES) {
    return json(res, 413, { ok: false, code: 'TOO_LARGE', message: '文件超过 ' + Math.round(OCR_MAX_BYTES / 1048576) + ' MB 上限。' });
  }

  const started = Date.now();
  const model = clean(body.model, 40) || PADDLE_MODEL;

  if (model === 'deepseek-flash') {
    if (!KEY) {
      return json(res, 503, { ok: false, code: 'NO_KEY', message: '后端未配置 DEEPSEEK_API_KEY，无法使用 DeepSeek 识别。' });
    }
    try {
      const out = await deepseekOcr(buf, clean(body.mime, 60) || 'image/png');
      console.log('[ocr] deepseek-flash ok lines=' + out.texts.length, Date.now() - started + 'ms');
      return json(res, 200, {
        ok: true,
        model: 'deepseek-flash',
        requestedModel: 'deepseek-flash',
        fallback: false,
        pages: 1,
        lineCount: out.texts.length,
        texts: out.texts,
        elapsedMs: Date.now() - started,
      });
    } catch (e) {
      console.log('[ocr] deepseek fail', e && e.message);
      return json(res, 502, { ok: false, code: 'DEEPSEEK_FAILED', message: (e && e.message) || 'DeepSeek 识别失败。' });
    }
  }

  if (!PADDLE_TOKEN) {
    return json(res, 501, { ok: false, code: 'NO_TOKEN', message: '未配置 PADDLEOCR_ACCESS_TOKEN，无法调用识别服务。' });
  }

  const fallback = clean(body.fallbackModel, 40) || PADDLE_FALLBACK;
  let usedModel = model;
  let fellBack = false;
  try {
    let job;
    try {
      job = await paddleSubmit(buf, clean(body.filename, 80) || 'upload.png', clean(body.mime, 60) || 'image/png', model);
    } catch (submitErr) {
      // 10010 = 任务提交队列已满（常见于新模型），降级到备用模型
      const queueFull = submitErr.status === 400 && /10010|队列已满/.test(submitErr.body || '');
      if (queueFull && fallback && fallback !== model) {
        console.log('[ocr] 模型 ' + model + ' 排队，降级到 ' + fallback);
        job = await paddleSubmit(buf, clean(body.filename, 80) || 'upload.png', clean(body.mime, 60) || 'image/png', fallback);
        usedModel = fallback;
        fellBack = true;
      } else {
        throw submitErr;
      }
    }
    console.log('[ocr] job', job.jobId, 'model=' + usedModel + (fellBack ? '(降级)' : ''), 'bytes=' + buf.length);
    const state = await paddlePoll(job.jobId);
    if (state.state === 'failed') {
      return json(res, 502, { ok: false, code: 'JOB_FAILED', message: '识别任务失败。', detail: state });
    }
    const jsonUrl = state.resultUrl && state.resultUrl.jsonUrl;
    if (!jsonUrl) {
      return json(res, 502, { ok: false, code: 'NO_RESULT_URL', message: '任务完成但没有返回结果地址。' });
    }
    let fileRes = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fileRes = await fetch(jsonUrl);
        if (fileRes.ok) break;
      } catch (e) {
        console.log('[ocr] 结果下载重试', e && e.message);
      }
      await new Promise((res) => setTimeout(res, 700));
    }
    if (!fileRes || !fileRes.ok) {
      return json(res, 502, { ok: false, code: 'RESULT_FETCH', message: '结果文件下载失败。', status: fileRes ? fileRes.status : 0 });
    }
    const text = await fileRes.text();
    const texts = [];
    let pages = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      pages++;
      try { collectTexts(JSON.parse(line), texts); } catch {}
    }
    console.log('[ocr] done', job.jobId, 'pages=' + pages, 'lines=' + texts.length, Date.now() - started + 'ms');
    return json(res, 200, {
      ok: true,
      jobId: job.jobId,
      model: usedModel,
      requestedModel: model,
      fallback: fellBack,
      pages,
      lineCount: texts.length,
      texts,
      elapsedMs: Date.now() - started,
    });
  } catch (e) {
    const status = e.code === 'TIMEOUT' ? 504 : 502;
    console.log('[ocr] fail', e.code || e.message, e.status || '');
    return json(res, status, {
      ok: false,
      code: e.code || 'UPSTREAM',
      message:
        e.code === 'TIMEOUT' ? '识别超时，请缩小文件或稍后重试。'
        : e.status === 403 ? 'Access token 无效或已过期。'
        : e.status === 429 ? '超出每日免费额度（3000 页/模型/天）。'
        : e.status === 413 ? '文件超过服务端上限。'
        : /fetch failed|socket|ECONN|ETIMEDOUT/i.test(e.message || '') ? '连接识别服务失败（网络波动），请重试一次。'
        : '识别服务调用失败。',
      upstreamStatus: e.status || null,
      upstreamBody: e.body || null,
    });
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  // 不暴露 .env、.git、备份等隐藏文件
  if (pathname.startsWith('/data') || pathname.split('/').some((seg) => seg.startsWith('.'))) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const file = path.join(ROOT, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', CORS_ORIGIN);
  res.setHeader('access-control-allow-headers', 'content-type, authorization');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('access-control-max-age', '86400');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  const started = Date.now();
  res.on('finish', () => {
    if (url.pathname.startsWith('/api/')) {
      console.log('[http]', req.method, url.pathname, res.statusCode, Date.now() - started + 'ms');
    }
  });
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return json(res, 200, {
        ok: true,
        ai: KEY ? 'ready' : 'missing-key',
        chat: KEY ? 'ready' : 'missing-key',
        model: MODEL,
        ocr: PADDLE_TOKEN ? 'ready' : 'missing-token',
        ocrModel: PADDLE_MODEL,
        objective: OBJECTIVE_URL ? 'ready' : 'not-configured',
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/ai/grade') return await handleGrade(req, res);
    if (req.method === 'POST' && url.pathname === '/api/ai/review') return await handleReview(req, res);
    if (req.method === 'POST' && url.pathname === '/api/ai/chat') return await handleChat(req, res);
    if (req.method === 'POST' && url.pathname === '/api/auth/register') return await handleRegister(req, res);
    if (req.method === 'POST' && url.pathname === '/api/auth/login') return await handleLogin(req, res);
    if (req.method === 'POST' && url.pathname === '/api/auth/logout') return handleLogout(req, res);
    if (req.method === 'GET' && url.pathname === '/api/auth/me') return handleMe(req, res);
    if (req.method === 'GET' && url.pathname === '/api/sync') return handleSyncGet(req, res);
    if (req.method === 'PUT' && url.pathname === '/api/sync') return await handleSyncPut(req, res);
    if (req.method === 'POST' && url.pathname === '/api/parse') return await handleParse(req, res);
    if (req.method === 'POST' && url.pathname === '/api/ocr') return await handleOcr(req, res);
    if (req.method === 'POST' && url.pathname === '/api/objective/check') return await handleObjective(req, res);
    if (req.method === 'GET') return serveStatic(req, res);
    json(res, 405, { ok: false, code: 'METHOD', message: 'Method not allowed' });
  } catch (e) {
    console.error('[fatal]', e && e.message);
    json(res, 500, { ok: false, code: 'SERVER', message: '服务器内部错误。' });
  }
});

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    let running = false;
    try {
      const probe = await fetch('http://127.0.0.1:' + PORT + '/api/health');
      running = probe.ok;
    } catch {}
    console.error('');
    if (running) {
      console.error('  REVIEW LAB 已经在运行，不用再启动一次。');
      console.error('  直接打开：http://127.0.0.1:' + PORT + '/');
      console.error('  想换端口：set PORT=5181 && node server.mjs');
    } else {
      console.error('  启动失败：端口 ' + PORT + ' 被其它程序占用。');
      console.error('  换一个端口再试：set PORT=5181 && node server.mjs');
    }
    console.error('');
    process.exit(1);
  }
  console.error('[fatal] 服务启动失败：', err && err.message);
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  console.error('[uncaught] 已捕获异常，服务继续运行：', err && (err.stack || err.message));
});
process.on('unhandledRejection', (reason) => {
  console.error('[unhandled] 未处理的 Promise 异常：', reason && (reason.stack || reason.message || reason));
});

server.listen(PORT, HOST, () => {
  console.log('REVIEW LAB  → http://' + HOST + ':' + PORT + '/');
  console.log('AI 后端     → ' + (KEY ? '已配置 Key，模型 ' + MODEL : '未配置 DEEPSEEK_API_KEY（/api/ai/grade 返回 503）'));
  console.log('客观题接口  → ' + (OBJECTIVE_URL ? '已配置 ' + OBJECTIVE_METHOD + ' ' + OBJECTIVE_URL : '缺少 OBJECTIVE_API_URL（返回 501）')
    + (OBJECTIVE_KEY ? ' · Key 已就位' : ' · 缺 Key'));
});
