'use client';

import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/Logo';
import { PageHead } from '@/components/PageGuide';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';
import Link from 'next/link';
import { useApps, useCurrentApp } from '@/lib/current-app';

interface Connector {
  id: string;
  name: string;
  description: string;
  category: string;
  author: string | null;
  version: string | null;
  source: string;
  docsUrl: string | null;
  capabilities: string[];
  scope: 'app' | 'workspace';
}

const SHELVES: [string, string][] = [
  ['ads', 'Ad networks'],
  ['stores', 'App stores'],
  ['revenue', 'Revenue'],
  ['attribution', 'Attribution'],
  ['analytics', 'Product analytics'],
  ['publishing', 'Publishing'],
  ['other', 'Other'],
];

const CAP_LABEL: Record<string, string> = {
  'read:metrics': 'Metrics',
  'read:campaigns': 'Campaigns',
  'write:campaigns': 'Campaign control',
  'publish:content': 'Publishing',
  'read:reviews': 'Reviews',
  'read:insights': 'Post stats',
  'read:comments': 'Comments',
  'read:ad_library': 'Competitor ads',
  webhooks: 'Webhooks',
};

export default function ConnectorsPage() {
  return <Shell>{() => <Marketplace />}</Shell>;
}

function Marketplace() {
  const [list, setList] = useState<Connector[] | null>(null);
  const [q, setQ] = useState('');
  const apps = useApps();
  const { app } = useCurrentApp(apps);
  // The form lives on an app's page: the app you are on, else the first one, else add one first.
  const target = app ?? apps?.[0] ?? null;
  const connectHref = (id: string) => (target ? `/apps/${target.id}?connect=${id}` : '/welcome');
  useEffect(() => {
    api<{ data: Connector[] }>('/connectors').then((r) => setList(r.data));
  }, []);
  if (!list) return null;
  const match = (c: Connector) => !q || `${c.name} ${c.description} ${c.id}`.toLowerCase().includes(q.toLowerCase());

  return (
    <>
      <PageHead
        title="Connectors"
        lead={`Every tool Orbitry can read from or post to: ${list.length} in all. Connect opens the form on ${target ? `${target.name}’s page` : 'an app’s page'}, with a short guide to its keys.`}
        guide={{
          id: 'connectors',
          steps: [
            { title: 'Open the app it belongs to', body: 'Connections belong to an app, so the numbers land in the right place. Open it under Apps.' },
            { title: 'Paste the keys', body: 'Each connector shows a short guide to get them. Keys are encrypted, and access is read-only until you allow changes.' },
            { title: 'The first sync starts at once', body: 'After that every connection syncs on its own. A broken one shows up in Insights.' },
          ],
        }}
      >
        <input placeholder="Search connectors" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} aria-label="Search connectors" />
      </PageHead>
      {SHELVES.map(([cat, title]) => {
        const items = list.filter((c) => c.category === cat && match(c));
        if (!items.length) return null;
        return (
          <section key={cat}>
            <h2>{title}</h2>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
              {items.map((c) => (
                <div key={c.id} className="card stack">
                  <div className="row" style={{ gap: 12 }}>
                    <BrandLogo id={c.id} size={40} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <strong>{c.name}</strong>
                      <div className="muted" style={{ fontSize: 11.5 }}>{c.source === 'builtin' ? 'Built-in' : 'Community'} · {c.scope === 'app' ? 'per app' : 'per workspace'}</div>
                    </div>
                  </div>
                  <span className="muted">{c.description}</span>
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                    {c.capabilities.map((cap) => (
                      <span key={cap} className="badge">{CAP_LABEL[cap] ?? cap}</span>
                    ))}
                  </div>
                  <div className="row" style={{ gap: 10, marginTop: 'auto' }}>
                    <Link href={connectHref(c.id)} className="button">Connect</Link>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {c.source !== 'builtin' && `${c.source}${c.version ? `@${c.version}` : ''}${c.author ? ` by ${c.author}` : ''}`}
                    {c.docsUrl && (
                      <>
                        {c.source !== 'builtin' ? ' · ' : ''}
                        <a href={c.docsUrl} target="_blank" rel="noreferrer">Setup docs</a>
                      </>
                    )}
                  </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      <h2>Build your own</h2>
      <pre>{`npm run connector:new -- my-network "My Network"
npx vitest run connectors-local/my-network
ORBITRY_CONNECTORS=./connectors-local/my-network/src/index.ts npm run dev`}</pre>
    </>
  );
}
