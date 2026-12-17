'use client';

import { AppCover } from '@/components/AppBackdrop';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppIcon, BrandLogo } from '@/components/Logo';
import { Item, Stagger } from '@/components/motion';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';
import { useApps } from '@/lib/current-app';
import { PageHead } from '@/components/PageGuide';

interface Connection { id: string; appId: string | null; provider: string; status: string; lastError: string | null }
interface HomeApp { id: string; revenue: number; spend: number; installs: number }

const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export default function AppsPage() {
  return <Shell>{(me) => <Apps canWrite={me.canWrite} />}</Shell>;
}

function Apps({ canWrite }: { canWrite: boolean }) {
  const apps = useApps();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [stats, setStats] = useState<Record<string, HomeApp>>({});
  useEffect(() => {
    api<{ data: Connection[] }>('/connections').then((r) => setConnections(r.data)).catch(() => {});
    // /home defaults to 14 days; this page promises the last 30.
    api<{ apps: HomeApp[] }>('/home?days=30').then((r) => setStats(Object.fromEntries(r.apps.map((a) => [a.id, a])))).catch(() => {});
  }, []);

  return (
    <>
      <PageHead
        title="Apps"
        lead="Every app you grow, with its connected sources and the last 30 days at a glance."
      >
        {canWrite && (
          <Link href="/welcome" className="button primary">
            <Plus size={15} /> Add app
          </Link>
        )}
      </PageHead>
      <Stagger className="apps-grid" style={{ marginTop: 20 }}>
        {apps?.map((a) => {
          const cons = connections.filter((c) => c.appId === a.id);
          const providers = [...new Set(cons.map((c) => c.provider))];
          const broken = cons.filter((c) => c.lastError).length;
          const s = stats[a.id];
          return (
            <Item key={a.id}>
              <Link href={`/apps/${a.id}`} className="card app-card">
                <AppCover app={a} />
                <div className="row" style={{ gap: 12 }}>
                  <AppIcon src={a.iconUrl} name={a.name} size={46} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ellipsis" style={{ fontWeight: 650, fontSize: 15 }}>{a.name}</div>
                    <div className="muted ellipsis" style={{ fontSize: 12 }}>
                      {[a.iosAppStoreId && 'iOS', (a.androidPackage || null) && 'Android'].filter(Boolean).join(' · ') || a.iosBundleId || 'No store linked'}
                    </div>
                  </div>
                </div>
                <div className="nums">
                  <span>
                    <b>${compact(s?.revenue ?? 0)}</b>
                    <small>Revenue</small>
                  </span>
                  <span>
                    <b>${compact(s?.spend ?? 0)}</b>
                    <small>Ad spend</small>
                  </span>
                  <span>
                    <b>{compact(s?.installs ?? 0)}</b>
                    <small>Installs</small>
                  </span>
                </div>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  {providers.length ? (
                    <span className="logo-stack">
                      {providers.slice(0, 6).map((p) => (
                        <BrandLogo key={p} id={p} size={24} />
                      ))}
                    </span>
                  ) : (
                    <span className="muted" style={{ fontSize: 12 }}>No sources yet</span>
                  )}
                  <span className={`badge ${broken ? 'error' : providers.length ? 'active' : ''}`}>
                    {broken ? `${broken} need attention` : `${cons.length} connected`}
                  </span>
                </div>
              </Link>
            </Item>
          );
        })}
        {canWrite && apps && (
          <Item>
            <Link href="/welcome" className="card app-card add">
              <Plus size={22} /> Add an app
            </Link>
          </Item>
        )}
      </Stagger>
    </>
  );
}
