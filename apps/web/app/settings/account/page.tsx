'use client';

import { motion } from 'motion/react';
import { ArrowRight, Building2, CreditCard, KeyRound, MonitorSmartphone, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Shell, type Me } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';

export default function AccountPage() {
  return <Shell>{(me) => <Account me={me} />}</Shell>;
}

function Section({ icon: Icon, title, body, children, delay = 0 }: { icon: typeof UserRound; title: string; body: string; children: React.ReactNode; delay?: number }) {
  return (
    <motion.section className="card settings-section" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay } }}>
      <div className="settings-aside">
        <span className="mg-icon" style={{ color: '#a79bff', background: 'rgba(139,123,255,0.14)' }}>
          <Icon size={15} />
        </span>
        <b>{title}</b>
        <p className="muted">{body}</p>
      </div>
      <div className="settings-body">{children}</div>
    </motion.section>
  );
}

function Account({ me }: { me: Me }) {
  const toast = useToast();
  const demo = me.user?.email === 'demo@example.com';
  const ws = me.workspaces?.find((w) => w.id === me.workspaceId);
  const isAdmin = ws?.role === 'owner' || ws?.role === 'admin';
  const [name, setName] = useState(me.user?.name ?? '');
  const [wsName, setWsName] = useState(ws?.name ?? '');
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast('ok', ok);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h1>Account</h1>
      <p className="muted">Your profile, password and workspace.</p>
      <Link href="/settings/billing" className="card billing-link">
        <CreditCard size={16} />
        <span className="grow">
          <b>Plan and billing</b>
          <span className="muted"> · your plan, what you use, invoices</span>
        </span>
        <ArrowRight size={14} className="muted" />
      </Link>

      <div className="settings-stack">
        <Section icon={UserRound} title="Profile" body="How you appear to your team and in the audit log.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run('name', () => api('/me', { method: 'PATCH', body: { name } }), 'Name saved');
            }}
          >
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
            </label>
            <label>
              Email
              <input value={me.user?.email ?? ''} disabled />
            </label>
            <button className="primary" disabled={busy === 'name' || !name.trim() || name === me.user?.name}>
              Save
            </button>
          </form>
        </Section>

        <Section icon={KeyRound} title="Password" body="At least 8 characters. Changing it signs you out on every other device." delay={0.05}>
          {demo ? (
            <p className="muted" style={{ margin: 0 }}>The demo account has no password. Create your own account to set one.</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fd = new FormData(form);
                if (fd.get('next') !== fd.get('confirm')) return toast('err', 'The new passwords do not match');
                run('pw', async () => {
                  await api('/me/password', { method: 'POST', body: { current: fd.get('current'), next: fd.get('next') } });
                  form.reset();
                }, 'Password changed');
              }}
            >
              <label>
                Current password
                <input name="current" type="password" autoComplete="current-password" required />
              </label>
              <label>
                New password
                <input name="next" type="password" autoComplete="new-password" minLength={8} required />
              </label>
              <label>
                Repeat new password
                <input name="confirm" type="password" autoComplete="new-password" minLength={8} required />
              </label>
              <button className="primary" disabled={busy === 'pw'}>Change password</button>
            </form>
          )}
        </Section>

        <Section icon={MonitorSmartphone} title="Sessions" body="Signed in on a shared computer or lost a laptop? End every session except this one." delay={0.1}>
          <button disabled={busy === 'sess'} onClick={() => run('sess', () => api('/me/sign-out-others', { method: 'POST', body: {} }), 'Signed out everywhere else')}>
            Sign out other sessions
          </button>
        </Section>

        <Section icon={Building2} title="Workspace" body={isAdmin ? 'The name your team sees in the sidebar and in invites.' : 'Only owners and admins can rename the workspace.'} delay={0.15}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run('ws', () => api('/workspace', { method: 'PATCH', body: { name: wsName } }), 'Workspace renamed');
            }}
          >
            <label>
              Workspace name
              <input value={wsName} onChange={(e) => setWsName(e.target.value)} disabled={!isAdmin} maxLength={100} required />
            </label>
            {isAdmin && (
              <button className="primary" disabled={busy === 'ws' || !wsName.trim() || wsName === ws?.name}>
                Save
              </button>
            )}
          </form>
        </Section>
      </div>
    </>
  );
}
