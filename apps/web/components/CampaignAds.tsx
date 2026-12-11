'use client';

import { Play } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { api, fmt } from '@/lib/api';
import { spring } from './motion';
import { useToast } from './Toast';

interface AdRow {
  externalId: string;
  name: string;
  status: 'active' | 'paused' | 'archived' | 'other';
  thumbnailUrl: string | null;
  body: string | null;
  spend: number;
  installs: number;
  impressions: number;
  cpi: number | null;
  ctr: number | null;
}

/** Ads inside one campaign: which creative carries it, which one burns money. Pause one without touching the rest. */
export function CampaignAds({ campaignId, days, canWrite }: { campaignId: string; days: number; canWrite: boolean }) {
  const toast = useToast();
  const [res, setRes] = useState<{ data: AdRow[]; canChangeStatus: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () =>
    api<{ data: AdRow[]; canChangeStatus: boolean }>(`/campaigns/${campaignId}/ads?days=${Math.min(days, 90)}`)
      .then(setRes)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [campaignId, days]);

  async function toggle(ad: AdRow) {
    setBusy(ad.externalId);
    try {
      const r = await api<{ status: string; summary: string }>(`/campaigns/${campaignId}/ads/${encodeURIComponent(ad.externalId)}/${ad.status === 'active' ? 'pause' : 'resume'}`, {
        method: 'POST',
        body: { adName: ad.name },
      });
      toast(r.status === 'executed' ? 'ok' : 'err', r.status === 'executed' ? r.summary : r.status === 'pending' ? `Waiting for approval: ${r.summary}` : r.summary);
      await load();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (error) return <p className="muted" style={{ margin: '10px 14px' }}>{error}</p>;
  if (!res) return <div className="shimmer" style={{ height: 64, margin: 10, borderRadius: 10 }} />;
  const spend = res.data.reduce((s, a) => s + a.spend, 0);
  const installs = res.data.reduce((s, a) => s + a.installs, 0);
  const avg = installs ? spend / installs : null;
  const maxSpend = Math.max(...res.data.map((a) => a.spend), 1e-9);

  return (
    <motion.div className="ad-rows" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
      {res.data.length === 0 && <p className="muted" style={{ margin: 0 }}>No ads in this campaign.</p>}
      <AnimatePresence initial={false}>
        {res.data.map((a, i) => {
          const verdict = avg && a.cpi ? (a.cpi > avg * 1.4 ? 'bad' : a.cpi < avg * 0.8 ? 'good' : '') : '';
          return (
            <motion.div key={a.externalId} layout className="ad-row" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0, transition: { ...spring, delay: i * 0.04 } }}>
              {a.thumbnailUrl ? <img src={a.thumbnailUrl} alt="" className="ad-thumb" /> : <span className="ad-thumb placeholder"><Play size={14} /></span>}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row" style={{ gap: 8 }}>
                  <b className="cpt-name">{a.name}</b>
                  <span className={`badge ${a.status === 'active' ? 'active' : ''}`}>{a.status}</span>
                  {verdict === 'good' && <span className="badge active">Best CPI</span>}
                  {verdict === 'bad' && <span className="badge error">CPI {Math.round(((a.cpi ?? 0) / avg!) * 100 - 100)}% above avg</span>}
                </div>
                {a.body && <div className="muted cpt-meta">{a.body}</div>}
                <div className="run-bar" style={{ marginTop: 6 }}>
                  <motion.div className="run-fill" initial={{ width: 0 }} animate={{ width: `${(a.spend / maxSpend) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
                </div>
              </div>
              <div className="ad-nums">
                <span><b>{fmt.usd(a.spend)}</b><small>spend</small></span>
                <span><b>{fmt.num(a.installs)}</b><small>installs</small></span>
                <span className={verdict}><b>{a.cpi == null ? '–' : a.cpi.toFixed(2)}</b><small>CPI</small></span>
                <span><b>{fmt.pct(a.ctr)}</b><small>CTR</small></span>
              </div>
              {canWrite && res.canChangeStatus && a.status !== 'archived' && (
                <button className={a.status === 'active' ? 'ghost' : ''} disabled={busy === a.externalId} onClick={() => toggle(a)}>
                  {busy === a.externalId ? '…' : a.status === 'active' ? 'Pause' : 'Resume'}
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </motion.div>
  );
}
