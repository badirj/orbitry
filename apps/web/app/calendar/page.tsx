'use client';

import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Item, Stagger } from '@/components/motion';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { PageHead } from '@/components/PageGuide';

interface CalPost {
  id: string;
  title: string | null;
  caption: string;
  status: string;
  at: string;
  pendingRequestId: string | null;
  providers: { provider: string; status: string; url: string | null }[];
}
interface Posting { timezone: string; slots: { day: number; time: string }[] }
interface View { posting: Posting; posts: CalPost[]; freeSlots: string[] }
interface Draft { id: string; title: string | null; caption: string; plannedAt: string | null; status: string }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const startOfWeek = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Monday
  return x;
};
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

export default function CalendarPage() {
  return <Shell>{(me) => <Calendar canWrite={me.canWrite} />}</Shell>;
}

function Calendar({ canWrite }: { canWrite: boolean }) {
  const toast = useToast();
  const [week, setWeek] = useState(() => startOfWeek(new Date()));
  const [view, setView] = useState<View | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [showSlots, setShowSlots] = useState(false);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const load = async () => {
    const [v, d] = await Promise.all([
      api<View>(`/calendar?from=${week.toISOString()}&to=${addDays(week, 7).toISOString()}`),
      api<{ data: Draft[] }>('/posts?status=draft'),
    ]);
    setView(v);
    setDrafts(d.data.filter((x) => !x.plannedAt));
  };
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, [week]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast('ok', ok);
    } catch (e) {
      toast('err', (e as Error).message);
    }
    await load().catch(() => {});
  }

  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null);

  /**
   * Pointer-based drag and drop: works with mouse, touch and pen (HTML5 drag events do not fire on touch).
   * Drop targets carry data-drop-slot (exact time) or data-drop-day (keep time of day).
   */
  function startDrag(e: React.PointerEvent, id: string, label: string) {
    if (!canWrite || e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let dragging = false;
    const targetAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-drop-slot],[data-drop-day]') ?? null;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
      if (!dragging) {
        dragging = true;
        setDragId(id);
        document.body.style.userSelect = 'none';
        window.getSelection()?.removeAllRanges();
      }
      ev.preventDefault();
      setGhost({ x: ev.clientX, y: ev.clientY, label });
      const t = targetAt(ev.clientX, ev.clientY);
      setOver(t?.dataset.dropSlot ?? t?.dataset.dropDay ?? null);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.userSelect = '';
      setGhost(null);
      setOver(null);
      setDragId(null);
      if (!dragging) return;
      const t = targetAt(ev.clientX, ev.clientY);
      if (t?.dataset.dropSlot) dropAt(id, t.dataset.dropSlot);
      else if (t?.dataset.dropDay) dropAt(id, new Date(t.dataset.dropDay));
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
  }

  /** Drop on a slot: that exact time. Drop on a day: same time of day as before (or 12:00 for new drafts). */
  function dropAt(id: string, target: Date | string) {
    let at: Date;
    if (typeof target === 'string') at = new Date(target);
    else {
      const was = view?.posts.find((p) => p.id === id)?.at;
      at = new Date(target);
      if (was) {
        const w = new Date(was);
        at.setHours(w.getHours(), w.getMinutes(), 0, 0);
      } else at.setHours(12, 0, 0, 0);
    }
    // Optimistic: move the chip right away, the layout animation does the rest.
    setView((v) => v && { ...v, posts: v.posts.map((p) => (p.id === id ? { ...p, at: at.toISOString() } : p)) });
    void run(() => api(`/posts/${id}/move`, { method: 'POST', body: { at: at.toISOString() } }), `Moved to ${at.toLocaleString('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`);
  }

  const queue = (id: string) =>
    run(async () => {
      const r = await api<{ slot: string; request: { status: string } }>(`/posts/${id}/queue`, { method: 'POST', body: {} });
      if (r.request.status === 'pending') toast('info', 'Waiting for approval before it goes out');
      return r;
    }, 'Queued in the next free slot');

  if (!view) return null;
  const today = new Date();
  return (
    <>
      <PageHead
        title="Calendar"
        lead={<>Every planned and published post, week by week. Drag a post to another day or slot to move it. Slots follow {view.posting.timezone}; times show in your time zone.</>}
        guide={{ id: 'calendar', steps: [{ title: 'Set your posting slots', body: 'The times you like to post. New posts take the next free slot.' }, { title: 'Drag to reschedule', body: 'Move a post to another day or slot and it publishes at the new time.' }, { title: 'See what went out', body: 'Published posts link to the live post, and their numbers show in Performance.' }] }}
      >
        <button className="ghost" onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week">
          <ChevronLeft size={16} />
        </button>
        <button onClick={() => setWeek(startOfWeek(new Date()))}>This week</button>
        <button className="ghost" onClick={() => setWeek(addDays(week, 7))} aria-label="Next week">
          <ChevronRight size={16} />
        </button>
        {canWrite && <button onClick={() => setShowSlots((s) => !s)}>Posting slots</button>}
      </PageHead>

      <AnimatePresence>
        {showSlots && <SlotEditor posting={view.posting} onSaved={() => (setShowSlots(false), load())} />}
      </AnimatePresence>

      <div className="cal-wrap" style={{ display: 'grid', gridTemplateColumns: drafts.length ? '220px 1fr' : '1fr', gap: 14, marginTop: 20 }}>
        {drafts.length > 0 && (
          <Stagger className="list">
            <div className="nav-section" style={{ padding: '0 2px 4px' }}>
              Unplanned drafts
            </div>
            {drafts.map((d) => (
              <Item key={d.id} className="card" style={{ padding: 12 }}>
                <div
                  onPointerDown={(e) => startDrag(e, d.id, d.title || d.caption)}
                  style={{ cursor: canWrite ? 'grab' : 'default', fontSize: 13, touchAction: 'none', opacity: dragId === d.id ? 0.4 : 1 }}
                >
                  {(d.title || d.caption).slice(0, 80) || 'Untitled'}
                </div>
                {canWrite && (
                  <button className="primary" style={{ marginTop: 10, width: '100%', padding: '6px 10px' }} onClick={() => queue(d.id)}>
                    Add to queue
                  </button>
                )}
              </Item>
            ))}
          </Stagger>
        )}

        <LayoutGroup>
          <div className="cal">
            {days.map((day, i) => {
              const key = day.toDateString();
              const posts = view.posts.filter((p) => sameDay(new Date(p.at), day));
              const slots = view.freeSlots.filter((s) => sameDay(new Date(s), day));
              const items: { t: string; post?: CalPost; slot?: string }[] = [...posts.map((p) => ({ t: p.at, post: p })), ...slots.map((s) => ({ t: s, slot: s }))].sort((a, b) => a.t.localeCompare(b.t));
              return (
                <motion.div
                  key={key}
                  className={`cal-day ${sameDay(day, today) ? 'today' : ''} ${over === day.toISOString() ? 'over' : ''}`}
                  data-drop-day={day.toISOString()}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                >
                  <div className="head">
                    <span>{DAYS[day.getDay()]}</span>
                    <strong>{day.getDate()}</strong>
                  </div>
                  {items.map((it) =>
                    it.post ? (
                      <motion.div
                        key={it.post.id}
                        layoutId={it.post.id}
                        layout
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className={`post-chip ${it.post.status}`}
                        onPointerDown={(e) => (it.post!.status === 'draft' || it.post!.status === 'scheduled') && startDrag(e, it.post!.id, it.post!.title || it.post!.caption)}
                        whileHover={{ scale: 1.02 }}
                        style={{ opacity: dragId === it.post.id ? 0.35 : 1, touchAction: 'none' }}
                      >
                        <div className="row" style={{ gap: 6 }}>
                          <span className="time grow">{hm(it.post.at)}</span>
                          <span className={`badge ${it.post.pendingRequestId ? 'pending' : it.post.status}`} style={{ fontSize: 10, padding: '0 6px' }}>
                            {it.post.pendingRequestId ? 'approval' : it.post.status}
                          </span>
                        </div>
                        <div className="cap">{(it.post.title || it.post.caption) || 'Untitled'}</div>
                        <div className="muted" style={{ fontSize: 10.5, marginTop: 4 }}>
                          {it.post.providers.map((p) =>
                            p.url ? (
                              <a key={p.provider} href={p.url} target="_blank" rel="noreferrer" style={{ marginRight: 6 }}>
                                {p.provider} <ArrowUpRight size={12} className="ico" />
                              </a>
                            ) : (
                              <span key={p.provider} style={{ marginRight: 6 }}>
                                {p.provider}
                              </span>
                            ),
                          )}
                        </div>
                      </motion.div>
                    ) : (
                      <div
                        key={it.slot}
                        className={`slot ${over === it.slot ? 'over' : ''}`}
                        data-drop-slot={it.slot}
                      >
                        {hm(it.slot!)} · free slot
                      </div>
                    ),
                  )}
                </motion.div>
              );
            })}
          </div>
        </LayoutGroup>
      </div>
      <AnimatePresence>
        {ghost && (
          <motion.div
            className="post-chip"
            style={{ position: 'fixed', left: ghost.x + 12, top: ghost.y + 12, width: 180, pointerEvents: 'none', zIndex: 40, boxShadow: '0 18px 40px -10px rgba(124,108,255,0.7)' }}
            initial={{ scale: 0.8, opacity: 0, rotate: 0 }}
            animate={{ scale: 1.04, opacity: 1, rotate: -3 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          >
            <div className="cap">{ghost.label || 'Untitled'}</div>
            <div className="time">{over ? (view.freeSlots.includes(over) ? 'Move to ' + hm(over) : 'Drop to move to this day') : 'Drag to a day or a free slot'}</div>
          </motion.div>
        )}
      </AnimatePresence>
      {view.posts.length === 0 && drafts.length === 0 && (
        <p className="muted" style={{ marginTop: 18 }}>
          No posts this week. Create one in <Link href="/content">Content</Link>, then queue it here.
        </p>
      )}
    </>
  );
}

function SlotEditor({ posting, onSaved }: { posting: Posting; onSaved: () => void }) {
  const toast = useToast();
  const [tz, setTz] = useState(posting.timezone === 'UTC' ? Intl.DateTimeFormat().resolvedOptions().timeZone : posting.timezone);
  const [times, setTimes] = useState(() => DAYS.map((_, d) => posting.slots.filter((s) => s.day === d).map((s) => s.time).sort().join(', ')));

  async function save() {
    const slots = times.flatMap((line, day) =>
      line
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((time) => ({ day, time: time.length === 4 ? `0${time}` : time })),
    );
    try {
      await api('/calendar/posting', { method: 'PUT', body: { timezone: tz, slots } });
      toast('ok', `Saved ${slots.length} weekly slots`);
      onSaved();
    } catch (e) {
      toast('err', (e as Error).message);
    }
  }

  return (
    <motion.div className="card" style={{ marginTop: 16, overflow: 'hidden' }} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
      <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label style={{ minWidth: 240 }}>
          Timezone
          <input value={tz} onChange={(e) => setTz(e.target.value)} placeholder="Europe/Istanbul" />
        </label>
        <span className="muted grow" style={{ fontSize: 12 }}>
          Times per day, 24h, comma separated (e.g. 09:00, 18:30). Queue fills the next free one.
        </span>
      </div>
      <div className="grid slot-grid" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', marginTop: 12, gap: 8 }}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <label key={d}>
            {DAYS[d]}
            <input value={times[d]} onChange={(e) => setTimes((t) => t.map((x, i) => (i === d ? e.target.value : x)))} />
          </label>
        ))}
      </div>
      <button className="primary" style={{ marginTop: 12 }} onClick={save}>
        Save slots
      </button>
    </motion.div>
  );
}
