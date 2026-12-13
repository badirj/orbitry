'use client';

import { Bot, Check, Copy, Loader2, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/Logo';
import { Item, Stagger } from '@/components/motion';
import { PageHead } from '@/components/PageGuide';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';

interface Key {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  mcpClient: string | null;
  mcpLastAt: string | null;
  mcpCalls: number;
  lastTool: string | null;
  createdAt: string;
}

const READ = ['apps:read', 'metrics:read', 'campaigns:read', 'reviews:read', 'content:read', 'intel:read', 'connections:read'];
const WRITE = [...READ, 'apps:write', 'campaigns:write', 'reviews:write', 'content:write', 'intel:write', 'sync:run'];
const CLIENTS = [
  { id: 'claude-code', label: 'Claude Code', logo: 'claude' },
  { id: 'claude-desktop', label: 'Claude Desktop', logo: 'claude' },
  { id: 'cursor', label: 'Cursor', logo: 'cursor' },
  { id: 'other', label: 'Other MCP client', logo: '' },
] as const;
type ClientId = (typeof CLIENTS)[number]['id'];

const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
/** "claude-ai 0.1.0" → claude; "cursor-vscode 1.0" → cursor. */
const logoFor = (client: string | null) => (!client ? '' : /claude/i.test(client) ? 'claude' : /cursor/i.test(client) ? 'cursor' : '');

function snippet(client: ClientId, url: string, key: string) {
  if (client === 'claude-code') return `claude mcp add --transport http orbitry ${url} --header "Authorization: Bearer ${key}"`;
  if (client === 'claude-desktop')
    return JSON.stringify(
      { mcpServers: { orbitry: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${ORBITRY_AUTH}'], env: { ORBITRY_AUTH: `Bearer ${key}` } } } },
      null,
      2,
    );
  return JSON.stringify({ mcpServers: { orbitry: { url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
}
const WHERE: Record<ClientId, string> = {
  'claude-code': 'Run this in your terminal:',
  'claude-desktop': 'Settings → Developer → Edit config, add this to claude_desktop_config.json, then restart Claude:',
  cursor: 'Add this to ~/.cursor/mcp.json (or .cursor/mcp.json in a project):',
  other: 'Streamable HTTP with a Bearer token. Most clients take this shape:',
};

export default function AgentsPage() {
  return <Shell>{(me) => <Agents canWrite={me.canWrite} />}</Shell>;
}

function Agents({ canWrite }: { canWrite: boolean }) {
  const toast = useToast();
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [client, setClient] = useState<ClientId>('claude-code');
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const load = () => api<{ data: Key[] }>('/api-keys').then((r) => setKeys(r.data));
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, []);
  // After creating a key, watch for the agent's first handshake.
  const waiting = created && !keys?.find((k) => k.id === created.id)?.mcpLastAt;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => load().catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [waiting]);

  const url = typeof window !== 'undefined' ? `${window.location.origin.replace(':3000', ':4000')}/mcp` : '/mcp';
  const connected = keys?.filter((k) => k.mcpLastAt) ?? [];
  const unused = keys?.filter((k) => !k.mcpLastAt) ?? [];
  const label = CLIENTS.find((c) => c.id === client)!.label;

  async function create() {
    try {
      const r = await api<{ id: string; key: string }>('/api-keys', { method: 'POST', body: { name: `${label} (${access === 'read' ? 'read only' : 'read & propose'})`, scopes: access === 'read' ? READ : WRITE } });
      setCreated(r);
      await load();
    } catch (e) {
      toast('err', (e as Error).message);
    }
  }
  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <>
      <PageHead
        title="AI agents"
        lead={
          <>
            Let Claude, Cursor or any MCP client work on your growth: read your numbers, draft posts, track competitors and propose changes. Anything that spends money or publishes waits in{' '}
            <Link href="/approvals">Approvals</Link> under your <Link href="/settings/guardrails">guardrails</Link>.
          </>
        }
        sources={['claude', 'cursor']}
        guide={{
          id: 'agents',
          steps: [
            { title: 'Pick your client', body: 'Claude, Cursor, or anything that speaks MCP. Orbitry is an MCP server.' },
            { title: 'Paste one line', body: 'Orbitry makes a key and shows exactly where it goes. The key is shown only once.' },
            { title: 'Ask in plain words', body: '“Which campaign has the worst cost per install this week?” The agent reads your data and answers.' },
          ],
        }}
      />

      <h2>Connected</h2>
      {keys && connected.length === 0 && <p className="muted">No agent has connected yet.</p>}
      <Stagger className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {connected.map((k) => {
          const live = k.mcpLastAt && Date.now() - Date.parse(k.mcpLastAt) < 15 * 60_000;
          const logo = logoFor(k.mcpClient);
          return (
            <Item key={k.id} className="card agent-card">
              {logo ? <BrandLogo id={logo} size={42} /> : <span className="agent-hero" style={{ width: 42, height: 42, borderRadius: 11 }}><Bot size={20} /></span>}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row" style={{ gap: 8 }}>
                  <b className="ellipsis">{k.mcpClient ?? 'MCP client'}</b>
                  <span className={`live-dot ${live ? '' : 'idle'}`} title={live ? 'Active in the last 15 minutes' : 'Idle'} />
                </div>
                <div className="muted ellipsis" style={{ fontSize: 12.5 }}>
                  {k.name} · <code>{k.prefix}…</code>
                </div>
                <div className="row" style={{ gap: 14, marginTop: 10, fontSize: 12.5 }}>
                  <span><b>{k.mcpCalls}</b> <span className="muted">tool call{k.mcpCalls === 1 ? "" : "s"}</span></span>
                  <span className="muted">seen {ago(k.mcpLastAt)}</span>
                </div>
                {k.lastTool && (
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Last: <code>{k.lastTool}</code>
                  </div>
                )}
              </div>
            </Item>
          );
        })}
      </Stagger>

      {canWrite && (
        <>
          <h2>Connect an agent</h2>
          <div className="card stack" style={{ maxWidth: 'none' }}>
            <div className="logo-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
              {CLIENTS.map((c) => (
                <button key={c.id} className={`logo-tile ${client === c.id ? 'on' : ''}`} onClick={() => (setClient(c.id), setCreated(null))}>
                  {c.logo ? <BrandLogo id={c.logo} size={30} /> : <span className="switcher-all" style={{ width: 30, height: 30 }}><Bot size={15} /></span>}
                  {c.label}
                </button>
              ))}
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
              <span className="muted" style={{ fontSize: 13 }}>Access</span>
              <div className="tabs">
                {(['read', 'write'] as const).map((a) => (
                  <button key={a} className={access === a ? 'on' : ''} onClick={() => (setAccess(a), setCreated(null))}>
                    {access === a && <motion.span layoutId="access-pill" className="tab-pill" />}
                    {a === 'read' ? 'Read only' : 'Read & propose changes'}
                  </button>
                ))}
              </div>
              {!created && (
                <button className="primary" onClick={create}>
                  <Plus size={14} /> Create key for {label}
                </button>
              )}
            </div>

            <AnimatePresence>
              {created && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
                  <p className="muted" style={{ margin: '8px 0' }}>{WHERE[client]} The key is shown only now.</p>
                  <div className="code-box">
                    <pre style={{ margin: 0, paddingRight: 80 }}>{snippet(client, url, created.key)}</pre>
                    <button className="copy" onClick={() => copy(snippet(client, url, created.key))}>
                      {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="row" style={{ marginTop: 12, gap: 8, fontSize: 13 }}>
                    {waiting ? (
                      <>
                        <Loader2 size={15} className="spin-icon" style={{ color: 'var(--accent)' }} />
                        <span className="muted">Waiting for {label} to connect…</span>
                      </>
                    ) : (
                      <motion.span initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="row" style={{ gap: 8, color: 'var(--good)' }}>
                        <Check size={16} /> Connected. Ask it: “How did my apps do this week?”
                      </motion.span>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </>
      )}

      {unused.length > 0 && (
        <>
          <h2>Keys with no agent yet</h2>
          <div className="list">
            {unused.map((k) => (
              <div key={k.id} className="card row">
                <span className="grow">
                  <b>{k.name}</b> <code className="muted">{k.prefix}…</code>
                </span>
                <span className="muted" style={{ fontSize: 12.5 }}>REST last used {ago(k.lastUsedAt)}</span>
              </div>
            ))}
          </div>
          <p className="muted" style={{ fontSize: 12.5 }}>
            Revoke keys and pick custom scopes on <Link href="/settings/api-keys">API keys</Link>.
          </p>
        </>
      )}
    </>
  );
}
