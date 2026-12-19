import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Play, Plus, Power, RefreshCw, Trash2 } from 'lucide-react';
import { adminApi, MODELS } from '../api.ts';
import type { ChathuXModelId, PublicApiKey } from '../types.ts';

interface AdminApiKeysTabProps {
  adminToken: string;
}

export function AdminApiKeysTab({ adminToken }: AdminApiKeysTabProps) {
  const [keys, setKeys] = useState<PublicApiKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newLabel, setNewLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [justCreatedKey, setJustCreatedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [testKey, setTestKey] = useState('');
  const [testModel, setTestModel] = useState<ChathuXModelId>('gemini-3.5-flash-lite');
  const [testPrompt, setTestPrompt] = useState('Who owns ChathuX AI?');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
    latencyMs?: number;
  } | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listKeys(adminToken);
      setKeys(res.keys);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load API keys');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  const copyText = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    setCreating(true);
    setError(null);
    try {
      const res = await adminApi.createKey(adminToken, trimmed);
      setKeys((prev) => [res.key, ...prev]);
      setJustCreatedKey(res.rawKey);
      setTestKey(res.rawKey);
      setNewLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (key: PublicApiKey) => {
    setError(null);
    try {
      const res = await adminApi.updateKey(adminToken, key.id, { active: !key.active });
      setKeys((prev) => prev.map((k) => (k.id === res.key.id ? res.key : k)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update API key');
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await adminApi.deleteKey(adminToken, id);
      setKeys((prev) => prev.filter((k) => k.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete API key');
    }
  };

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = testKey.trim();
    const trimmedPrompt = testPrompt.trim();
    if (!trimmedKey || !trimmedPrompt) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await adminApi.testProxyKey(trimmedKey, trimmedPrompt, testModel);
      setTestResult({ ok: true, text: res.reply, latencyMs: res.latencyMs });
      loadKeys();
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'API test failed',
      });
    } finally {
      setTesting(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const sampleKey = justCreatedKey || 'YOUR_CHATHUX_API_KEY';
  const htmlSnippet = `<script>
async function askChathuX(message) {
  const res = await fetch('${origin}/api/v1/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ${sampleKey}'
    },
    body: JSON.stringify({
      message,
      model: 'gemini-3.5-flash-lite'
    })
  });
  const data = await res.json();
  console.log(data.reply);
}
</script>`;

  const curlSnippet = `curl -X POST "${origin}/api/v1/chat" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${sampleKey}" \\
  -d '{"message":"Hello ChathuX AI","model":"gemini-3.5-flash-lite"}'`;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Create Key Form */}
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold text-white">Generate Working API Key</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Issue ChathuX AI keys that call the live server endpoint securely without exposing your private Gemini key.
              </p>
            </div>
            <button
              type="button"
              onClick={loadKeys}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-700 bg-[#0B0F17] hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              required
              maxLength={60}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Key label (e.g., My HTML Site, Client App)"
              className="flex-1 min-w-[240px] h-10 px-3.5 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={creating || !newLabel.trim()}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{creating ? 'Generating...' : 'Generate API Key'}</span>
            </button>
          </form>

          {justCreatedKey && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
              <div className="text-xs font-semibold text-emerald-200">
                New API Key Ready — Copy it now (it is only shown once)
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-[#0B0F17] border border-emerald-500/30 text-xs font-mono text-emerald-100 break-all">
                  {justCreatedKey}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(justCreatedKey, 'new-key')}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white shrink-0 cursor-pointer"
                >
                  {copiedId === 'new-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'new-key' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
        </div>

        {/* Issued Keys List */}
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">Issued API Keys ({keys.length})</h3>
            <span className="text-[11px] text-slate-500">Rate limit: 60 req/min per key</span>
          </div>

          {keys.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No API keys issued yet. Generate one above to share working ChathuX AI access.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0D131F] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">Label</th>
                    <th className="px-5 py-3 font-medium">Key Preview</th>
                    <th className="px-5 py-3 font-medium">Requests</th>
                    <th className="px-5 py-3 font-medium">Last Used</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-slate-800/20">
                      <td className="px-5 py-3 font-medium text-white">{k.name}</td>
                      <td className="px-5 py-3 font-mono text-slate-300">{k.keyPrefix}</td>
                      <td className="px-5 py-3 font-mono tabular-nums text-slate-300">{k.requestCount}</td>
                      <td className="px-5 py-3 text-slate-400 tabular-nums">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={
                            k.active ? 'text-emerald-300 font-medium' : 'text-slate-500 font-medium'
                          }
                        >
                          {k.active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(k)}
                            title={k.active ? 'Disable key' : 'Enable key'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-blue-500 text-slate-200 cursor-pointer"
                          >
                            <Power className="w-3 h-3" />
                            <span>{k.active ? 'Disable' : 'Enable'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(k.id)}
                            aria-label="Delete key"
                            className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-red-500 text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Live Key Tester */}
        <form
          onSubmit={handleTest}
          className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-white">Test Working API Key</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={testKey}
              onChange={(e) => setTestKey(e.target.value)}
              placeholder="Paste cx_live_... key"
              className="md:col-span-2 h-10 px-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-blue-500"
            />
            <select
              value={testModel}
              onChange={(e) => setTestModel(e.target.value as ChathuXModelId)}
              className="h-10 px-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              placeholder="Enter test message"
              className="flex-1 min-w-[220px] h-10 px-3 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={testing || !testKey.trim() || !testPrompt.trim()}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-medium text-white cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{testing ? 'Testing...' : 'Send Test Request'}</span>
            </button>
          </div>
          {testResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs whitespace-pre-wrap ${
                testResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                  : 'border-red-500/30 bg-red-500/10 text-red-200'
              }`}
            >
              {testResult.latencyMs !== undefined && (
                <div className="text-[11px] text-emerald-300 mb-1 tabular-nums">
                  HTTP 200 &middot; {testResult.latencyMs}ms
                </div>
              )}
              {testResult.text}
            </div>
          )}
        </form>

        {/* Working Integration Snippets */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-[#0D131F] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">HTML / JavaScript Usage</span>
              <button
                type="button"
                onClick={() => copyText(htmlSnippet, 'html-snip')}
                className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
              >
                {copiedId === 'html-snip' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedId === 'html-snip' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {htmlSnippet}
            </pre>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0D131F] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">cURL Usage</span>
              <button
                type="button"
                onClick={() => copyText(curlSnippet, 'curl-snip')}
                className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
              >
                {copiedId === 'curl-snip' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedId === 'curl-snip' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {curlSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
