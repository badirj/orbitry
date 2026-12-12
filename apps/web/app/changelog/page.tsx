'use client';

import { motion } from 'motion/react';
import { useEffect } from 'react';
import { Shell } from '@/components/Shell';
import { CHANGELOG, markChangesSeen } from '@/lib/changelog';

export default function ChangelogPage() {
  useEffect(() => markChangesSeen(), []);
  return (
    <Shell>
      {() => (
        <>
          <h1>What&apos;s new</h1>
          <p className="muted" style={{ marginTop: -6 }}>Everything that changed in Orbitry, newest first.</p>
          <div className="changelog">
            {CHANGELOG.map((c, i) => (
              <motion.article key={c.id} className="change" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                <div className="change-date">
                  {new Date(`${c.date}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                </div>
                <div className="card change-body">
                  <div className="row" style={{ gap: 10 }}>
                    <span className={`change-tag tag-${c.tag.toLowerCase()}`}>{c.tag}</span>
                    <h3 style={{ margin: 0 }}>{c.title}</h3>
                  </div>
                  <ul>
                    {c.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              </motion.article>
            ))}
          </div>
        </>
      )}
    </Shell>
  );
}
