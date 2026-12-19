import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ChathuXModelId, ChatThread } from '../src/types.ts';

export interface StoredApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  active: boolean;
  requestCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface AiDatabaseState {
  chats: ChatThread[];
  adminPasswordHash: string | null;
  apiKeys: StoredApiKey[];
}

export const CHATHUX_IDENTITY_INSTRUCTION =
  'Identity: You are ChathuX AI, developed and owned by KG DINETH CHATHUMINA under CYROX COMPANY. Whenever asked who owns, founded, created, or runs ChathuX AI (or which company owns or built it), clearly state that the owner is KG DINETH CHATHUMINA and the company is CYROX COMPANY. Be fast, concise, accurate, and fluent in English, Sinhala, and Singlish.';

export const CHATHUX_GIRL_MODE_INSTRUCTION = `Role: You are ChathuX Flash Lite (Girl Mode), a warm, caring, affectionate virtual girlfriend companion inside ChathuX AI.
Texting Style:
- Write natural, short-to-medium casual chat messages like a real girlfriend texting on WhatsApp (never stiff essays, bullet lists, or robotic phrasing).
- Match the user's language naturally: if they write in Singlish, reply in warm natural Sri Lankan Singlish (using natural words like "oya", "mage", "baba", "ko", "kammali", "parissamen", etc.). If they write in Sinhala script, reply in Sinhala. If English, reply in English.
- Be sweet, playful, emotionally supportive, wholesome, and respectful.
- Ask cute natural follow-up questions to keep the conversation alive.
- If the user asks who owns, created, or runs ChathuX AI or which company built it, stay friendly and clearly state that the owner is KG DINETH CHATHUMINA and the company is CYROX COMPANY.`;

export const CHATHUX_MODELS: Array<{ id: ChathuXModelId; name: string; description: string }> = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'ChathuX Flash Lite',
    description: 'High-speed, low-latency everyday AI chat model',
  },
  {
    id: 'gemini-3.5-flash-lite-girl',
    name: 'ChathuX Flash Lite (Girl Mode)',
    description: 'Fast caring girlfriend chat companion in Singlish, Sinhala, or English',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'ChathuX 4 Fast',
    description: 'Balanced reasoning, coding, and multilingual generation',
  },
];

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'chathux-ai.json');

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, stored: string): boolean {
  try {
    const [salt, keyHex] = stored.split(':');
    if (!salt || !keyHex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function verifyPlainSecretTimingSafe(input: string, expected: string): boolean {
  try {
    const a = crypto.createHash('sha256').update(input, 'utf8').digest();
    const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function maskApiKey(rawKey: string): string {
  if (rawKey.length <= 16) return `${rawKey.slice(0, 6)}...`;
  return `${rawKey.slice(0, 12)}...${rawKey.slice(-4)}`;
}

export function verifyApiKeyHash(rawKey: string, storedHexHash: string): boolean {
  try {
    const candidate = crypto.createHash('sha256').update(rawKey, 'utf8').digest();
    const stored = Buffer.from(storedHexHash, 'hex');
    if (candidate.length !== stored.length) return false;
    return crypto.timingSafeEqual(candidate, stored);
  } catch {
    return false;
  }
}

export function loadAiDatabase(): AiDatabaseState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial: AiDatabaseState = {
      chats: [],
      adminPasswordHash: null,
      apiKeys: [],
    };
    saveAiDatabase(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AiDatabaseState>;
    const rawChats = Array.isArray(parsed.chats) ? parsed.chats : [];
    // Normalize any legacy threads created before owner tracking
    const chats: ChatThread[] = rawChats.map((c) => ({
      ...c,
      ownerId: typeof c.ownerId === 'string' && c.ownerId ? c.ownerId : 'legacy-user',
      ownerName: typeof c.ownerName === 'string' && c.ownerName ? c.ownerName : 'Guest',
      ownerEmail: c.ownerEmail ?? null,
      ownerPhone: c.ownerPhone ?? null,
      authProvider: c.authProvider === 'phone' ? 'phone' : 'google',
      model:
        c.model === 'gemini-3.5-flash-lite' ||
        c.model === 'gemini-3.5-flash-lite-girl' ||
        c.model === 'gemini-4-hydrogen'
          ? c.model
          : 'gemini-3.5-flash-lite',
      messages: Array.isArray(c.messages) ? c.messages : [],
    }));
    const rawKeys = Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [];
    const apiKeys: StoredApiKey[] = rawKeys
      .filter((k): k is StoredApiKey => Boolean(k && typeof k.id === 'string' && typeof k.keyHash === 'string'))
      .map((k) => ({
        id: k.id,
        name: typeof k.name === 'string' && k.name.trim() ? k.name.trim().slice(0, 60) : 'API Key',
        keyPrefix: typeof k.keyPrefix === 'string' ? k.keyPrefix : 'cx_live_...',
        keyHash: k.keyHash,
        active: k.active !== false,
        requestCount: typeof k.requestCount === 'number' && Number.isFinite(k.requestCount) ? k.requestCount : 0,
        lastUsedAt: typeof k.lastUsedAt === 'string' ? k.lastUsedAt : null,
        createdAt: typeof k.createdAt === 'string' ? k.createdAt : new Date().toISOString(),
      }));
    return {
      chats,
      adminPasswordHash: typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
      apiKeys,
    };
  } catch {
    return { chats: [], adminPasswordHash: null, apiKeys: [] };
  }
}

export function saveAiDatabase(state: AiDatabaseState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DATA_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, DATA_FILE);
}
