'use client';

import { ANCHOR_LEVELS, QUESTION_KEYS, type QuestionKey } from '@truthboard/core';
import { useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  ANCHOR_TEXT_MAX, CONFIG_TEXT_MAX, EVALUATION_RULES, GROUP_TEXT, JUDGE_MAY, JUDGE_NEVER, KEY_LINE, LIMIT_RULES, PROVIDERS, PROVIDER_RULES,
  PROVIDER_UNAVAILABLE, PUBLISH_RULES, QUESTION_GROUPS, THRESHOLD_BOUNDS, THRESHOLD_RULES, USAGE_LIMIT_MAX, answerLabel, evaluationSummary,
  judgmentErrorCode, judgmentErrorMessage, providerName, setChanges,
} from '../../lib/operator/judgment-copy';
import { OperatorHeader } from './operator-header';

type Config = {
  provider: string | null; model: string | null; yesThreshold: number; noThreshold: number; dailyCap: number; monthlyBudget: number;
  version: number; hasDraft: boolean; updatedAt: number | null;
};
type Item = {
  kind: string; status?: string; version?: number; changeNote?: string | null; publishedAt?: number | null; passed?: number | null; total?: number | null;
  questionKey?: QuestionKey | null; questionText?: string; level?: number; anchorText?: string; _id?: Id<'evaluationCases'> | null; starter?: boolean;
  exampleInput?: string | null; expected?: string | null; result?: string | null; pass?: boolean; meetsTarget?: boolean; startersPassed?: number; startersTotal?: number;
};
type QuestionSet = { version: number; questions: Partial<Record<QuestionKey, string>>; anchors: string[] };

const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** One status of the question-set list (live or draft) as wording and anchors. */
function setOf(items: Item[], status: 'live' | 'draft'): QuestionSet | null {
  const qs = items.filter((i) => i.kind === 'question' && i.status === status);
  if (qs.length === 0) return null;
  const anchors = items.filter((i) => i.kind === 'anchor' && i.status === status).sort((a, b) => (a.level ?? 0) - (b.level ?? 0)).map((a) => a.anchorText ?? '');
  return { version: qs[0]!.version ?? 0, questions: Object.fromEntries(qs.map((q) => [q.questionKey, q.questionText ?? ''])), anchors };
}

/** Pending, error and success lines for one form. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); return true; }
    catch (cause) { setError(judgmentErrorMessage(cause)); return false; }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="operator-error" role="alert">{error}</div><p className="operator-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

const Rules = ({ rules }: { rules: readonly string[] }) => <ul className="ais-rules">{rules.map((r) => <li key={r}>{r}</li>)}</ul>;

/**
 * Operator → Judgment model (prototype judgment.js `judgmentPage`): the provider and pinned model, thresholds, usage
 * limits, what the model may judge, the question set (read-only live set, a draft, compare and publish) and the
 * synthetic evaluation set. Every read and change is audited on the server, which decides every rule; this page only
 * shows the server's answers. There is no key field and no free prompt.
 */
export function Judgment() {
  const readConfig = useMutation(api.judgment.settings.readConfig);
  const readQuestions = useMutation(api.judgment.settings.readQuestions);
  const readExamples = useMutation(api.judgment.settings.readExamples);
  const ratings = useQuery(api.ratings.settings.states, {});
  const [config, setConfig] = useState<Config | null>(null);
  const [questions, setQuestions] = useState<Item[] | null>(null);
  const [examples, setExamples] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const [c, q, e] = await Promise.all([readConfig({}), readQuestions({}), readExamples({})]);
      setConfig(c as unknown as Config); setQuestions(q as unknown as Item[]); setExamples(e as unknown as Item[]); setLoadError('');
    } catch (cause) { setConfig(null); setQuestions(null); setExamples(null); setLoadError(judgmentErrorCode(cause)); }
  }, [readConfig, readQuestions, readExamples]);
  // Each read is audited: load once, and again only after a change. The ref keeps StrictMode's double mount from
  // auditing a second read.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  return <main className="operator-page">
    <OperatorHeader current="judgment" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">AI MODEL</p><h1>Judgment model</h1><p className="operator-subtitle">The model that answers typed questions about masked evidence.</p></div><span className="audit-note">Every read and change is audited</span></div>
      {loadError ? <section className="operator-sheet"><h2>{loadError === 'forbidden' ? 'Operator access required' : 'The judgment model could not be loaded'}</h2><p className="muted-copy">{loadError === 'forbidden' ? 'Sign in with an operator account to change the judgment model.' : 'Refresh the page to try again.'}</p></section>
        : config && questions && examples ? <div className="operator-stack">
          {ratings?.paused && <section className="operator-sheet jm-paused" id="jm-paused"><h2>AI ratings are paused</h2><p className="muted-copy">The model, thresholds or question set changed, so the last bias audit no longer covers what would run. AI ratings are off everywhere until a new audit is recorded on <a className="operator-link" href="/operator/ai-ratings">AI ratings by state</a>. Evidence and human ratings work as usual.</p></section>}
          <ProviderSection config={config} onSaved={load} />
          <ThresholdSection config={config} onSaved={load} />
          <LimitsSection config={config} onSaved={load} />
          <ScopeSection />
          <QuestionsSection items={questions} onSaved={load} />
          <EvaluationSection items={examples} onSaved={load} />
        </div> : <p role="status">Loading…</p>}
    </div>
  </main>;
}

function Sheet({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="operator-sheet" id={id} aria-labelledby={`${id}-heading`}><h2 id={`${id}-heading`}>{title}</h2>{children}</section>;
}

function ProviderSection({ config, onSaved }: { config: Config; onSaved: () => Promise<void> }) {
  const setModel = useMutation(api.judgment.settings.setModel);
  const [note, setNote] = useState('');
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Only Jev's pinned model is available until JM2; the server refuses anything else and any non-change.
    void run(() => setModel({ provider: 'jev', model: 'jev-1.14.0', note }), 'Model changed. AI ratings are paused until a new bias audit.').then((ok) => {
      if (ok) { setNote(''); void onSaved(); }
    });
  };
  return <Sheet id="jm-provider" title="Provider and model">
    <dl className="jm-kv"><dt>Provider</dt><dd>{providerName(config.provider)}</dd><dt>Model</dt><dd>{config.model ?? 'Not on the current list'} <span className="operator-status">Pinned</span></dd><dt>Questions</dt><dd>Question set v{config.version}</dd>{config.updatedAt !== null && <><dt>Last changed</dt><dd>{when(config.updatedAt)}</dd></>}</dl>
    <div className="jm-provs">{PROVIDERS.map((p) => <article key={p.id} className="jm-prov" data-provider={p.id}>
      <h3>{p.name} {config.provider === p.id ? <span className="operator-status status-approved">In use</span> : !p.available && <span className="operator-status">Not available yet</span>}</h3>
      <dl className="jm-kv"><dt>Reads</dt><dd>{p.reads}</dd><dt>Batching</dt><dd>{p.batching}</dd><dt>Question types</dt><dd>{p.types}</dd></dl>
      {!p.available && <p className="muted-copy">{PROVIDER_UNAVAILABLE}</p>}
    </article>)}</div>
    <p className="muted-copy" id="jm-key">{KEY_LINE}</p>
    {config.model === null && <form onSubmit={submit} aria-label="Move to the current model">
      <p className="muted-copy">The stored model is no longer on the list. Move to {providerName('jev')}, jev-1.14.0.</p>
      <label className="operator-field">Note<textarea name="note" rows={2} maxLength={CONFIG_TEXT_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {lines('jm-provider-error')}
      <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Change model</button></div>
    </form>}
    <Rules rules={PROVIDER_RULES} />
  </Sheet>;
}

function ThresholdSection({ config, onSaved }: { config: Config; onSaved: () => Promise<void> }) {
  const setThresholds = useMutation(api.judgment.settings.setThresholds);
  const [yes, setYes] = useState(config.yesThreshold.toFixed(2));
  const [no, setNo] = useState(config.noThreshold.toFixed(2));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => setThresholds({ yes: Number(yes), no: Number(no) }), 'Thresholds saved. AI ratings are paused until a new bias audit.').then((ok) => { if (ok) void onSaved(); });
  };
  return <form className="operator-sheet" id="jm-thresholds" aria-labelledby="jm-thresholds-heading" onSubmit={submit} noValidate>
    <h2 id="jm-thresholds-heading">Decision thresholds</h2>
    <div className="jm-grid">
      <label className="operator-field">Yes above<input name="yes" type="number" step="0.01" min={THRESHOLD_BOUNDS.yes[0]} max={THRESHOLD_BOUNDS.yes[1]} value={yes} onChange={(e) => setYes(e.target.value)} /></label>
      <label className="operator-field">No below<input name="no" type="number" step="0.01" min={THRESHOLD_BOUNDS.no[0]} max={THRESHOLD_BOUNDS.no[1]} value={no} onChange={(e) => setNo(e.target.value)} /></label>
    </div>
    <Rules rules={THRESHOLD_RULES} />
    {lines('jm-thresholds-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save thresholds</button></div>
  </form>;
}

function LimitsSection({ config, onSaved }: { config: Config; onSaved: () => Promise<void> }) {
  const setLimits = useMutation(api.judgment.settings.setLimits);
  const [cap, setCap] = useState(String(config.dailyCap));
  const [budget, setBudget] = useState(String(config.monthlyBudget));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => setLimits({ dailyCap: Number(cap), monthlyBudget: Number(budget) }), 'Usage limits saved.').then((ok) => { if (ok) void onSaved(); });
  };
  return <form className="operator-sheet" id="jm-limits" aria-labelledby="jm-limits-heading" onSubmit={submit} noValidate>
    <h2 id="jm-limits-heading">Usage limits</h2>
    <div className="jm-grid">
      <label className="operator-field">Daily request cap<input name="cap" type="number" step="1" min={1} max={USAGE_LIMIT_MAX} value={cap} onChange={(e) => setCap(e.target.value)} /></label>
      <label className="operator-field">Monthly spend cap (USD)<input name="budget" type="number" step="1" min={0} max={USAGE_LIMIT_MAX} value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
    </div>
    <Rules rules={LIMIT_RULES} />
    {lines('jm-limits-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save limits</button></div>
  </form>;
}

function ScopeSection() {
  return <Sheet id="jm-scope" title="What the model judges">
    <p className="muted-copy">The content, never the person. Applies to every provider; set in code.</p>
    <div className="jm-grid"><div><h3>May judge</h3><ul className="jm-list">{JUDGE_MAY.map((x) => <li key={x}>{x}</li>)}</ul></div><div><h3>Never judges or receives</h3><ul className="jm-list">{JUDGE_NEVER.map((x) => <li key={x}>{x}</li>)}</ul></div></div>
  </Sheet>;
}

function QuestionsSection({ items, onSaved }: { items: Item[]; onSaved: () => Promise<void> }) {
  const live = setOf(items, 'live');
  const draft = setOf(items, 'draft');
  const versions = items.filter((i) => i.kind === 'version');
  const startDraft = useMutation(api.judgment.settings.startDraft);
  const { busy, run, lines } = useFeedback();
  if (!live) return null;
  const start = () => void run(() => startDraft({}), 'Draft started.').then((ok) => { if (ok) void onSaved(); });
  return <>
    <Sheet id="jm-questions" title="Questions">
      <p className="muted-copy">Question set v{live.version}, read-only. There is no free prompt: only these typed questions. Each job’s own rubric anchors come from its requirements.</p>
      {QUESTION_GROUPS.map((g) => <div key={g.group}><h3>{GROUP_TEXT[g.group].title}</h3><p className="muted-copy">{GROUP_TEXT[g.group].about}</p>
        <ul className="jm-qs">{g.keys.map((k) => <li key={k} data-question={k}><code>{k}</code><span>{live.questions[k]}</span></li>)}</ul></div>)}
      <h3>Generic rubric anchors</h3><ol className="jm-qs" start={0}>{live.anchors.map((a, i) => <li key={i}>{a}</li>)}</ol>
      <h3>Versions</h3>
      <ul className="jm-qs" id="jm-versions">{versions.map((v) => <li key={v.version} data-version={v.version}><strong>v{v.version}</strong>{v.status === 'live' && <span className="operator-status status-approved">Live</span>} <span className="muted-copy">{v.publishedAt ? when(v.publishedAt) : 'As shipped'}{v.changeNote ? ` · ${v.changeNote}` : ''}{v.total ? ` · evaluation ${v.passed} of ${v.total}` : ''}</span></li>)}</ul>
      {!draft && <>{lines('jm-draft-start-error')}<div className="operator-row-end"><button className="operator-button" type="button" disabled={busy} onClick={start}>Draft a new version</button></div></>}
    </Sheet>
    {draft && <DraftForm key={JSON.stringify(draft)} live={live} draft={draft} onSaved={onSaved} />}
  </>;
}

function DraftForm({ live, draft, onSaved }: { live: QuestionSet; draft: QuestionSet; onSaved: () => Promise<void> }) {
  const saveDraft = useMutation(api.judgment.settings.saveDraft);
  const discardDraft = useMutation(api.judgment.settings.discardDraft);
  const publish = useMutation(api.judgment.settings.publish);
  const [wording, setWording] = useState<Record<string, string>>(() => Object.fromEntries(QUESTION_KEYS.map((k) => [k, draft.questions[k] ?? ''])));
  const [anchors, setAnchors] = useState<string[]>(() => Array.from({ length: ANCHOR_LEVELS }, (_, i) => draft.anchors[i] ?? ''));
  const [note, setNote] = useState('');
  const save = useFeedback();
  const out = useFeedback();
  const changes = setChanges(live, draft);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(() => saveDraft({ questions: wording, anchors }), 'Draft saved.').then((ok) => { if (ok) void onSaved(); });
  };
  const discard = () => void out.run(() => discardDraft({}), 'Draft discarded.').then((ok) => { if (ok) void onSaved(); });
  const submitPublish = (e: FormEvent) => {
    e.preventDefault();
    void out.run(() => publish({ note }), 'Published. AI ratings are paused until a new bias audit.').then((ok) => { if (ok) void onSaved(); });
  };
  return <>
    <form className="operator-sheet" id="jm-draft" aria-labelledby="jm-draft-heading" onSubmit={submit}>
      <h2 id="jm-draft-heading">Draft: question set v{draft.version}</h2>
      <p className="muted-copy">Copied from v{live.version}. Only the wording of the typed questions and the generic anchors can change.</p>
      {QUESTION_GROUPS.map((g) => <div key={g.group}><h3>{GROUP_TEXT[g.group].title}</h3>{g.keys.map((k) => <label key={k} className="operator-field"><code>{k}</code>
        <textarea name={`q-${k}`} rows={2} maxLength={CONFIG_TEXT_MAX} value={wording[k] ?? ''} onChange={(e) => setWording({ ...wording, [k]: e.target.value })} /></label>)}</div>)}
      <h3>Generic rubric anchors</h3>
      {anchors.map((a, i) => <label key={i} className="operator-field">Level {i}<textarea name={`anchor-${i}`} rows={1} maxLength={ANCHOR_TEXT_MAX} value={a} onChange={(e) => setAnchors(anchors.map((x, j) => (j === i ? e.target.value : x)))} /></label>)}
      {save.lines('jm-draft-error')}
      <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={save.busy}>Save draft</button></div>
    </form>
    <form className="operator-sheet" id="jm-publish" aria-labelledby="jm-publish-heading" onSubmit={submitPublish}>
      <h2 id="jm-publish-heading">Publish v{draft.version}</h2>
      <h3>Changes against v{live.version}</h3>
      {changes.length === 0 ? <p className="muted-copy">No differences.</p> : <ul className="jm-diff">{changes.map((c) => <li key={c.label}><strong>{c.label}</strong><p>{c.parts.map((p, i) => (p.t === 'eq' ? <span key={i}>{p.s}</span> : p.t === 'del' ? <del key={i}>{p.s}</del> : <ins key={i}>{p.s}</ins>))}</p></li>)}</ul>}
      <p className="muted-copy">Saved changes only. Struck words are in v{live.version}; underlined words are in the draft.</p>
      <label className="operator-field">Change note<textarea name="note" rows={2} maxLength={CONFIG_TEXT_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="muted-copy">{PUBLISH_RULES}</p>
      {out.lines('jm-publish-error')}
      <div className="operator-row-end"><button className="operator-button" type="button" disabled={out.busy} onClick={discard}>Discard draft</button><button className="operator-button primary" type="submit" disabled={out.busy}>Publish v{draft.version}</button></div>
    </form>
  </>;
}

function EvaluationSection({ items, onSaved }: { items: Item[]; onSaved: () => Promise<void> }) {
  const run = items.find((i) => i.kind === 'evaluation');
  const rows = items.filter((i) => i.kind === 'example');
  const [editing, setEditing] = useState<Item | null>(null);
  return <>
    <Sheet id="jm-evaluation" title="Evaluation set">
      <p className="muted-copy">{EVALUATION_RULES}</p>
      {run && <p id="jm-eval-summary">{evaluationSummary({ passed: run.passed ?? 0, total: run.total ?? 0, startersPassed: run.startersPassed ?? 0, startersTotal: run.startersTotal ?? 0, meetsTarget: run.meetsTarget === true, status: run.status ?? 'live' })}</p>}
      <div className="ais-wrap"><table className="ais-table jm-table">
        <caption className="sr-only">Evaluation examples</caption>
        <thead><tr><th scope="col">Question</th><th scope="col">Synthetic input</th><th scope="col">Expected</th><th scope="col">Simulated</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{rows.map((r, i) => <ExampleRow key={r._id ?? `starter-${i}`} row={r} onEdit={() => setEditing(r)} onSaved={onSaved} />)}</tbody>
      </table></div>
    </Sheet>
    <ExampleForm key={editing?._id ?? 'new'} editing={editing} onDone={() => setEditing(null)} onSaved={onSaved} />
  </>;
}

function ExampleRow({ row, onEdit, onSaved }: { row: Item; onEdit: () => void; onSaved: () => Promise<void> }) {
  const remove = useMutation(api.judgment.settings.removeExample);
  const { busy, run, lines } = useFeedback();
  const id = row._id;
  const drop = () => { if (id) void run(() => remove({ id }), 'Example removed.').then((ok) => { if (ok) void onSaved(); }); };
  return <tr data-example={row.starter ? 'starter' : 'own'}>
    <td><code>{row.questionKey ?? '—'}</code></td>
    <td className="jm-input">{row.exampleInput ?? 'This example no longer passes the checks and counts as a failure.'}</td>
    <td>{answerLabel(row.expected ?? null)}</td>
    <td>{answerLabel(row.result ?? null)} <span className={`operator-status ${row.pass ? 'status-approved' : 'status-needsinfo'}`}>{row.pass ? 'Pass' : 'Fail'}</span></td>
    <td>{row.starter ? <span className="muted-copy">Starter</span> : <><button className="operator-button small" type="button" onClick={onEdit}>Edit</button> <button className="operator-button small" type="button" disabled={busy} onClick={drop}>Remove</button></>}{lines(`jm-remove-${id ?? 'starter'}`)}</td>
  </tr>;
}

function ExampleForm({ editing, onDone, onSaved }: { editing: Item | null; onDone: () => void; onSaved: () => Promise<void> }) {
  const add = useMutation(api.judgment.settings.addExample);
  const edit = useMutation(api.judgment.settings.editExample);
  const [question, setQuestion] = useState<string>(editing?.questionKey ?? 'ageWording');
  const [input, setInput] = useState(editing?.exampleInput ?? '');
  const [expect, setExpect] = useState(editing?.expected ?? 'yes');
  const [synthetic, setSynthetic] = useState(false);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fields = { question, input, expect, synthetic };
    const id = editing?._id;
    void run(() => (id ? edit({ id, ...fields }) : add(fields)), 'Example saved.').then((ok) => {
      if (ok) { setInput(''); setSynthetic(false); onDone(); void onSaved(); }
    });
  };
  return <form className="operator-sheet" id="jm-example" aria-labelledby="jm-example-heading" onSubmit={submit}>
    <h2 id="jm-example-heading">{editing ? 'Edit example' : 'Add an example'}</h2>
    <label className="operator-field">Question<select name="question" value={question} onChange={(e) => setQuestion(e.target.value)}>{QUESTION_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
    <label className="operator-field">Synthetic input<textarea name="input" rows={2} maxLength={CONFIG_TEXT_MAX} value={input} onChange={(e) => setInput(e.target.value)} /></label>
    <label className="operator-field">Expected answer<select name="expect" value={expect} onChange={(e) => setExpect(e.target.value)}>{['yes', 'no', 'unsettled', '0', '1', '2', '3', '4'].map((x) => <option key={x} value={x}>{answerLabel(x)}</option>)}</select></label>
    <label className="jm-check"><input type="checkbox" name="synthetic" checked={synthetic} onChange={(e) => setSynthetic(e.target.checked)} /> This example is made up. It holds no real candidate data, name, link or email.</label>
    {lines('jm-example-error')}
    <div className="operator-row-end">{editing && <button className="operator-button" type="button" onClick={onDone}>Cancel</button>}<button className="operator-button primary" type="submit" disabled={busy}>{editing ? 'Save example' : 'Add example'}</button></div>
  </form>;
}
