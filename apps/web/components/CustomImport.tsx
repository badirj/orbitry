'use client';

import { motion } from 'motion/react';
import { FileUp, Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '@/components/Toast';

const SAMPLE = 'date,spend,installs,ad_revenue\n2026-12-01,120.50,340,58.20\n2026-12-02,98.00,301,61.75';

/** CSV upload and push instructions for a Custom source connection. */
export function CustomImport({ connectionId, webhookUrl, onDone }: { connectionId: string; webhookUrl: string | null; onDone: () => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/connections/${connectionId}/import`, {
        method: 'POST',
        headers: { 'x-orbitry-client': 'web', 'content-type': 'text/csv' },
        body: await file.text(),
        credentials: 'same-origin',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? `Upload failed (${res.status})`);
      toast('ok', json.accepted ? `${file.name} imported` : `${file.name} was already imported`);
      onDone();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="custom-import">
      <motion.label
        className={`dropzone ${drag ? 'over' : ''}`}
        onDragOver={(e) => (e.preventDefault(), setDrag(true))}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) upload(f);
        }}
        whileHover={{ scale: 1.005 }}
      >
        <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        {busy ? <Loader2 size={18} className="spin-icon" /> : <FileUp size={18} />}
        <span>
          <b>{busy ? 'Importing' : 'Drop a CSV here or click to choose'}</b>
          <span className="muted"> · one row per day; columns named after Orbitry metrics</span>
        </span>
      </motion.label>
      <button className="ghost setup-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Hide' : 'Show'} the format and the push API
      </button>
      {open && (
        <div className="custom-help">
          <p className="muted">Wide (a column per metric) or long (date, metric, value). Optional columns: platform, country, source, campaign. Uploading the same file twice counts it once; a new file for the same days replaces those numbers.</p>
          <pre>{SAMPLE}</pre>
          {webhookUrl && (
            <>
              <p className="muted">From a script or Zapier, send the same CSV, or JSON rows, with the token you saved:</p>
              <pre>{`curl -X POST ${webhookUrl} \\\n  -H "Authorization: Bearer <token>" \\\n  -H "Content-Type: application/json" \\\n  -d '{"rows":[{"date":"2026-12-01","metric":"spend","value":120.5,"source":"moloco"}]}'`}</pre>
            </>
          )}
          <p className="muted">Metric names: revenue, ad_revenue, spend, impressions, clicks, installs, ad_installs, attributed_installs, trials_started, new_subscriptions, renewals, refunds, active_users, new_users, sessions and the rest of the catalog.</p>
        </div>
      )}
    </div>
  );
}
