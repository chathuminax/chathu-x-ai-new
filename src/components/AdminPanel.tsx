import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { adminApi, MODELS } from '../api.ts';
import type { AdminStats, AdminStatusResponse, ChatThread } from '../types.ts';
import { AdminApiKeysTab } from './AdminApiKeysTab.tsx';

interface AdminPanelProps {
  currentUser?: User | null;
  onBackToChat: () => void;
  onOpenFreeSite: (token: string) => void;
}

const ADMIN_EMAIL = 'cyberchathuwa026@gmail.com';

function modelLabel(id: string): string {
  return MODELS.find((m) => m.id === id)?.name ?? id;
}

export function AdminPanel({
  currentUser = null,
  onBackToChat,
  onOpenFreeSite,
}: AdminPanelProps) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [manuallyLocked, setManuallyLocked] = useState(false);
  const [autoUnlocking, setAutoUnlocking] = useState(false);
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [passwordInput, setPasswordInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [stats, setStats] = useState<AdminStats>({
    totalUsers: 0,
    totalChats: 0,
    totalMessages: 0,
    girlModeChats: 0,
  });
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [modelFilter, setModelFilter] = useState('all');
  const [loadingChats, setLoadingChats] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [showChangePass, setShowChangePass] = useState(false);
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmNewAdminPass, setConfirmNewAdminPass] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [passMessage, setPassMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'chats' | 'keys'>('chats');

  const isOwnerGoogleSignedIn =
    Boolean(currentUser?.emailVerified) &&
    currentUser?.email?.toLowerCase() === ADMIN_EMAIL;

  useEffect(() => {
    let active = true;
    adminApi
      .getStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) setStatus({ configured: true, viaEnv: false });
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Automatically unlock Admin Access for the verified owner Google account
  useEffect(() => {
    if (!isOwnerGoogleSignedIn || adminToken || manuallyLocked) return;
    let active = true;
    setAutoUnlocking(true);
    setAuthError(null);
    adminApi
      .loginWithGoogle()
      .then((res) => {
        if (active) setAdminToken(res.token);
      })
      .catch((err) => {
        if (active) {
          setAuthError(err instanceof Error ? err.message : 'Unable to unlock automatically');
        }
      })
      .finally(() => {
        if (active) setAutoUnlocking(false);
      });
    return () => {
      active = false;
    };
  }, [isOwnerGoogleSignedIn, adminToken, manuallyLocked]);

  const loadAllChats = useCallback(
    async (token: string, q?: string, model?: string) => {
      setLoadingChats(true);
      setDataError(null);
      try {
        const res = await adminApi.listAllChats(token, { q, model });
        setChats(res.chats);
        setStats(res.stats);
        setSelectedChatId((prev) =>
          prev && res.chats.some((c) => c.id === prev) ? prev : (res.chats[0]?.id ?? null)
        );
      } catch (err) {
        setDataError(err instanceof Error ? err.message : 'Failed to load chats');
        if (err instanceof Error && err.message.toLowerCase().includes('admin access required')) {
          setAdminToken(null);
        }
      } finally {
        setLoadingChats(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!adminToken) return;
    const timer = setTimeout(() => {
      loadAllChats(adminToken, searchQuery, modelFilter);
    }, 180);
    return () => clearTimeout(timer);
  }, [adminToken, searchQuery, modelFilter, loadAllChats]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await adminApi.loginPassword(passwordInput);
      setAdminToken(res.token);
      setPasswordInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid admin password');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passwordInput.trim().length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (passwordInput !== confirmInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await adminApi.setupPassword(passwordInput.trim());
      setStatus({ configured: true, viaEnv: false });
      setAdminToken(res.token);
      setPasswordInput('');
      setConfirmInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to set admin password');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await adminApi.loginWithGoogle();
      setAdminToken(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Not authorized as admin');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogoutAdmin = async () => {
    if (adminToken) {
      await adminApi.logout(adminToken).catch(() => {});
    }
    setManuallyLocked(true);
    setAdminToken(null);
    setChats([]);
    setSelectedChatId(null);
  };

  const handleDeleteChat = async (id: string) => {
    if (!adminToken) return;
    try {
      await adminApi.deleteChat(adminToken, id);
      await loadAllChats(adminToken, searchQuery, modelFilter);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to delete chat');
    }
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setPassMessage(null);
    const trimmed = newAdminPass.trim();
    if (trimmed.length < 6) {
      setPassMessage({ type: 'error', text: 'Password must be at least 6 characters.' });
      return;
    }
    if (trimmed !== confirmNewAdminPass.trim()) {
      setPassMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }
    setSavingPass(true);
    try {
      await adminApi.updatePassword(adminToken, trimmed);
      setStatus({ configured: true, viaEnv: false });
      setNewAdminPass('');
      setConfirmNewAdminPass('');
      setPassMessage({
        type: 'ok',
        text: 'Admin password updated. Use this new password whenever unlocking Admin Access.',
      });
    } catch (err) {
      setPassMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update admin password',
      });
    } finally {
      setSavingPass(false);
    }
  };

  if (autoUnlocking) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0B0F17] text-sm text-slate-300">
        Opening Admin Access...
      </div>
    );
  }

  if (!adminToken) {
    return (
      <div className="flex-1 flex items-center justify-center px-6 py-12 bg-[#0B0F17]">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-2 text-center">
            <div className="mx-auto w-11 h-11 rounded-xl border border-blue-500/30 bg-blue-600/10 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-blue-400" />
            </div>
            <h1 className="text-2xl font-bold text-white font-display">
              {status && !status.configured
                ? 'Set Up Admin Access Password'
                : 'ChathuX AI Admin Access'}
            </h1>
            <p className="text-sm text-slate-400">
              {status && !status.configured
                ? 'Create your admin password once to unlock the all-users chat viewer. You can also set ADMIN_ACCESS_KEY in Settings > Secrets.'
                : 'Enter the admin password to view all user conversations and messages across ChathuX AI.'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
            {loadingStatus ? (
              <div className="py-6 text-center text-xs text-slate-400">Checking admin status...</div>
            ) : status && !status.configured ? (
              <form onSubmit={handleSetup} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="admin-setup-pass" className="block text-xs font-medium text-slate-300">
                    New Admin Password
                  </label>
                  <input
                    id="admin-setup-pass"
                    type="password"
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter admin password"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="admin-setup-confirm" className="block text-xs font-medium text-slate-300">
                    Confirm Admin Password
                  </label>
                  <input
                    id="admin-setup-confirm"
                    type="password"
                    required
                    value={confirmInput}
                    onChange={(e) => setConfirmInput(e.target.value)}
                    placeholder="Re-enter admin password"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-11 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-medium text-white cursor-pointer"
                >
                  {authBusy ? 'Saving...' : 'Save Password & Unlock'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="admin-password" className="block text-xs font-medium text-slate-300">
                    Admin Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-password"
                      type="password"
                      required
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Enter admin password"
                      className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-sm text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full h-11 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-medium text-white cursor-pointer"
                  >
                    {authBusy ? 'Verifying...' : 'Unlock Admin Panel'}
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={async () => {
                      if (!passwordInput.trim()) {
                        setAuthError('Enter your admin password first to open the free chat site.');
                        return;
                      }
                      setAuthError(null);
                      setAuthBusy(true);
                      try {
                        const res = await adminApi.loginPassword(passwordInput);
                        setAdminToken(res.token);
                        setPasswordInput('');
                        onOpenFreeSite(res.token);
                      } catch (err) {
                        setAuthError(err instanceof Error ? err.message : 'Invalid admin password');
                      } finally {
                        setAuthBusy(false);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-lg border border-blue-500/50 bg-blue-600/10 hover:bg-blue-600/20 disabled:opacity-60 text-sm font-medium text-blue-100 cursor-pointer"
                  >
                    <span>Account (Open Free Site)</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            )}

            {isOwnerGoogleSignedIn && (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleAdminLogin}
                className="w-full h-10 rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-blue-500 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Continue as Admin ({currentUser?.email})
              </button>
            )}

            {authError && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={onBackToChat}
              className="w-full text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Back to ChathuX AI
            </button>
          </div>
        </div>
      </div>
    );
  }

  const selectedChat = chats.find((c) => c.id === selectedChatId) ?? null;

  return (
    <div className="flex-1 flex flex-col min-h-0 h-[calc(100vh-4rem)] bg-[#0B0F17]">
      {/* KPI Summary & Filter Bar */}
      <div className="px-6 py-4 border-b border-slate-800 bg-[#0D131F]/60 space-y-4 shrink-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-slate-800 bg-[#111827] rounded-xl px-4 py-3">
            <div className="text-xs text-slate-400">Active Users</div>
            <div className="mt-0.5 text-xl font-bold text-white font-mono tabular-nums">
              {stats.totalUsers}
            </div>
          </div>
          <div className="border border-slate-800 bg-[#111827] rounded-xl px-4 py-3">
            <div className="text-xs text-slate-400">Total Chats</div>
            <div className="mt-0.5 text-xl font-bold text-white font-mono tabular-nums">
              {stats.totalChats}
            </div>
          </div>
          <div className="border border-slate-800 bg-[#111827] rounded-xl px-4 py-3">
            <div className="text-xs text-slate-400">All Messages</div>
            <div className="mt-0.5 text-xl font-bold text-white font-mono tabular-nums">
              {stats.totalMessages}
            </div>
          </div>
          <div className="border border-slate-800 bg-[#111827] rounded-xl px-4 py-3">
            <div className="text-xs text-slate-400">Girl Mode Chats</div>
            <div className="mt-0.5 text-xl font-bold text-rose-300 font-mono tabular-nums">
              {stats.girlModeChats}
            </div>
          </div>
        </div>

        {/* Tabs & Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-6 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('chats')}
              className={`pb-2 -mb-[13px] border-b-2 transition-colors cursor-pointer ${
                activeTab === 'chats'
                  ? 'text-white border-blue-500'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              All Chats
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('keys')}
              className={`pb-2 -mb-[13px] border-b-2 transition-colors cursor-pointer ${
                activeTab === 'keys'
                  ? 'text-white border-blue-500'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              API Keys
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenFreeSite(adminToken)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer"
            >
              <span>Open Free Site</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowChangePass((v) => !v);
                setPassMessage(null);
              }}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs cursor-pointer ${
                showChangePass
                  ? 'border-blue-500 bg-blue-600/15 text-blue-200'
                  : 'border-slate-700 bg-[#0B0F17] hover:bg-slate-800 text-slate-200'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Change Password</span>
            </button>
            {activeTab === 'chats' && (
              <button
                type="button"
                onClick={() => loadAllChats(adminToken, searchQuery, modelFilter)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-700 bg-[#0B0F17] hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingChats ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogoutAdmin}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-red-500/60 text-xs text-slate-200 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock Admin</span>
            </button>
          </div>
        </div>

        {activeTab === 'chats' && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search user, phone, email, or message..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white"
            >
              <option value="all">All Models</option>
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {showChangePass && (
          <form
            onSubmit={handleSaveNewPassword}
            className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[200px] space-y-1">
                <label htmlFor="admin-new-pass" className="block text-xs font-medium text-slate-300">
                  New Admin Password
                </label>
                <input
                  id="admin-new-pass"
                  type="password"
                  required
                  value={newAdminPass}
                  onChange={(e) => setNewAdminPass(e.target.value)}
                  placeholder="Enter new admin password"
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex-1 min-w-[200px] space-y-1">
                <label htmlFor="admin-confirm-new-pass" className="block text-xs font-medium text-slate-300">
                  Confirm New Password
                </label>
                <input
                  id="admin-confirm-new-pass"
                  type="password"
                  required
                  value={confirmNewAdminPass}
                  onChange={(e) => setConfirmNewAdminPass(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="submit"
                disabled={savingPass}
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-medium text-white cursor-pointer"
              >
                {savingPass ? 'Saving...' : 'Save Password'}
              </button>
            </div>
            {passMessage && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  passMessage.type === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-red-500/30 bg-red-500/10 text-red-200'
                }`}
              >
                {passMessage.text}
              </div>
            )}
          </form>
        )}

        {dataError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-200">
            {dataError}
          </div>
        )}
      </div>

      {activeTab === 'keys' ? (
        <AdminApiKeysTab adminToken={adminToken} />
      ) : (
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-800 overflow-y-auto bg-[#0D131F]/40">
          {chats.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No chats found yet. Messages sent by any signed-in user will appear here.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {chats.map((c) => {
                const isActive = c.id === selectedChat?.id;
                const contact = c.ownerPhone || c.ownerEmail || c.ownerId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedChatId(c.id)}
                    className={`w-full text-left px-5 py-4 transition-colors space-y-1 cursor-pointer ${
                      isActive ? 'bg-blue-600/12' : 'hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">{c.title}</span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {c.messages.length} msgs
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      {c.ownerName} &middot; {contact}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                      <span
                        className={
                          c.model === 'gemini-3.5-flash-lite-girl' ? 'text-rose-300' : 'text-slate-400'
                        }
                      >
                        {modelLabel(c.model)}
                      </span>
                      <span aria-hidden="true">&middot;</span>
                      <span className="tabular-nums">
                        {new Date(c.updatedAt).toLocaleString()}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <section className="lg:col-span-8 flex flex-col min-h-0">
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm p-8">
              <MessageSquare className="w-6 h-6" />
              <span>Select a conversation on the left to inspect all messages.</span>
            </div>
          ) : (
            <>
              <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 bg-[#111827]/60 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-white truncate">{selectedChat.title}</h2>
                  <p className="text-xs text-slate-400 truncate mt-0.5">
                    {selectedChat.ownerName} &middot;{' '}
                    {selectedChat.ownerPhone || selectedChat.ownerEmail || selectedChat.ownerId}{' '}
                    &middot; {modelLabel(selectedChat.model)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteChat(selectedChat.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-red-500 text-xs text-red-300 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Chat</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
                {selectedChat.messages.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-8">
                    This chat thread has no messages yet.
                  </div>
                ) : (
                  selectedChat.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap break-words ${
                          m.role === 'user'
                            ? 'bg-blue-600 text-white'
                            : m.model === 'gemini-3.5-flash-lite-girl'
                              ? 'bg-[#141018] border border-rose-500/25 text-slate-100'
                              : 'bg-[#111827] border border-slate-800 text-slate-100'
                        }`}
                      >
                        {m.text}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                        {m.role === 'user'
                          ? selectedChat.ownerName
                          : m.model
                            ? modelLabel(m.model)
                            : 'ChathuX AI'}{' '}
                        &middot; {new Date(m.createdAt).toLocaleString()}
                        {m.latencyMs ? ` · ${m.latencyMs}ms` : ''}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>
      )}
    </div>
  );
}
