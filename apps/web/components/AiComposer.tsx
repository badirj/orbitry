'use client';

import { Check, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useBilling } from '@/lib/billing';
import { useToast } from './Toast';

interface Variant { hook: string; caption: string; hashtags: string[]; angle: string; text: string }
interface AiStatus { enabled: boolean; model: string | null }

let cachedStatus: AiStatus | null = null;

/** Is the assistant on for this server? Cached for the session. */
export function useAi() {
  const [status, setStatus] = useState<AiStatus | null>(cachedStatus);
  useEffect(() => {
    if (!cachedStatus) api<AiStatus>('/ai').then((s) => setStatus((cachedStatus = s))).catch(() => setStatus({ enabled: false, model: null }));
  }, []);
  return status;
}

/** Text that types itself out, once. */
export function Typewriter({ text, speed = 14 }: { text: string; speed?: number }) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(reduce ? text.length : 0);
  useEffect(() => {
    if (reduce) return setN(text.length);
    setN(0);
    const id = setInterval(() => setN((x) => (x >= text.length ? (clearInterval(id), x) : x + 2)), speed);
    return () => clearInterval(id);
  }, [text, reduce]);
  return (
    <>
      {text.slice(0, n)}
      {n < text.length && <span className="caret" />}
    </>
  );
}

const TONES = ['Playful', 'Bold', 'Helpful', 'Story', 'Minimal'];

/** "Write with AI": brief in, three caption options out, informed by the app's best posts. */
export function AiComposer({ appId, platforms, onUse }: { appId?: string; platforms: string[]; onUse: (text: string, hook: string) => void }) {
  const status = useAi();
  const billing = useBilling();
  const toast = useToast();
  const [brief, setBrief] = useState('');
  const [tone, setTone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ variants: Variant[]; learnedFrom: number } | null>(null);
  const [used, setUsed] = useState<number | null>(null);

  if (!status) return null;
  if (!status.enabled) {
    // Hosted customers cannot set server variables, so the hint is only for people running their own server.
    if (billing?.cloud !== false) return null;
    return (
      <div className="ai-box muted" style={{ fontSize: 13 }}>
        <span className="ai-spark"><Sparkles size={13} /></span> The writing assistant is off. Set <code>ANTHROPIC_API_KEY</code> on the server to get caption ideas that learn from your best posts.
      </div>
    );
  }

  async function write() {
    if (brief.trim().length < 3) return toast('err', 'Say in a few words what the post is about');
    setBusy(true);
    setUsed(null);
    try {
      setResult(await api('/ai/captions', { method: 'POST', body: { brief, appId, platforms, tone: tone ?? undefined, count: 3 } }));
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ai-box">
      <div className="row" style={{ gap: 8, marginBottom: 8 }}>
        <span className="ai-spark"><Sparkles size={13} /></span>
        <strong className="grow">Write with AI</strong>
        <span className="muted" style={{ fontSize: 11 }}>{status.model}</span>
      </div>
      <textarea
        value={brief}
        onChange={(e) => setBrief(e.target.value)}
        rows={2}
        placeholder="What is this post about? e.g. Streak widgets are live on iOS 18, free for everyone"
        onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && write()}
      />
      <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        {TONES.map((t) => (
          <button type="button" key={t} className={`chip ${tone === t ? 'on' : ''}`} onClick={() => setTone((x) => (x === t ? null : t))}>
            {tone === t && <motion.span layoutId="tone-pill" className="chip-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
            <span style={{ position: 'relative' }}>{t}</span>
          </button>
        ))}
        <span className="grow" />
        <motion.button type="button" className="primary" onClick={write} disabled={busy} whileTap={{ scale: 0.96 }}>
          {busy ? <Loader2 size={14} className="spin-icon" /> : result ? <RefreshCw size={14} /> : <Sparkles size={14} />} {busy ? 'Writing…' : result ? 'Try again' : 'Write 3 options'}
        </motion.button>
      </div>

      <AnimatePresence mode="popLayout">
        {busy && (
          <motion.div key="loading" className="ai-variants" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="ai-variant shimmer" style={{ height: 120, animationDelay: `${i * 0.15}s` }} />
            ))}
          </motion.div>
        )}
        {!busy && result && (
          <motion.div key="result" layout initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {result.learnedFrom > 0 && (
              <div className="muted" style={{ fontSize: 12, margin: '10px 0 2px' }}>
                Learned from your {result.learnedFrom} best-performing post{result.learnedFrom > 1 ? 's' : ''}.
              </div>
            )}
            <div className="ai-variants">
              {result.variants.map((v, i) => (
                <motion.div
                  key={v.text}
                  className={`ai-variant ${used === i ? 'used' : ''}`}
                  initial={{ opacity: 0, y: 14, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ delay: i * 0.12, type: 'spring', stiffness: 320, damping: 28 }}
                  whileHover={{ y: -3 }}
                >
                  <span className="badge" style={{ alignSelf: 'flex-start' }}>{v.angle}</span>
                  <div className="ai-text">
                    <Typewriter text={v.text} />
                  </div>
                  <div className="row" style={{ marginTop: 'auto' }}>
                    <span className="muted grow" style={{ fontSize: 11 }}>{v.text.length} chars</span>
                    <button
                      type="button"
                      className={used === i ? 'primary' : ''}
                      onClick={() => {
                        setUsed(i);
                        onUse(v.text, v.hook);
                      }}
                    >
                      {used === i ? <><Check size={13} /> Using</> : 'Use'}
                    </button>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
