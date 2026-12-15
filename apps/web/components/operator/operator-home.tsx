'use client';

import { useMutation } from 'convex/react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import { QUEUE, ageLabel, homeLead, openCountText } from '../../lib/workspace/system-copy';
import { WsIcon } from '../workspace/icon';
import { OperatorHeader } from './operator-header';

type Row = { queue: string; openCount: number; capped: boolean; ageDays: number | null };

/**
 * WS1: Operator Home (prototype system.js `opHomePage`), the operator's landing page. One row per queue the server
 * counts, with how many items are open and how long the oldest has waited. Counts only: no item details.
 */
export function OperatorHome() {
  const read = useMutation(api.workspace.shell.operatorHome);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  // The read is audited: once per visit. The ref keeps React's development double-mount from a second read.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    read({}).then((result) => setRows((Array.isArray(result) ? result : []).map((r) => ({ queue: r.queue, openCount: r.openCount, capped: r.capped === true, ageDays: r.ageDays }))), () => setFailed(true));
  }, [read]);
  const total = rows?.reduce((n, r) => n + r.openCount, 0) ?? 0;
  const capped = rows?.some((r) => r.capped) ?? false;
  return <main className="operator-page">
    <OperatorHeader current="home" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">OPERATOR</p><h1>Home</h1><p className="operator-subtitle">{rows ? homeLead(total, rows.length, capped) : ' '}</p></div><span className="audit-note">Every read is audited</span></div>
      {failed ? <section className="operator-sheet"><h2>Home could not be loaded</h2><p className="muted-copy">Refresh the page to try again.</p></section>
        : rows === null ? <p role="status">Loading…</p>
          : rows.length === 0 ? <section className="operator-sheet"><h2>No queues yet</h2><p className="muted-copy">This instance is run for one company, so it has no company review queue.</p></section>
            : <ul className="oh-list" aria-label="Queues">{rows.map((r) => {
              const q = QUEUE[r.queue];
              if (!q) return null;
              return <li key={r.queue}><a className="oh-row" href={q.href} data-queue={r.queue}><strong>{q.label}</strong><span className="oh-n"><b>{openCountText(r.openCount, r.capped)}</b> open</span><span className="oh-age">{r.openCount ? ageLabel(r.ageDays) : 'Nothing waiting'}</span><WsIcon name="arrow" className="oh-go" /></a></li>;
            })}</ul>}
    </div>
  </main>;
}
