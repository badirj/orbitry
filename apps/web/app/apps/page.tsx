'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

interface App {
  id: string;
  name: string;
  iosBundleId: string | null;
  androidPackage: string | null;
}

export default function AppsPage() {
  return <Shell>{(me) => <Apps canWrite={me.canWrite} />}</Shell>;
}

function Apps({ canWrite }: { canWrite: boolean }) {
  const [apps, setApps] = useState<App[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ data: App[] }>('/apps').then((r) => setApps(r.data));
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const f = Object.fromEntries(new FormData(formEl)) as Record<string, string>;
    try {
      await api('/apps', {
        method: 'POST',
        body: { name: f.name, iosBundleId: f.iosBundleId || null, androidPackage: f.androidPackage || null },
      });
      formEl.reset();
      setError(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <h1>Apps</h1>
      <p className="muted">Each app collects metrics from its connected sources.</p>
      <div className="list" style={{ marginTop: 20 }}>
        {apps?.length === 0 && <p className="muted">No apps yet. Add your first one below.</p>}
        {apps?.map((a) => (
          <Link key={a.id} href={`/apps/${a.id}`} className="card row" style={{ textDecoration: 'none' }}>
            <strong className="grow">{a.name}</strong>
            <span className="muted">{[a.iosBundleId, a.androidPackage].filter(Boolean).join(' · ')}</span>
          </Link>
        ))}
      </div>
      {canWrite && (
        <>
          <h2>Add an app</h2>
          <form className="stack card" onSubmit={create}>
            <label>
              Name
              <input name="name" required />
            </label>
            <label>
              iOS bundle id
              <input name="iosBundleId" placeholder="com.example.app" />
            </label>
            <label>
              Android package
              <input name="androidPackage" placeholder="com.example.app" />
            </label>
            <button className="primary">Add app</button>
          </form>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
