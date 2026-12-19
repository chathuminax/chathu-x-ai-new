export type ChathuXModelId =
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.5-flash-lite-girl'
  | 'gemini-4-hydrogen';

export interface ChathuXModelInfo {
  id: ChathuXModelId;
  name: string;
  description: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: ChathuXModelId;
  latencyMs?: number;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  authProvider: 'google' | 'phone';
  title: string;
  model: ChathuXModelId;
  systemPrompt: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminStats {
  totalUsers: number;
  totalChats: number;
  totalMessages: number;
  girlModeChats: number;
}

export interface AdminStatusResponse {
  configured: boolean;
  viaEnv: boolean;
}

export interface PublicApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  active: boolean;
  requestCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}

