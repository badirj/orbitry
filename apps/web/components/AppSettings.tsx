'use client';

import { motion } from 'motion/react';
import { PencilLine, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { appsChanged } from '@/lib/current-app';

/** Rename or delete an app. Deleting needs the app's name typed back. */
export function AppSettings({ id, name, onRenamed }: { id: string; name: string; onRenamed: (name: string) => void }) {
  const toast = useToast();
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/apps/${id}`, { method: 'PATCH', body: { name: value.trim() } });
      onRenamed(value.trim());
      appsChanged();
      toast('ok', 'App renamed');
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/apps/${id}`, { method: 'DELETE' });
      localStorage.removeItem('orbitry:app');
      appsChanged();
      toast('ok', `${name} deleted`);
      router.push('/apps');
    } catch (err) {
      toast('err', (err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <h2>App settings</h2>
      <div className="settings-stack" style={{ marginTop: 10, maxWidth: 'none' }}>
        <motion.section className="card settings-section" initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}>
          <div className="settings-aside">
            <span className="mg-icon" style={{ color: '#a79bff', background: 'rgba(139,123,255,0.14)' }}>
              <PencilLine size={15} />
            </span>
            <b>Name</b>
            <p className="muted">Shown in the switcher, reports and Slack alerts. The store listing is not changed.</p>
          </div>
          <div className="settings-body">
          <form onSubmit={rename}>
            <label>
              App name
              <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={100} required />
            </label>
            <button className="primary" disabled={busy || !value.trim() || value.trim() === name}>
              Save
            </button>
          </form>
          </div>
        </motion.section>

        <motion.section className="card settings-section danger" initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}>
          <div className="settings-aside">
            <span className="mg-icon">
              <Trash2 size={15} />
            </span>
            <b>Delete app</b>
            <p className="muted">Removes the app with its connections, metrics, campaigns, reviews, goals and tracked keywords. This cannot be undone.</p>
          </div>
          <div className="settings-body">
            <form onSubmit={(e) => (e.preventDefault(), confirm === name && remove())}>
              <label>
                <span>Type <b style={{ color: 'var(--text)' }}>{name}</b> to confirm</span>
                <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
              </label>
              <button className="danger" disabled={busy || confirm !== name} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Trash2 size={14} /> Delete {name}
              </button>
            </form>
          </div>
        </motion.section>
      </div>
    </>
  );
}
