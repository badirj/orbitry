'use client';

import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/Logo';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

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
  useEffect(() => {
    api<{ data: Connector[] }>('/connectors').then((r) => setList(r.data));
  }, []);
  if (!list) return null;
  const match = (c: Connector) => !q || `${c.name} ${c.description} ${c.id}`.toLowerCase().includes(q.toLowerCase());

  return (
    <>
      <h1>Connectors</h1>
      <p className="muted">
        Everything this server can connect to. Add a connection from an app page. Community connectors are npm packages
        loaded with <code>ORBITRY_CONNECTORS</code>.{' '}
        <a href="https://www.npmjs.com/search?q=keywords:orbitry-connector" target="_blank" rel="noreferrer">Find more on npm</a>.
      </p>
      <input placeholder="Search connectors" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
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
