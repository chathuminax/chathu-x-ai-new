import { auth } from './firebase.ts';
import type {
  AdminStats,
  AdminStatusResponse,
  ChatMessage,
  ChathuXModelId,
  ChathuXModelInfo,
  ChatThread,
  PublicApiKey,
} from './types.ts';

export const MODELS: ChathuXModelInfo[] = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'ChathuX Flash Lite',
    description: 'High-speed everyday AI chat model',
  },
  {
    id: 'gemini-3.5-flash-lite-girl',
    name: 'ChathuX Flash Lite (Girl Mode)',
    description: 'Warm, caring girlfriend chat companion',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'ChathuX 4 Fast',
    description: 'Balanced reasoning, coding, and multilingual generation',
  },
];

// Held strictly in JS memory (never written to localStorage/sessionStorage)
let activeAdminChatToken: string | null = null;

export function setAdminChatToken(token: string | null): void {
  activeAdminChatToken = token;
}

export function getAdminChatToken(): string | null {
  return activeAdminChatToken;
}

async function getIdTokenHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  }
  if (activeAdminChatToken) {
    return { Authorization: `Bearer ${activeAdminChatToken}` };
  }
  throw new Error('Please sign in to continue.');
}

async function jsonReq<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const aiApi = {
  async listChats(): Promise<{ chats: ChatThread[] }> {
    const headers = await getIdTokenHeader();
    return jsonReq<{ chats: ChatThread[] }>('/api/chats', { headers });
  },

  async createChat(payload?: {
    title?: string;
    model?: ChathuXModelId;
    systemPrompt?: string;
  }): Promise<{ chat: ChatThread }> {
    const headers = await getIdTokenHeader();
    return jsonReq<{ chat: ChatThread }>('/api/chats', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload ?? {}),
    });
  },

  async updateChat(
    id: string,
    payload: { title?: string; model?: ChathuXModelId; systemPrompt?: string }
  ): Promise<{ chat: ChatThread }> {
    const headers = await getIdTokenHeader();
    return jsonReq<{ chat: ChatThread }>(`/api/chats/${id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
  },

  async deleteChat(id: string): Promise<{ ok: boolean }> {
    const headers = await getIdTokenHeader();
    return jsonReq<{ ok: boolean }>(`/api/chats/${id}`, {
      method: 'DELETE',
      headers,
    });
  },

  async streamChat(
    chatId: string,
    payload: { prompt: string; model: ChathuXModelId; systemPrompt: string },
    callbacks: {
      onDelta: (chunk: string) => void;
      onDone: (
        chat: ChatThread,
        userMsg: ChatMessage,
        assistantMsg: ChatMessage,
        latencyMs: number
      ) => void;
      onError: (message: string) => void;
    }
  ): Promise<void> {
    const authHeaders = await getIdTokenHeader();
    const res = await fetch(`/api/chats/${chatId}/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      callbacks.onError(errData?.error || `Stream failed (${res.status})`);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        const line = part.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        try {
          const parsed = JSON.parse(line.slice(6));
          if (parsed.type === 'delta' && parsed.text) {
            callbacks.onDelta(parsed.text);
          } else if (parsed.type === 'done' && parsed.chat) {
            callbacks.onDone(
              parsed.chat,
              parsed.userMsg,
              parsed.assistantMsg,
              parsed.latencyMs ?? 0
            );
          } else if (parsed.type === 'error') {
            callbacks.onError(parsed.error || 'AI streaming error');
          }
        } catch {
          // Ignore partial SSE chunk
        }
      }
    }
  },
};

export const adminApi = {
  getStatus: () => jsonReq<AdminStatusResponse>('/api/admin/status'),

  setupPassword: (password: string) =>
    jsonReq<{ token: string }>('/api/admin/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  loginPassword: (password: string) =>
    jsonReq<{ token: string }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  async loginWithGoogle(): Promise<{ token: string }> {
    const headers = await getIdTokenHeader();
    return jsonReq<{ token: string }>('/api/admin/login-google', {
      method: 'POST',
      headers,
    });
  },

  updatePassword: (token: string, password: string) =>
    jsonReq<{ ok: boolean }>('/api/admin/password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password }),
    }),

  logout: (token: string) =>
    jsonReq<{ ok: boolean }>('/api/admin/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }),

  listAllChats: (token: string, params?: { q?: string; model?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.model && params.model !== 'all') sp.set('model', params.model);
    const qs = sp.toString();
    return jsonReq<{ chats: ChatThread[]; stats: AdminStats }>(
      `/api/admin/chats${qs ? `?${qs}` : ''}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
  },

  deleteChat: (token: string, id: string) =>
    jsonReq<{ ok: boolean }>(`/api/admin/chats/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }),

  listKeys: (token: string) =>
    jsonReq<{ keys: PublicApiKey[] }>('/api/admin/keys', {
      headers: { Authorization: `Bearer ${token}` },
    }),

  createKey: (token: string, name: string) =>
    jsonReq<{ key: PublicApiKey; rawKey: string }>('/api/admin/keys', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name }),
    }),

  updateKey: (token: string, id: string, payload: { active?: boolean; name?: string }) =>
    jsonReq<{ key: PublicApiKey }>(`/api/admin/keys/${id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }),

  deleteKey: (token: string, id: string) =>
    jsonReq<{ ok: boolean }>(`/api/admin/keys/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }),

  testProxyKey: (rawKey: string, message: string, model: ChathuXModelId = 'gemini-3.5-flash-lite') =>
    jsonReq<{ ok: boolean; model: string; reply: string; latencyMs: number }>('/api/v1/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${rawKey}` },
      body: JSON.stringify({ message, model }),
    }),
};
