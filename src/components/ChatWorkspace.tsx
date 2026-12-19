import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  MessageSquare,
  Plus,
  Send,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { aiApi, MODELS } from '../api.ts';
import {
  deleteChatFromFirestore,
  syncChatMetaToFirestore,
  syncMessagePairToFirestore,
} from '../firestoreSync.ts';
import type { ChathuXModelId, ChatThread } from '../types.ts';

interface ChatWorkspaceProps {
  userId: string;
  skipFirestoreSync?: boolean;
  chats: ChatThread[];
  activeChatId: string | null;
  onSelectChat: (id: string) => void;
  onChatsChange: (chats: ChatThread[]) => void;
}

const STARTER_PROMPTS = [
  {
    title: 'Full-Stack Code',
    prompt: 'Write a clean Express + TypeScript REST endpoint with input validation and error handling.',
  },
  {
    title: 'Sinhala & Singlish Help',
    prompt: 'Mata Sinhala saha English dekema lassana business email ekak liyala denna.',
  },
  {
    title: 'SQL & Schema Design',
    prompt: 'Design a normalized PostgreSQL schema for an e-commerce store with orders and inventory.',
  },
  {
    title: 'Debug & Refactor',
    prompt: 'Explain the top 5 ways to eliminate race conditions in React async data fetching.',
  },
];

const GIRL_MODE_STARTERS = [
  {
    title: 'How Was Your Day',
    prompt: 'Hey baba, ada dawasa kohomada? Kuwada?',
  },
  {
    title: 'Bored & Want to Chat',
    prompt: 'Mata ada godak kammali, oya ekka tikak katha karamuda?',
  },
  {
    title: 'Sweet Morning Message',
    prompt: 'Mata lassana good morning message ekak ewannako.',
  },
  {
    title: 'Feeling Down',
    prompt: 'Ada hithata tikak awul wage, mata poddak sanasima katha tikak kiyanna.',
  },
];

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 rounded-lg border border-slate-700/80 bg-[#070A10] overflow-hidden">
      <div className="px-3.5 py-1.5 border-b border-slate-800 flex items-center justify-between bg-[#0D131F]">
        <span className="text-[11px] font-mono text-slate-400">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">{code}</pre>
    </div>
  );
}

function FormattedMessage({ text }: { text: string }) {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {segments.map((seg, idx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner;
          return <CodeBlock key={idx} code={code} lang={lang} />;
        }
        return (
          <div key={idx} className="whitespace-pre-wrap break-words">
            {seg}
          </div>
        );
      })}
    </div>
  );
}

export function ChatWorkspace({
  userId,
  skipFirestoreSync = false,
  chats,
  activeChatId,
  onSelectChat,
  onChatsChange,
}: ChatWorkspaceProps) {
  const activeChat = chats.find((c) => c.id === activeChatId) ?? chats[0] ?? null;
  const activeModel: ChathuXModelId = activeChat?.model ?? 'gemini-3.5-flash-lite';
  const isGirlModel = activeModel === 'gemini-3.5-flash-lite-girl';

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSystemPrompt, setShowSystemPrompt] = useState(false);
  const [systemDraft, setSystemDraft] = useState('');

  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeChat) {
      setSystemDraft(activeChat.systemPrompt);
    }
  }, [activeChat?.id, activeChat?.systemPrompt]);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [activeChat?.messages.length, streamDraft, pendingUserText]);

  const handleCreateChat = async () => {
    setError(null);
    try {
      const res = await aiApi.createChat({ model: activeModel });
      onChatsChange([res.chat, ...chats]);
      onSelectChat(res.chat.id);
      if (!skipFirestoreSync) syncChatMetaToFirestore(userId, res.chat).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create chat');
    }
  };

  const handleDeleteChat = async (id: string) => {
    try {
      await aiApi.deleteChat(id);
      if (!skipFirestoreSync) deleteChatFromFirestore(userId, id).catch(() => {});
      const next = chats.filter((c) => c.id !== id);
      if (next.length === 0) {
        const fresh = await aiApi.createChat();
        onChatsChange([fresh.chat]);
        onSelectChat(fresh.chat.id);
        if (!skipFirestoreSync) syncChatMetaToFirestore(userId, fresh.chat).catch(() => {});
      } else {
        onChatsChange(next);
        if (activeChat?.id === id) {
          onSelectChat(next[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete chat');
    }
  };

  const handleModelChange = async (model: ChathuXModelId) => {
    if (!activeChat) return;
    setError(null);
    try {
      const res = await aiApi.updateChat(activeChat.id, { model });
      onChatsChange(chats.map((c) => (c.id === res.chat.id ? res.chat : c)));
      if (!skipFirestoreSync) syncChatMetaToFirestore(userId, res.chat).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch model');
    }
  };

  const handleSaveSystemPrompt = async () => {
    if (!activeChat) return;
    try {
      const res = await aiApi.updateChat(activeChat.id, { systemPrompt: systemDraft });
      onChatsChange(chats.map((c) => (c.id === res.chat.id ? res.chat : c)));
      if (!skipFirestoreSync) syncChatMetaToFirestore(userId, res.chat).catch(() => {});
      setShowSystemPrompt(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save system instructions');
    }
  };

  const sendMessage = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || streaming || !activeChat) return;

    setError(null);
    setInput('');
    setPendingUserText(prompt);
    setStreamDraft('');
    setStreaming(true);

    let accumulated = '';
    try {
      await aiApi.streamChat(
        activeChat.id,
        {
          prompt,
          model: activeModel,
          systemPrompt: systemDraft || activeChat.systemPrompt,
        },
        {
          onDelta: (chunk) => {
            accumulated += chunk;
            setStreamDraft(accumulated);
          },
          onDone: (updatedChat, userMsg, assistantMsg) => {
            onChatsChange(chats.map((c) => (c.id === updatedChat.id ? updatedChat : c)));
            setPendingUserText(null);
            setStreamDraft('');
            setStreaming(false);
            if (!skipFirestoreSync && userMsg && assistantMsg) {
              syncMessagePairToFirestore(userId, updatedChat, userMsg, assistantMsg).catch(() => {});
            }
          },
          onError: (msg) => {
            setError(msg);
            setPendingUserText(null);
            setStreamDraft('');
            setStreaming(false);
          },
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Streaming failed');
      setPendingUserText(null);
      setStreamDraft('');
      setStreaming(false);
    }
  };

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 h-[calc(100vh-4rem)]">
      {/* Left Conversation List */}
      <aside className="lg:col-span-3 xl:col-span-2 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0D131F] flex flex-col min-h-0">
        <div className="p-3.5 border-b border-slate-800">
          <button
            type="button"
            onClick={handleCreateChat}
            className="w-full inline-flex items-center justify-center gap-2 h-10 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1 flex lg:flex-col overflow-x-auto">
          {chats.map((c) => {
            const isActive = c.id === activeChat?.id;
            const isGirl = c.model === 'gemini-3.5-flash-lite-girl';
            return (
              <div
                key={c.id}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs transition-colors shrink-0 lg:shrink ${
                  isActive
                    ? isGirl
                      ? 'bg-rose-500/15 text-rose-100 border border-rose-500/35'
                      : 'bg-blue-600/15 text-blue-200 border border-blue-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40 border border-transparent'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChat(c.id)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <MessageSquare
                    className={`w-3.5 h-3.5 shrink-0 ${isGirl ? 'text-rose-400' : ''}`}
                  />
                  <span className="truncate">{c.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteChat(c.id)}
                  aria-label="Delete chat"
                  className="opacity-60 group-hover:opacity-100 text-slate-500 hover:text-red-400 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Streaming Chat Area */}
      <section className="lg:col-span-9 xl:col-span-10 flex flex-col min-h-0 bg-[#0B0F17]">
        {/* Chat Sub-Toolbar — Model Selector includes ChathuX Flash Lite (Girl Mode) */}
        <div className="px-6 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#0D131F]/60">
          <div className="flex items-center gap-3">
            <label htmlFor="chat-model" className="text-xs text-slate-400 whitespace-nowrap">
              Model
            </label>
            <select
              id="chat-model"
              value={activeModel}
              onChange={(e) => handleModelChange(e.target.value as ChathuXModelId)}
              className="h-9 px-3 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-xs text-white focus:outline-none focus:border-blue-500"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowSystemPrompt((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-slate-500 text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>System Instructions</span>
          </button>
        </div>

        {showSystemPrompt && (
          <div className="px-6 py-4 border-b border-slate-800 bg-[#111827] space-y-2.5">
            <div className="text-xs font-medium text-slate-300">System Instructions</div>
            <textarea
              rows={2}
              value={systemDraft}
              onChange={(e) => setSystemDraft(e.target.value)}
              className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500 resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSystemPrompt(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSystemPrompt}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                Save Instructions
              </button>
            </div>
          </div>
        )}

        {/* Messages Feed */}
        <div ref={feedRef} className="flex-1 overflow-y-auto px-6 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {activeChat && activeChat.messages.length === 0 && !pendingUserText && (
              <div className="pt-8 space-y-6">
                <div className="space-y-2">
                  <h2 className="text-2xl font-bold text-white font-display">
                    {isGirlModel ? 'ChathuX Flash Lite · Girl Mode' : 'ChathuX AI Chat'}
                  </h2>
                  <p className="text-sm text-slate-400">
                    {isGirlModel
                      ? 'Send a message in English, Sinhala, or Singlish for warm, caring chat replies.'
                      : 'Ask anything in English, Sinhala, or Singlish. Responses stream live from the server.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(isGirlModel ? GIRL_MODE_STARTERS : STARTER_PROMPTS).map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => sendMessage(item.prompt)}
                      className={`text-left p-4 rounded-xl border transition-colors space-y-1 cursor-pointer ${
                        isGirlModel
                          ? 'border-rose-500/25 bg-[#141018] hover:border-rose-400/60'
                          : 'border-slate-800 bg-[#111827] hover:border-blue-500/50'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{item.title}</div>
                      <div className="text-xs text-slate-400 line-clamp-2">{item.prompt}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeChat?.messages.map((m) => {
              const msgIsGirl = m.model === 'gemini-3.5-flash-lite-girl';
              return (
                <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-xl px-4 py-3 ${
                      m.role === 'user'
                        ? isGirlModel
                          ? 'bg-rose-600 text-white text-sm'
                          : 'bg-blue-600 text-white text-sm'
                        : msgIsGirl
                          ? 'bg-[#141018] border border-rose-500/25 text-slate-100 w-full'
                          : 'bg-[#111827] border border-slate-800 text-slate-100 w-full'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <div className="whitespace-pre-wrap">{m.text}</div>
                    ) : (
                      <FormattedMessage text={m.text} />
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {m.role === 'user'
                      ? 'You'
                      : msgIsGirl
                        ? 'ChathuX Flash Lite (Girl Mode)'
                        : 'ChathuX AI'}
                    {m.latencyMs ? ` · ${m.latencyMs}ms` : ''}
                  </div>
                </div>
              );
            })}

            {pendingUserText && (
              <div className="flex flex-col items-end">
                <div
                  className={`max-w-[90%] rounded-xl px-4 py-3 text-white text-sm whitespace-pre-wrap ${
                    isGirlModel ? 'bg-rose-600' : 'bg-blue-600'
                  }`}
                >
                  {pendingUserText}
                </div>
              </div>
            )}

            {streaming && (
              <div className="flex flex-col items-start">
                <div
                  className={`w-full rounded-xl px-4 py-3 border text-slate-100 ${
                    isGirlModel
                      ? 'bg-[#141018] border-rose-500/25'
                      : 'bg-[#111827] border-slate-800'
                  }`}
                >
                  {streamDraft ? (
                    <FormattedMessage text={streamDraft} />
                  ) : (
                    <span className="text-xs text-slate-400">
                      {isGirlModel ? 'Typing...' : 'Generating response...'}
                    </span>
                  )}
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Message Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="px-6 py-4 border-t border-slate-800 bg-[#0D131F]"
        >
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={streaming}
              placeholder={
                isGirlModel
                  ? 'Message ChathuX Flash Lite (Girl Mode)...'
                  : 'Ask ChathuX AI anything...'
              }
              className={`flex-1 h-12 px-4 rounded-xl bg-[#0B0F17] border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                isGirlModel ? 'focus:border-rose-500' : 'focus:border-blue-500'
              }`}
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className={`inline-flex items-center gap-2 h-12 px-5 rounded-xl disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isGirlModel
                  ? 'bg-rose-600 hover:bg-rose-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
