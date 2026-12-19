import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import type { ChatMessage, ChathuXModelId } from './src/types.ts';
import {
  CHATHUX_GIRL_MODE_INSTRUCTION,
  CHATHUX_IDENTITY_INSTRUCTION,
  CHATHUX_MODELS,
  hashApiKey,
  hashPasswordScrypt,
  loadAiDatabase,
  maskApiKey,
  saveAiDatabase,
  type StoredApiKey,
  verifyApiKeyHash,
  verifyPasswordScrypt,
  verifyPlainSecretTimingSafe,
} from './server/aiStore.ts';

dotenv.config();

const INITIAL_ADMIN_EMAIL = 'cyberchathuwa026@gmail.com';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    return parsed.projectId ?? '';
  } catch {
    return '';
  }
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp = getApps().length
  ? getApp()
  : initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);
const adminAuth = getAuth(adminApp);

interface AuthenticatedUser {
  uid: string;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  phoneNumber: string | null;
  authProvider: 'google' | 'phone';
}

interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
}

// In-memory admin sessions (token -> expiry epoch ms)
const adminSessions = new Map<string, number>();

function createAdminSession(): string {
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, Date.now() + ADMIN_SESSION_TTL_MS);
  return token;
}

function isValidAdminToken(req: Request): boolean {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const token = header.slice(7).trim();
  if (!token) return false;
  const expiry = adminSessions.get(token);
  if (!expiry) return false;
  if (Date.now() > expiry) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isValidAdminToken(req)) {
    res.status(401).json({ error: 'Admin access required. Sign in with your admin password.' });
    return;
  }
  next();
}

const ADMIN_CHAT_UID = 'admin-owner';
const API_KEY_WINDOW_MS = 60_000;
const API_KEY_MAX_PER_WINDOW = 60;
const apiKeyRateMap = new Map<string, { count: number; resetAt: number }>();

function checkApiKeyRateLimit(keyId: string): boolean {
  const now = Date.now();
  const entry = apiKeyRateMap.get(keyId);
  if (!entry || now > entry.resetAt) {
    apiKeyRateMap.set(keyId, { count: 1, resetAt: now + API_KEY_WINDOW_MS });
    return true;
  }
  if (entry.count >= API_KEY_MAX_PER_WINDOW) return false;
  entry.count += 1;
  return true;
}

function toPublicApiKey(k: StoredApiKey) {
  return {
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    active: k.active,
    requestCount: k.requestCount,
    lastUsedAt: k.lastUsedAt,
    createdAt: k.createdAt,
  };
}

async function requireFirebaseUser(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in with Google, Phone OTP, or Admin Account to continue.' });
    return;
  }
  const bearerToken = header.slice(7).trim();
  if (!bearerToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  // Allow verified Admin Account Free Site session token
  if (isValidAdminToken(req)) {
    req.authUser = {
      uid: ADMIN_CHAT_UID,
      displayName: 'ChathuX Admin',
      email: INITIAL_ADMIN_EMAIL,
      emailVerified: true,
      phoneNumber: null,
      authProvider: 'google',
    };
    next();
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(bearerToken);
    const hasVerifiedEmail = decoded.email_verified === true && typeof decoded.email === 'string';
    const hasPhone = typeof decoded.phone_number === 'string' && decoded.phone_number.length >= 6;
    if (!hasVerifiedEmail && !hasPhone) {
      res.status(403).json({ error: 'Sign in with a verified Google account or Phone OTP.' });
      return;
    }
    const authProvider: 'google' | 'phone' = hasPhone && !hasVerifiedEmail ? 'phone' : 'google';
    const displayName =
      typeof decoded.name === 'string' && decoded.name.trim()
        ? decoded.name.trim().slice(0, 100)
        : hasPhone
          ? decoded.phone_number!
          : decoded.email ?? 'ChathuX User';

    req.authUser = {
      uid: decoded.uid,
      displayName,
      email: hasVerifiedEmail ? decoded.email ?? null : null,
      emailVerified: hasVerifiedEmail,
      phoneNumber: hasPhone ? decoded.phone_number ?? null : null,
      authProvider,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Your session expired. Please sign in again.' });
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isValidModel(model: unknown): model is ChathuXModelId {
  return (
    model === 'gemini-3.5-flash-lite' ||
    model === 'gemini-3.5-flash-lite-girl' ||
    model === 'gemini-4-hydrogen'
  );
}

function resolveUpstreamModel(model: ChathuXModelId): 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen' {
  return model === 'gemini-3.5-flash-lite-girl' ? 'gemini-3.5-flash-lite' : model;
}

function getSpeedGenerationConfig(model: ChathuXModelId): { thinking_level: 'minimal' | 'low' } {
  const upstream = resolveUpstreamModel(model);
  return {
    thinking_level: upstream === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
  };
}

function buildSystemInstruction(model: ChathuXModelId, customPrompt?: string): string {
  const cleaned = typeof customPrompt === 'string' ? customPrompt.trim().slice(0, 2000) : '';
  const hasCustom = cleaned && cleaned !== CHATHUX_IDENTITY_INSTRUCTION;
  if (model === 'gemini-3.5-flash-lite-girl') {
    return hasCustom
      ? `${CHATHUX_IDENTITY_INSTRUCTION}\n\n${CHATHUX_GIRL_MODE_INSTRUCTION}\n\nAdditional user note: ${cleaned}`
      : `${CHATHUX_IDENTITY_INSTRUCTION}\n\n${CHATHUX_GIRL_MODE_INSTRUCTION}`;
  }
  return hasCustom
    ? `${CHATHUX_IDENTITY_INSTRUCTION}\n\nAdditional instructions: ${cleaned}`
    : CHATHUX_IDENTITY_INSTRUCTION;
}

function buildConversationInput(messages: ChatMessage[], latestPrompt: string): string {
  const recent = messages.slice(-6);
  if (recent.length === 0) return latestPrompt;
  const transcript = recent
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
    .join('\n\n');
  return `Conversation history:\n${transcript}\n\nUser: ${latestPrompt}`;
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'AI generation failed';
  if (msg.includes('GEMINI_API_KEY') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return { status: 400, message: msg };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: msg };
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
    return { status: 503, message: msg };
  }
  return { status: 500, message: msg };
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_ACCESS_KEY ?? '').trim();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'chathux-ai', models: CHATHUX_MODELS });
  });

  app.get('/api/models', (_req, res) => {
    res.json({ models: CHATHUX_MODELS });
  });

  // ==========================================
  // AUTHENTICATED USER CHAT ROUTES
  // ==========================================

  app.get('/api/chats', requireFirebaseUser, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const db = loadAiDatabase();
    const userChats = db.chats.filter((c) => c.ownerId === uid);
    res.json({ chats: userChats });
  });

  app.post('/api/chats', requireFirebaseUser, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const db = loadAiDatabase();
    const now = new Date().toISOString();
    const model: ChathuXModelId = isValidModel(req.body?.model) ? req.body.model : 'gemini-3.5-flash-lite';
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 80)
        : model === 'gemini-3.5-flash-lite-girl'
          ? 'Girl Mode Chat'
          : 'New Chat';
    const systemPrompt =
      typeof req.body?.systemPrompt === 'string' && req.body.systemPrompt.trim()
        ? req.body.systemPrompt.trim().slice(0, 2000)
        : CHATHUX_IDENTITY_INSTRUCTION;

    const chat = {
      id: `chat-${crypto.randomBytes(5).toString('hex')}`,
      ownerId: user.uid,
      ownerName: user.displayName,
      ownerEmail: user.email,
      ownerPhone: user.phoneNumber,
      authProvider: user.authProvider,
      title,
      model,
      systemPrompt,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    db.chats.unshift(chat);
    saveAiDatabase(db);
    res.status(201).json({ chat });
  });

  app.patch('/api/chats/:id', requireFirebaseUser, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const db = loadAiDatabase();
    const chat = db.chats.find((c) => c.id === req.params.id && c.ownerId === uid);
    if (!chat) {
      res.status(404).json({ error: 'Chat not found' });
      return;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      chat.title = req.body.title.trim().slice(0, 80);
    }
    if (isValidModel(req.body?.model)) {
      chat.model = req.body.model;
    }
    if (typeof req.body?.systemPrompt === 'string') {
      chat.systemPrompt = req.body.systemPrompt.trim().slice(0, 2000);
    }
    chat.updatedAt = new Date().toISOString();
    saveAiDatabase(db);
    res.json({ chat });
  });

  app.delete('/api/chats/:id', requireFirebaseUser, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const db = loadAiDatabase();
    const idx = db.chats.findIndex((c) => c.id === req.params.id && c.ownerId === uid);
    if (idx === -1) {
      res.status(404).json({ error: 'Chat not found' });
      return;
    }
    db.chats.splice(idx, 1);
    saveAiDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/chats/:id/stream', requireFirebaseUser, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 16000) {
      res.status(400).json({ error: 'Message must be between 1 and 16000 characters' });
      return;
    }

    const db = loadAiDatabase();
    const chat = db.chats.find((c) => c.id === req.params.id && c.ownerId === user.uid);
    if (!chat) {
      res.status(404).json({ error: 'Chat not found' });
      return;
    }

    const model: ChathuXModelId = isValidModel(req.body?.model) ? req.body.model : chat.model;
    const upstreamModel = resolveUpstreamModel(model);
    chat.model = model;
    chat.ownerName = user.displayName;
    chat.ownerEmail = user.email;
    chat.ownerPhone = user.phoneNumber;
    chat.authProvider = user.authProvider;

    const rawSystemPrompt =
      typeof req.body?.systemPrompt === 'string' && req.body.systemPrompt.trim()
        ? req.body.systemPrompt.trim().slice(0, 2000)
        : chat.systemPrompt;
    const systemInstruction = buildSystemInstruction(model, rawSystemPrompt);

    const userMsg: ChatMessage = {
      id: `msg-${crypto.randomBytes(4).toString('hex')}`,
      role: 'user',
      text: prompt,
      createdAt: new Date().toISOString(),
    };

    const promptInput = buildConversationInput(chat.messages, prompt);

    if (chat.messages.length === 0 && (chat.title === 'New Chat' || chat.title === 'Girl Mode Chat')) {
      chat.title = prompt.slice(0, 44) + (prompt.length > 44 ? '...' : '');
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const startedAt = Date.now();
    let fullText = '';

    try {
      const ai = getGeminiClient();
      const stream = await ai.interactions.create({
        model: upstreamModel,
        input: promptInput,
        system_instruction: systemInstruction,
        generation_config: getSpeedGenerationConfig(model),
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          fullText += event.delta.text;
          res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
        }
      }

      const latencyMs = Date.now() - startedAt;
      const assistantMsg: ChatMessage = {
        id: `msg-${crypto.randomBytes(4).toString('hex')}`,
        role: 'assistant',
        text: fullText || 'No response generated.',
        model,
        latencyMs,
        createdAt: new Date().toISOString(),
      };

      chat.messages.push(userMsg, assistantMsg);
      chat.updatedAt = new Date().toISOString();
      saveAiDatabase(db);

      res.write(`data: ${JSON.stringify({ type: 'done', chat, userMsg, assistantMsg, latencyMs })}\n\n`);
      res.end();
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.write(`data: ${JSON.stringify({ type: 'error', error: mapped.message, status: mapped.status })}\n\n`);
      res.end();
    }
  });

  // ==========================================
  // ADMIN ACCESS ROUTES (All Platform Chats)
  // ==========================================

  app.get('/api/admin/status', (_req, res) => {
    const envPass = getEnvAdminPasscode();
    const db = loadAiDatabase();
    res.json({
      configured: Boolean(envPass || db.adminPasswordHash),
      viaEnv: Boolean(envPass && !db.adminPasswordHash),
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    const envPass = getEnvAdminPasscode();
    const db = loadAiDatabase();
    if (envPass || db.adminPasswordHash) {
      res.status(409).json({ error: 'Admin password is already configured.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Admin password must be between 6 and 128 characters.' });
      return;
    }
    db.adminPasswordHash = hashPasswordScrypt(password);
    saveAiDatabase(db);
    const token = createAdminSession();
    res.status(201).json({ token });
  });

  app.post('/api/admin/password', requireAdmin, (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Admin password must be between 6 and 128 characters.' });
      return;
    }
    const db = loadAiDatabase();
    db.adminPasswordHash = hashPasswordScrypt(password);
    saveAiDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!password) {
      res.status(400).json({ error: 'Admin password is required.' });
      return;
    }
    const db = loadAiDatabase();
    if (db.adminPasswordHash) {
      if (!verifyPasswordScrypt(password, db.adminPasswordHash)) {
        res.status(401).json({ error: 'Incorrect admin password.' });
        return;
      }
      const token = createAdminSession();
      res.json({ token });
      return;
    }

    const envPass = getEnvAdminPasscode();
    if (envPass) {
      if (!verifyPlainSecretTimingSafe(password, envPass)) {
        res.status(401).json({
          error:
            'Incorrect admin password. Enter your current ADMIN_ACCESS_KEY secret, or sign in with the owner Google account to change it inside Admin Access.',
        });
        return;
      }
      const token = createAdminSession();
      res.json({ token });
      return;
    }

    res.status(409).json({ error: 'Admin password is not configured yet. Complete first-run setup.' });
  });

  app.post('/api/admin/login-google', requireFirebaseUser, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.emailVerified || user.email?.toLowerCase() !== INITIAL_ADMIN_EMAIL) {
      res.status(403).json({ error: 'This Google account is not authorized as Admin.' });
      return;
    }
    const token = createAdminSession();
    res.json({ token });
  });

  app.post('/api/admin/logout', (req, res) => {
    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      adminSessions.delete(header.slice(7).trim());
    }
    res.json({ ok: true });
  });

  // ==========================================
  // ADMIN MANAGED WORKING API KEYS
  // ==========================================

  app.get('/api/admin/keys', requireAdmin, (_req, res) => {
    const db = loadAiDatabase();
    res.json({ keys: db.apiKeys.map(toPublicApiKey) });
  });

  app.post('/api/admin/keys', requireAdmin, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'API key label is required.' });
      return;
    }
    const rawKey = `cx_live_${crypto.randomBytes(24).toString('hex')}`;
    const stored: StoredApiKey = {
      id: `key-${crypto.randomBytes(5).toString('hex')}`,
      name,
      keyPrefix: maskApiKey(rawKey),
      keyHash: hashApiKey(rawKey),
      active: true,
      requestCount: 0,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
    };
    const db = loadAiDatabase();
    db.apiKeys.unshift(stored);
    saveAiDatabase(db);
    res.status(201).json({ key: toPublicApiKey(stored), rawKey });
  });

  app.patch('/api/admin/keys/:id', requireAdmin, (req, res) => {
    const db = loadAiDatabase();
    const key = db.apiKeys.find((k) => k.id === req.params.id);
    if (!key) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    if (typeof req.body?.active === 'boolean') {
      key.active = req.body.active;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      key.name = req.body.name.trim().slice(0, 60);
    }
    saveAiDatabase(db);
    res.json({ key: toPublicApiKey(key) });
  });

  app.delete('/api/admin/keys/:id', requireAdmin, (req, res) => {
    const db = loadAiDatabase();
    const idx = db.apiKeys.findIndex((k) => k.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    db.apiKeys.splice(idx, 1);
    saveAiDatabase(db);
    res.json({ ok: true });
  });

  // ==========================================
  // WORKING API KEY CHAT ENDPOINT (/api/v1/chat)
  // ==========================================

  app.post('/api/v1/chat', async (req, res) => {
    const authHeader = req.headers.authorization;
    const xApiKey = req.headers['x-api-key'];
    const rawKey =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : typeof xApiKey === 'string'
          ? xApiKey.trim()
          : '';

    if (!rawKey || !rawKey.startsWith('cx_live_')) {
      res.status(401).json({ error: 'Provide a valid ChathuX API key in Authorization: Bearer <key> or x-api-key.' });
      return;
    }

    const db = loadAiDatabase();
    const matched = db.apiKeys.find((k) => verifyApiKeyHash(rawKey, k.keyHash));
    if (!matched || !matched.active) {
      res.status(401).json({ error: 'Invalid or disabled ChathuX API key.' });
      return;
    }

    if (!checkApiKeyRateLimit(matched.id)) {
      res.status(429).json({ error: 'Rate limit exceeded (60 requests per minute per API key).' });
      return;
    }

    const message =
      typeof req.body?.message === 'string'
        ? req.body.message.trim()
        : typeof req.body?.prompt === 'string'
          ? req.body.prompt.trim()
          : '';
    if (!message || message.length > 16000) {
      res.status(400).json({ error: 'message (or prompt) must be between 1 and 16000 characters.' });
      return;
    }

    const model: ChathuXModelId = isValidModel(req.body?.model) ? req.body.model : 'gemini-3.5-flash-lite';
    const upstreamModel = resolveUpstreamModel(model);
    const customPrompt =
      typeof req.body?.systemPrompt === 'string' ? req.body.systemPrompt.trim().slice(0, 2000) : undefined;
    const systemInstruction = buildSystemInstruction(model, customPrompt);

    const startedAt = Date.now();
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: upstreamModel,
        input: message,
        system_instruction: systemInstruction,
        generation_config: getSpeedGenerationConfig(model),
        store: false,
      });

      const reply = typeof interaction.output_text === 'string' ? interaction.output_text : '';

      const latestDb = loadAiDatabase();
      const targetKey = latestDb.apiKeys.find((k) => k.id === matched.id);
      if (targetKey) {
        targetKey.requestCount += 1;
        targetKey.lastUsedAt = new Date().toISOString();
        saveAiDatabase(latestDb);
      }

      const latencyMs = Date.now() - startedAt;
      res.json({
        ok: true,
        model,
        reply: reply || 'No response generated.',
        latencyMs,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.get('/api/admin/chats', requireAdmin, (req, res) => {
    const db = loadAiDatabase();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const modelFilter = typeof req.query.model === 'string' ? req.query.model.trim() : '';

    const sorted = [...db.chats].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    const uniqueUsers = new Set(sorted.map((c) => c.ownerId));
    const totalMessages = sorted.reduce((acc, c) => acc + c.messages.length, 0);
    const girlModeChats = sorted.filter((c) => c.model === 'gemini-3.5-flash-lite-girl').length;

    const filtered = sorted.filter((c) => {
      if (modelFilter && modelFilter !== 'all' && c.model !== modelFilter) return false;
      if (!q) return true;
      const hay = [
        c.title,
        c.ownerName,
        c.ownerEmail ?? '',
        c.ownerPhone ?? '',
        ...c.messages.map((m) => m.text),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    res.json({
      chats: filtered,
      stats: {
        totalUsers: uniqueUsers.size,
        totalChats: sorted.length,
        totalMessages,
        girlModeChats,
      },
    });
  });

  app.delete('/api/admin/chats/:id', requireAdmin, (req, res) => {
    const db = loadAiDatabase();
    const idx = db.chats.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Chat not found' });
      return;
    }
    db.chats.splice(idx, 1);
    saveAiDatabase(db);
    res.json({ ok: true });
  });

  // Vite dev middleware or static production serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChathuX AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ChathuX AI server:', err);
  process.exit(1);
});
