'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface Me {
  user: { email: string; name: string | null } | null;
  workspaces: { id: string; name: string; role: string }[] | null;
  workspaceId: string;
  canWrite: boolean;
}

export function Shell({ children }: { children: (me: Me) => React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api<Me>('/me').then(setMe).catch(() => {});
  }, []);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  const workspace = me?.workspaces?.find((w) => w.id === me.workspaceId);
  return (
    <>
      <nav className="nav">
        <Link href="/" className="brand">◎ Orbitry</Link>
        <Link href="/">Apps</Link>
        <Link href="/approvals">Approvals</Link>
        <Link href="/rules">Rules</Link>
        <Link href="/reviews">Reviews</Link>
        <Link href="/content">Content</Link>
        <Link href="/connectors">Connectors</Link>
        <Link href="/settings/api-keys">API keys &amp; MCP</Link>
        <Link href="/settings/team">Team</Link>
        <Link href="/settings/guardrails">Guardrails</Link>
        <span className="spacer" />
        {me && <span className="muted">{workspace?.name} · {me.user?.email}</span>}
        <button onClick={logout}>Sign out</button>
      </nav>
      <main>{me ? children(me) : <p className="muted">Loading…</p>}</main>
    </>
  );
}
