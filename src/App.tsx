import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { adminApi, aiApi, getAdminChatToken, setAdminChatToken } from './api.ts';
import { AdminPanel } from './components/AdminPanel.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { auth } from './firebase.ts';
import { syncChatMetaToFirestore, syncUserProfileToFirestore } from './firestoreSync.ts';
import type { ChatThread } from './types.ts';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [adminFreeSession, setAdminFreeSession] = useState(false);
  const [view, setView] = useState<'chat' | 'admin'>('chat');

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [loadingChats, setLoadingChats] = useState(false);

  const hasChatAccess = Boolean(user || adminFreeSession);
  const activeSessionKey = user?.uid ?? (adminFreeSession ? 'admin-owner' : null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (fbUser) {
        syncUserProfileToFirestore(fbUser).catch(() => {});
      } else if (!getAdminChatToken()) {
        setChats([]);
        setActiveChatId(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !activeSessionKey) return;
    let active = true;
    setLoadingChats(true);
    aiApi
      .listChats()
      .then(async (res) => {
        if (!active) return;
        if (res.chats.length === 0) {
          const created = await aiApi.createChat();
          if (!active) return;
          setChats([created.chat]);
          setActiveChatId(created.chat.id);
          if (user) syncChatMetaToFirestore(user.uid, created.chat).catch(() => {});
        } else {
          setChats(res.chats);
          setActiveChatId(res.chats[0].id);
        }
      })
      .catch(() => {
        if (!active) return;
        if (!user && adminFreeSession) {
          setAdminChatToken(null);
          setAdminFreeSession(false);
        }
      })
      .finally(() => {
        if (active) setLoadingChats(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, activeSessionKey, user, adminFreeSession]);

  const handleOpenFreeSite = (token: string) => {
    setAdminChatToken(token);
    setAdminFreeSession(true);
    setView('chat');
  };

  const handleSignOut = async () => {
    const adminTok = getAdminChatToken();
    if (adminTok) {
      await adminApi.logout(adminTok).catch(() => {});
      setAdminChatToken(null);
    }
    setAdminFreeSession(false);
    if (user) {
      await signOut(auth);
    }
    setChats([]);
    setActiveChatId(null);
    setView('chat');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-400 flex items-center justify-center text-sm">
        Loading ChathuX AI...
      </div>
    );
  }

  // Allow direct access to Admin Access password screen even before user login
  if (!hasChatAccess && view === 'admin') {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
        <header className="h-16 border-b border-slate-800 px-6 lg:px-8 flex items-center justify-between gap-8 bg-[#0D131F] shrink-0">
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display">
            ChathuX AI
          </span>
          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('chat')}
              className="py-1 text-slate-400 border-b-2 border-transparent hover:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setView('admin')}
              className="py-1 text-white border-b-2 border-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin Access
            </button>
          </nav>
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setView('chat')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Back to Sign In
            </button>
          </div>
        </header>
        <AdminPanel
          onBackToChat={() => setView('chat')}
          onOpenFreeSite={handleOpenFreeSite}
        />
      </div>
    );
  }

  if (!hasChatAccess) {
    return <AuthGate onOpenAdmin={() => setView('admin')} />;
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="h-16 border-b border-slate-800 px-6 lg:px-8 flex items-center justify-between gap-8 bg-[#0D131F] shrink-0">
        <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display">
          ChathuX AI
        </span>

        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setView('chat')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              view === 'chat'
                ? 'text-white border-blue-500'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            AI Chat
          </button>
          <button
            type="button"
            onClick={() => setView('admin')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              view === 'admin'
                ? 'text-white border-blue-500'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Admin Access
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-slate-500 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </header>

      {view === 'admin' ? (
        <AdminPanel
          currentUser={user}
          onBackToChat={() => setView('chat')}
          onOpenFreeSite={handleOpenFreeSite}
        />
      ) : loadingChats ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
          Loading ChathuX AI chats...
        </div>
      ) : (
        <ChatWorkspace
          userId={user?.uid ?? 'admin-owner'}
          skipFirestoreSync={!user}
          chats={chats}
          activeChatId={activeChatId}
          onSelectChat={setActiveChatId}
          onChatsChange={setChats}
        />
      )}
    </div>
  );
}
