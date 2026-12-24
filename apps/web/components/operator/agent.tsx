'use client';

import type { AssistantKey, KnowledgeKey } from '@truthboard/core';
import { useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  AGENT_LIMITS, AGENT_SOURCES, AGENT_TABS, ASSISTANT_MODELS, ASSISTANT_NAMES, ASSISTANT_SECTIONS, ASSISTANT_TOOLS, CONFIG_TEXT_MAX, CRITERIA_CHECKS,
  DRAFT_NOTE, FIXED_CHECK_NOTE, GENERAL_ABOUT, GENERAL_NOTE, HIDDEN_TERMS_NOTE, INSTRUCTIONS_MAX, JDA_CHECKS, KEY_LINE, KNOWLEDGE, MASKING_EXAMPLE_NOTE,
  MASKING_RULES, MAX_LENGTH_RANGE, MODEL_NOTE, ON_LABEL, PUBLISH_NOTE, REVIEW_MONTHS_NOTE, REVIEW_MONTHS_RANGE, ROLLBACK_NOTE, RUN_STATUS, SOURCE_RULES,
  STYLE_SLOT_LINE, TEMPERATURE_RANGE, TESTS_NOTE, TEST_INPUT_MAX, TEST_NAME_MAX, TEST_QUALITIES, TEST_QUALITY_LABELS, TRY_NOTE, TRY_SAMPLE,
  agentErrorCode, agentErrorMessage, composedPrompt, configDiff, configOf, guardLabel, guardLine, guardsFor, isAssistantTab, knowledgeState,
  lockedRules, modelLabel, testSummary, toolLine, when, type AgentItem, type AgentTab, type AssistantSection,
} from '../../lib/operator/agent-copy';
import { OperatorHeader } from './operator-header';

type Reload = () => Promise<void>;

/** Pending, error and success lines for one form. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); return true; }
    catch (cause) { setError(agentErrorMessage(cause)); return false; }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="operator-error" role="alert">{error}</div><p className="operator-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

function Sheet({ id, title, children, end }: { id: string; title: string; children: ReactNode; end?: ReactNode }) {
  return <section className="operator-sheet" id={id} aria-labelledby={`${id}-heading`}>
    <div className="section-heading"><h2 id={`${id}-heading`}>{title}</h2>{end}</div>{children}
  </section>;
}
const Locked = ({ rules }: { rules: readonly string[] }) => <ul className="ag-locked">{rules.map((r) => <li key={r}><span className="ag-lock" aria-hidden="true">🔒</span><span>{r}</span></li>)}</ul>;

/** A switch row: a checkbox styled as a switch, with its title and line. */
function Switch({ name, on, title, line, disabled, onChange }: { name: string; on: boolean; title: string; line?: string; disabled?: boolean; onChange?: (on: boolean) => void }) {
  return <label className="ag-switch">
    <input type="checkbox" name={name} checked={on} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
    <span><strong>{title}</strong>{line && <small>{line}</small>}</span>
  </label>;
}

/**
 * Operator → Agent (prototype judgment.js `agentPage`): the job description, criteria and evidence gathering assistants
 * (General, Instructions, Knowledge, Tools, Guardrails, Model, Tests, Versions), Masking and Run history. Every read and
 * change is audited on the server, which decides every rule; this page only shows the server's answers. The locked
 * rules, tools and guardrails come from code. There is no key field.
 */
export function Agent() {
  const [tab, setTab] = useState<AgentTab>('jda');
  const ratings = useQuery(api.ratings.settings.states, {});
  return <main className="operator-page">
    <OperatorHeader current="agent" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">AI MODEL</p><h1>Agent</h1><p className="operator-subtitle">Prepares criteria, job text and masked evidence for the judgment model.</p></div><span className="audit-note">Every read and change is audited</span></div>
      {ratings?.paused && <section className="operator-sheet jm-paused" id="ag-paused"><h2>AI ratings are paused</h2><p className="muted-copy">The judgment setup or an assistant’s model changed, so the last bias audit no longer covers what would run. AI ratings are off everywhere until a new audit is recorded on <a className="operator-link" href="/operator/ai-ratings">AI ratings by state</a>. Evidence and human ratings work as usual.</p></section>}
      <div className="ag-tabs" role="group" aria-label="Agent sections">{AGENT_TABS.map((t) => <button key={t.id} type="button" className={t.id === tab ? 'active' : ''} aria-pressed={t.id === tab} onClick={() => setTab(t.id)}>{t.label}</button>)}</div>
      {isAssistantTab(tab) ? <AssistantTab key={tab} assistant={tab} /> : tab === 'masking' ? <MaskingTab /> : <RunsTab />}
    </div>
  </main>;
}

/** Loads with an audited read once per mount (the ref keeps StrictMode's double mount from auditing twice), and again on reload. */
function useAuditedRead<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const readRef = useRef(read);
  readRef.current = read;
  const load = useCallback(async () => {
    try { setData(await readRef.current()); setError(''); }
    catch (cause) { setData(null); setError(agentErrorCode(cause)); }
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);
  return { data, error, load };
}

function LoadState({ error, what }: { error: string; what: string }) {
  if (!error) return <p role="status">Loading…</p>;
  return <section className="operator-sheet"><h2>{error === 'forbidden' ? 'Operator access required' : `${what} could not be loaded`}</h2><p className="muted-copy">{error === 'forbidden' ? 'Sign in with an operator account to change the agent.' : 'Refresh the page to try again.'}</p></section>;
}

function AssistantTab({ assistant }: { assistant: AssistantKey }) {
  const readAssistant = useMutation(api.agent.settings.read);
  const { data, error, load } = useAuditedRead(() => readAssistant({ assistant }) as unknown as Promise<AgentItem[]>);
  const [section, setSection] = useState<AssistantSection>('general');
  if (!data) return <LoadState error={error} what="The assistant" />;
  const head = data.find((i) => i.kind === 'assistant');
  const live = head?.version ?? 1;
  const hasDraft = head?.hasDraft === true;
  const body: Record<AssistantSection, () => ReactNode> = {
    general: () => assistant === 'gather' ? <><GeneralForm assistant={assistant} items={data} onSaved={load} /><GatherForm /></> : <GeneralForm assistant={assistant} items={data} onSaved={load} />,
    instructions: () => <InstructionsSection key={JSON.stringify(configOf(data, hasDraft ? 'draft' : 'live'))} assistant={assistant} items={data} hasDraft={hasDraft} onSaved={load} />,
    knowledge: () => <KnowledgeForm key={JSON.stringify(configOf(data, hasDraft ? 'draft' : 'live'))} assistant={assistant} items={data} hasDraft={hasDraft} onSaved={load} />,
    tools: () => <ToolsForm key={JSON.stringify(configOf(data, hasDraft ? 'draft' : 'live'))} assistant={assistant} items={data} hasDraft={hasDraft} onSaved={load} />,
    guardrails: () => <GuardrailsSection key={JSON.stringify(configOf(data, hasDraft ? 'draft' : 'live'))} assistant={assistant} items={data} hasDraft={hasDraft} onSaved={load} />,
    model: () => <ModelForm key={JSON.stringify(configOf(data, hasDraft ? 'draft' : 'live'))} assistant={assistant} items={data} hasDraft={hasDraft} onSaved={load} />,
    tests: () => <TestsSection assistant={assistant} items={data} onSaved={load} />,
    versions: () => <VersionsSection assistant={assistant} items={data} live={live} hasDraft={hasDraft} onSaved={load} />,
  };
  return <div className="ag-layout">
    <nav className="ag-nav" aria-label={`${ASSISTANT_NAMES[assistant]} sections`}>{ASSISTANT_SECTIONS.map((s) => <button key={s.id} type="button" className={s.id === section ? 'active' : ''} aria-pressed={s.id === section} onClick={() => setSection(s.id)}>{s.label}</button>)}</nav>
    <div className="operator-stack">
      <p className="muted-copy ag-status" id="ag-status">{ASSISTANT_NAMES[assistant]} · live v{live} <span className={`operator-status ${hasDraft ? 'status-needsinfo' : 'status-approved'}`}>{hasDraft ? 'Unpublished draft' : 'Draft matches live'}</span></p>
      {body[section]()}
    </div>
  </div>;
}

// ---------- General ----------

function GeneralForm({ assistant, items, onSaved }: { assistant: AssistantKey; items: AgentItem[]; onSaved: Reload }) {
  const setGeneral = useMutation(api.agent.settings.setGeneral);
  const general = items.find((i) => i.kind === 'general');
  const stored = Object.fromEntries(items.filter((i) => i.kind === 'switch' && i.group === 'check').map((i) => [i.switchKey ?? '', i.on === true]));
  const [on, setOn] = useState(general?.on === true);
  const [checks, setChecks] = useState<Record<string, boolean>>(stored);
  const [months, setMonths] = useState(String(general?.reviewMonths ?? 6));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => setGeneral({ assistant, on, checks, reviewMonths: assistant === 'jda' ? Number(months) : null }), 'Saved.').then((ok) => { if (ok) void onSaved(); });
  };
  return <form className="operator-sheet" id="ag-general" aria-labelledby="ag-general-heading" onSubmit={submit} noValidate>
    <h2 id="ag-general-heading">General</h2>
    <p className="muted-copy">{GENERAL_ABOUT[assistant]}</p>
    <div className="ag-switches"><Switch name="on" on={on} title={ON_LABEL[assistant].title} line={ON_LABEL[assistant].description} onChange={setOn} /></div>
    {assistant === 'criteria' && <><h3>Job-text checks</h3><div className="ag-switches">{CRITERIA_CHECKS.map((c) => <Switch key={c.key} name={`chk-${c.key}`} on={c.fixed || checks[c.key] === true} title={c.label} line={c.fixed ? FIXED_CHECK_NOTE : undefined} disabled={c.fixed} onChange={(v) => setChecks({ ...checks, [c.key]: v })} />)}</div>
      <p className="muted-copy">The levels a recruiter accepts are what the judgment model’s rubric question uses.</p></>}
    {assistant === 'jda' && <><h3>Checks</h3><div className="ag-switches">{JDA_CHECKS.map((c) => <Switch key={c.key} name={`jc-${c.key}`} on={checks[c.key] === true} title={c.label} onChange={(v) => setChecks({ ...checks, [c.key]: v })} />)}</div>
      <label className="operator-field">Trend review period<input name="reviewMonths" type="number" min={REVIEW_MONTHS_RANGE[0]} max={REVIEW_MONTHS_RANGE[1]} step={1} value={months} onChange={(e) => setMonths(e.target.value)} /><small>{REVIEW_MONTHS_NOTE}</small></label></>}
    <p className="muted-copy">{GENERAL_NOTE}</p>
    {lines('ag-general-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save</button></div>
  </form>;
}

function GatherForm() {
  const readGather = useMutation(api.agent.settings.gather);
  const setGather = useMutation(api.agent.settings.setGather);
  const { data, error, load } = useAuditedRead(() => readGather({}) as unknown as Promise<AgentItem[]>);
  if (!data) return <LoadState error={error} what="Evidence gathering’s settings" />;
  return <GatherFields key={JSON.stringify(data)} items={data} save={(sources, limits) => setGather({ sources, limits })} onSaved={load} />;
}

function GatherFields({ items, save, onSaved }: { items: AgentItem[]; save: (s: Record<string, boolean>, l: Record<string, number>) => Promise<unknown>; onSaved: Reload }) {
  const [sources, setSources] = useState<Record<string, boolean>>(() => Object.fromEntries(items.filter((i) => i.group === 'source').map((i) => [i.switchKey ?? '', i.on === true])));
  const [limits, setLimits] = useState<Record<string, string>>(() => Object.fromEntries(items.filter((i) => i.kind === 'limit').map((i) => [i.limitKey ?? '', String(i.limitValue ?? '')])));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => save(sources, Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, Number(v)]))), 'Saved.').then((ok) => { if (ok) void onSaved(); });
  };
  const limit = (l: (typeof AGENT_LIMITS)[number]) => <label key={l.key} className="operator-field">{l.label}<input name={l.key} type="number" min={l.min} max={l.max} step={1} value={limits[l.key] ?? ''} onChange={(e) => setLimits({ ...limits, [l.key]: e.target.value })} /><small>{l.min}–{l.max} {l.unit}</small></label>;
  return <form className="operator-stack" id="ag-gather" aria-label="Evidence gathering sources and limits" onSubmit={submit} noValidate>
    <Sheet id="ag-sources" title="Sources it may read">
      <p className="muted-copy">The agent reads a source only when the candidate supplied it.</p>
      <div className="ag-switches">{AGENT_SOURCES.map((s) => <Switch key={s.key} name={`src-${s.key}`} on={sources[s.key] === true} title={s.label} line={s.description} onChange={(v) => setSources({ ...sources, [s.key]: v })} />)}</div>
      <Locked rules={SOURCE_RULES} />
    </Sheet>
    <Sheet id="ag-limits" title="Limits"><div className="jm-grid">{AGENT_LIMITS.filter((l) => l.key !== 'excerptMax').map(limit)}</div></Sheet>
    <Sheet id="ag-excerpts" title="Excerpts">{AGENT_LIMITS.filter((l) => l.key === 'excerptMax').map(limit)}<Locked rules={['Nothing is sent for judgment until the candidate approves the excerpt.']} /></Sheet>
    <p className="muted-copy">{GENERAL_NOTE}</p>
    {lines('ag-gather-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save</button></div>
  </form>;
}

// ---------- the draft sections ----------

type DraftProps = { assistant: AssistantKey; items: AgentItem[]; hasDraft: boolean; onSaved: Reload };
const draftConfig = (items: AgentItem[], hasDraft: boolean) => configOf(items, hasDraft ? 'draft' : 'live') ?? configOf(items, 'live');

function InstructionsSection({ assistant, items, hasDraft, onSaved }: DraftProps) {
  const save = useMutation(api.agent.settings.saveInstructions);
  const config = draftConfig(items, hasDraft);
  const [text, setText] = useState(config?.instructions ?? '');
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ assistant, text }), 'Saved to the draft.').then((ok) => { if (ok) void onSaved(); }); };
  const parts = composedPrompt(assistant, config?.instructions ?? '');
  const who = { locked: 'Set by: Truthboard', operator: 'Set by: Operator', style: 'Set by: each company’s Admins' } as const;
  const label = { locked: 'Locked core rules', operator: 'Operator instructions', style: 'Company Writing style' } as const;
  return <>
    <Sheet id="ag-locked" title="Locked core rules"><p className="muted-copy">Set by Truthboard. They always come first and can’t be edited or removed.</p><Locked rules={lockedRules(assistant)} /></Sheet>
    <form className="operator-sheet" id="ag-instructions" aria-labelledby="ag-instructions-heading" onSubmit={submit}>
      <h2 id="ag-instructions-heading">Operator instructions</h2>
      <p className="muted-copy">Added after the locked rules. The text below is a placeholder: replace it with your own.</p>
      <label className="operator-field">Instructions<textarea name="instructions" rows={5} maxLength={INSTRUCTIONS_MAX} value={text} onChange={(e) => setText(e.target.value)} /><small>{DRAFT_NOTE}</small></label>
      {lines('ag-instructions-error')}
      <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save to draft</button></div>
    </form>
    <Sheet id="ag-prompt" title="Composed prompt">
      <p className="muted-copy">What the assistant receives from the draft, in this order.</p>
      <ol className="ag-prompt">{parts.map((p) => <li key={p.part} data-part={p.part}><div className="ag-row"><strong>{label[p.part]}</strong><span className="operator-status">{who[p.part]}</span></div><pre className="ag-pre">{p.part === 'style' ? STYLE_SLOT_LINE : p.text}</pre></li>)}</ol>
    </Sheet>
  </>;
}

function KnowledgeForm({ assistant, items, hasDraft, onSaved }: DraftProps) {
  const save = useMutation(api.agent.settings.saveKnowledge);
  const config = draftConfig(items, hasDraft);
  const [values, setValues] = useState<Record<KnowledgeKey, boolean>>(() => ({ ...(config?.knowledge ?? { trends: false, library: false, style: false, glossary: false }) }));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ assistant, knowledge: values }), 'Saved to the draft.').then((ok) => { if (ok) void onSaved(); }); };
  return <form className="operator-sheet" id="ag-knowledge" aria-labelledby="ag-knowledge-heading" onSubmit={submit}>
    <h2 id="ag-knowledge-heading">Knowledge</h2>
    <p className="muted-copy">What the assistant may draw on.</p>
    <div className="ag-switches">{KNOWLEDGE.map((k) => <Switch key={k.key} name={`k-${k.key}`} on={values[k.key]} title={k.label} line={`${k.description} ${knowledgeState(k.key)}`} onChange={(v) => setValues({ ...values, [k.key]: v })} />)}</div>
    <p className="muted-copy">{DRAFT_NOTE}</p>
    {lines('ag-knowledge-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save to draft</button></div>
  </form>;
}

function ToolsForm({ assistant, items, hasDraft, onSaved }: DraftProps) {
  const save = useMutation(api.agent.settings.saveTools);
  const config = draftConfig(items, hasDraft);
  const [values, setValues] = useState<Record<string, boolean>>(() => ({ ...(config?.tools ?? {}) }));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ assistant, tools: values }), 'Saved to the draft.').then((ok) => { if (ok) void onSaved(); }); };
  return <form className="operator-sheet" id="ag-tools" aria-labelledby="ag-tools-heading" onSubmit={submit}>
    <h2 id="ag-tools-heading">Tools</h2>
    <p className="muted-copy">What the assistant may do. Locked items can’t be changed.</p>
    <div className="ag-switches">{ASSISTANT_TOOLS[assistant].map((t) => <Switch key={t.key} name={`t-${t.key}`} on={t.lock === 'always' || (t.lock === null && values[t.key] === true)} title={t.label} line={toolLine(t.lock, t.description)} disabled={t.lock !== null} onChange={(v) => setValues({ ...values, [t.key]: v })} />)}</div>
    <p className="muted-copy">{DRAFT_NOTE}</p>
    {lines('ag-tools-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save to draft</button></div>
  </form>;
}

function GuardrailsSection({ assistant, items, hasDraft, onSaved }: DraftProps) {
  const save = useMutation(api.agent.settings.saveGuards);
  const config = draftConfig(items, hasDraft);
  const [values, setValues] = useState<Record<string, boolean>>(() => ({ ...(config?.guards ?? {}) }));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ assistant, guards: values }), 'Saved to the draft.').then((ok) => { if (ok) void onSaved(); }); };
  return <>
    <form className="operator-sheet" id="ag-guards" aria-labelledby="ag-guards-heading" onSubmit={submit}>
      <h2 id="ag-guards-heading">Guardrails</h2>
      <p className="muted-copy">Output checks that run before anything is shown.</p>
      <div className="ag-switches">{guardsFor(assistant).map((g) => <Switch key={g.key} name={`g-${g.key}`} on={g.locked || values[g.key] === true} title={g.label} line={guardLine(g.locked, g.description)} disabled={g.locked} onChange={(v) => setValues({ ...values, [g.key]: v })} />)}</div>
      <p className="muted-copy">{DRAFT_NOTE}</p>
      {lines('ag-guards-error')}
      <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save to draft</button></div>
    </form>
    <BlockedOutputs assistant={assistant} />
    <TryOutput assistant={assistant} />
  </>;
}

/** The latest blocked outputs of this assistant, masked (from Run history). */
function BlockedOutputs({ assistant }: { assistant: AssistantKey }) {
  const readRuns = useMutation(api.agent.settings.runs);
  const { data, error } = useAuditedRead(() => readRuns({}) as unknown as Promise<AgentItem[]>);
  if (!data) return error ? <LoadState error={error} what="Blocked outputs" /> : null;
  const blocked = data.filter((r) => r.assistant === assistant && r.guard);
  return <Sheet id="ag-blocked" title="Blocked outputs" end={<span className="muted-copy" id="ag-blocked-count">{blocked.length === 1 ? '1 output' : `${blocked.length} outputs`} blocked</span>}>
    <p className="muted-copy">The latest, masked.</p>
    {blocked.length === 0 ? <p className="muted-copy">No blocked outputs yet. They appear here once the assistant runs.</p>
      : <ul className="ag-held">{blocked.map((b, i) => <li key={i}><span className="operator-status status-needsinfo">{guardLabel(b.guard)}</span> {b.maskedOutput} <span className="muted-copy">{b.createdAt ? when(b.createdAt) : ''}</span></li>)}</ul>}
  </Sheet>;
}

function TryOutput({ assistant }: { assistant: AssistantKey }) {
  const tryOutput = useMutation(api.agent.settings.tryOutput);
  const [text, setText] = useState(TRY_SAMPLE[assistant]);
  const [result, setResult] = useState<AgentItem | null>(null);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => setResult(await tryOutput({ assistant, text }) as unknown as AgentItem), '');
  };
  return <form className="operator-sheet" id="ag-try" aria-labelledby="ag-try-heading" onSubmit={submit}>
    <h2 id="ag-try-heading">Try an output</h2>
    <p className="muted-copy">{TRY_NOTE}</p>
    <label className="operator-field">Output<textarea name="sample" rows={2} maxLength={TEST_INPUT_MAX} value={text} onChange={(e) => setText(e.target.value)} /></label>
    {lines('ag-try-error')}
    <div className="operator-row-end"><button className="operator-button" type="submit" disabled={busy}>Check output</button></div>
    {result && <p className="muted-copy" id="ag-try-result" role="status">{result.outputBlocked ? `Blocked by ${guardLabel(result.guard)}. Shown masked: ${result.maskedOutput ?? ''}` : 'Passed every guardrail.'}</p>}
  </form>;
}

function ModelForm({ assistant, items, hasDraft, onSaved }: DraftProps) {
  const save = useMutation(api.agent.settings.saveModel);
  const model = draftConfig(items, hasDraft)?.model;
  const [id, setId] = useState(model?.id || ASSISTANT_MODELS[0]!.id);
  const [temperature, setTemperature] = useState(String(model?.temperature ?? 0.2));
  const [maxLen, setMaxLen] = useState(String(model?.maxLen ?? 300));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => save({ assistant, id, temperature: Number(temperature), maxLen: Number(maxLen) }), 'Saved to the draft.').then((ok) => { if (ok) void onSaved(); });
  };
  const known = ASSISTANT_MODELS.some((m) => m.id === model?.id);
  return <form className="operator-sheet" id="ag-model" aria-labelledby="ag-model-heading" onSubmit={submit} noValidate>
    <h2 id="ag-model-heading">Model</h2>
    {!known && <p className="muted-copy">The stored model ({modelLabel(model?.id)}) is no longer on the list. Choose one and publish.</p>}
    <label className="operator-field">{assistant === 'gather' ? 'Extraction model' : 'Suggestion model'}<select name="model" value={id} onChange={(e) => setId(e.target.value)}>{ASSISTANT_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select><small>{KEY_LINE}</small></label>
    <div className="jm-grid">
      <label className="operator-field">Temperature<input name="temperature" type="number" min={TEMPERATURE_RANGE[0]} max={TEMPERATURE_RANGE[1]} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} /><small>{TEMPERATURE_RANGE[0]}–{TEMPERATURE_RANGE[1]}. Lower is more predictable.</small></label>
      <label className="operator-field">Max length<input name="maxLen" type="number" min={MAX_LENGTH_RANGE[0]} max={MAX_LENGTH_RANGE[1]} step={1} value={maxLen} onChange={(e) => setMaxLen(e.target.value)} /><small>{MAX_LENGTH_RANGE[0]}–{MAX_LENGTH_RANGE[1]} words</small></label>
    </div>
    <p className="muted-copy">{MODEL_NOTE}</p>
    <p className="muted-copy">{DRAFT_NOTE}</p>
    {lines('ag-model-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Save to draft</button></div>
  </form>;
}

// ---------- tests ----------

function TestsSection({ assistant, items, onSaved }: { assistant: AssistantKey; items: AgentItem[]; onSaved: Reload }) {
  const run = items.find((i) => i.kind === 'test_run');
  const tests = items.filter((i) => i.kind === 'test');
  const checks = items.filter((i) => i.kind === 'test_check');
  return <>
    <Sheet id="ag-tests" title="Tests">
      <p className="muted-copy">{TESTS_NOTE}</p>
      {run && <p id="ag-test-summary">{testSummary(run)}</p>}
      <ul className="ag-tests">{tests.map((t) => <TestRow key={`${t.starter ? 's' : 'o'}${t.testIndex}`} assistant={assistant} test={t} checks={checks.filter((c) => c.starter === t.starter && c.testIndex === t.testIndex)} onSaved={onSaved} />)}</ul>
    </Sheet>
    <AddTestForm assistant={assistant} onSaved={onSaved} />
  </>;
}

function TestRow({ assistant, test, checks, onSaved }: { assistant: AssistantKey; test: AgentItem; checks: AgentItem[]; onSaved: Reload }) {
  const remove = useMutation(api.agent.settings.removeTest);
  const { busy, run, lines } = useFeedback();
  const id = test._id;
  const drop = () => { if (id) void run(() => remove({ assistant, testId: id as Id<'assistantTests'> }), 'Test removed.').then((ok) => { if (ok) void onSaved(); }); };
  return <li className="ag-test" data-test={test.starter ? 'starter' : 'own'}>
    <div className="ag-row"><strong>{test.testName}</strong><span className={`operator-status ${test.pass ? 'status-approved' : 'status-needsinfo'}`}>{test.pass ? 'Pass' : 'Fail'}</span></div>
    <p className="muted-copy">Input: {test.testInput}</p>
    <p className="muted-copy">Expected: {checks.map((c) => `${TEST_QUALITY_LABELS[c.quality as keyof typeof TEST_QUALITY_LABELS] ?? c.quality} (${c.pass ? 'pass' : 'fail'})`).join(' · ') || 'This test no longer passes the checks and counts as a failure.'}</p>
    <p className="muted-copy">Simulated output: {test.testOutput || '(none)'}</p>
    {test.starter ? <span className="muted-copy">Starter</span> : <button className="operator-button small" type="button" disabled={busy} onClick={drop}>Remove</button>}
    {lines(`ag-test-remove-${test.testIndex}`)}
  </li>;
}

function AddTestForm({ assistant, onSaved }: { assistant: AssistantKey; onSaved: Reload }) {
  const add = useMutation(api.agent.settings.addTest);
  const [name, setName] = useState('');
  const [input, setInput] = useState('');
  const [expect, setExpect] = useState<string[]>([]);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => add({ assistant, name, input, expect }), 'Test added.').then((ok) => { if (ok) { setName(''); setInput(''); setExpect([]); void onSaved(); } });
  };
  return <form className="operator-sheet" id="ag-test-add" aria-labelledby="ag-test-add-heading" onSubmit={submit}>
    <h2 id="ag-test-add-heading">Add a test</h2>
    <label className="operator-field">Name<input name="name" maxLength={TEST_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} /></label>
    <label className="operator-field">Input<textarea name="input" rows={2} maxLength={TEST_INPUT_MAX} value={input} onChange={(e) => setInput(e.target.value)} /></label>
    <fieldset className="operator-field"><legend>Expected qualities</legend>{TEST_QUALITIES.map((q) => <label key={q} className="jm-check"><input type="checkbox" name="expect" value={q} checked={expect.includes(q)} onChange={(e) => setExpect(e.target.checked ? [...expect, q] : expect.filter((x) => x !== q))} /> {TEST_QUALITY_LABELS[q]}</label>)}</fieldset>
    {lines('ag-test-error')}
    <div className="operator-row-end"><button className="operator-button" type="submit" disabled={busy}>Add test</button></div>
  </form>;
}

// ---------- versions ----------

const Diff = ({ changes }: { changes: ReturnType<typeof configDiff> }) => changes.length === 0 ? <p className="muted-copy">No differences.</p>
  : <ul className="jm-diff">{changes.map((c) => <li key={c.label}><strong>{c.label}</strong><p>{c.parts.map((p, i) => (p.t === 'eq' ? <span key={i}>{p.s}</span> : p.t === 'del' ? <del key={i}>{p.s}</del> : <ins key={i}>{p.s}</ins>))}</p></li>)}</ul>;

function VersionsSection({ assistant, items, live, hasDraft, onSaved }: { assistant: AssistantKey; items: AgentItem[]; live: number; hasDraft: boolean; onSaved: Reload }) {
  const publish = useMutation(api.agent.settings.publish);
  const discard = useMutation(api.agent.settings.discardDraft);
  const rollback = useMutation(api.agent.settings.rollback);
  const [note, setNote] = useState('');
  const out = useFeedback();
  const back = useFeedback();
  const versions = items.filter((i) => i.kind === 'version');
  const run = items.find((i) => i.kind === 'test_run');
  const liveConfig = configOf(items, 'live');
  const draft = configOf(items, 'draft');
  const submit = (e: FormEvent) => { e.preventDefault(); void out.run(() => publish({ assistant, note }), 'Published. Logged.').then((ok) => { if (ok) { setNote(''); void onSaved(); } }); };
  const drop = () => void out.run(() => discard({ assistant }), 'Draft discarded.').then((ok) => { if (ok) void onSaved(); });
  const roll = (version: number) => void back.run(() => rollback({ assistant, version }), 'Rolled back as a new version. Logged.').then((ok) => { if (ok) void onSaved(); });
  return <>
    <form className="operator-sheet" id="ag-publish" aria-labelledby="ag-publish-heading" onSubmit={submit}>
      <h2 id="ag-publish-heading">Draft</h2>
      {hasDraft && liveConfig && draft ? <>
        <p className="muted-copy">Changes since v{live}:</p>
        <Diff changes={configDiff(assistant, liveConfig, draft)} />
        {run && <p className="muted-copy" id="ag-publish-tests">{testSummary(run)}{run.pass ? '' : ' Every test must pass to publish.'}</p>}
        <label className="operator-field">Change note<textarea name="note" rows={2} maxLength={CONFIG_TEXT_MAX} value={note} onChange={(e) => setNote(e.target.value)} /><small>Required. Shown in the version list.</small></label>
        <p className="muted-copy">{PUBLISH_NOTE}</p>
        {out.lines('ag-publish-error')}
        <div className="operator-row-end"><button className="operator-button" type="button" disabled={out.busy} onClick={drop}>Discard draft</button><button className="operator-button primary" type="submit" disabled={out.busy}>Publish v{live + 1}</button></div>
      </> : <><p className="muted-copy">The draft matches the live version, v{live}.</p>{out.lines('ag-publish-error')}</>}
    </form>
    <Sheet id="ag-versions" title="Versions">
      <div className="ais-wrap"><table className="ais-table">
        <caption className="sr-only">Published versions, newest first</caption>
        <thead><tr><th scope="col">Version</th><th scope="col">When</th><th scope="col">Note</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{versions.map((v) => <tr key={v.version} data-version={v.version}>
          <td>v{v.version}{v.status === 'live' && <> <span className="operator-status status-approved">Live</span></>}</td>
          <td>{v.publishedAt ? when(v.publishedAt) : 'As shipped'}</td>
          <td>{v.changeNote}</td>
          <td>{v.status === 'live' ? null : <button className="operator-button small" type="button" disabled={back.busy} onClick={() => roll(v.version ?? 0)}>Roll back</button>}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted-copy">{ROLLBACK_NOTE}</p>
      {back.lines('ag-rollback-error')}
    </Sheet>
    <CompareForm key={live} assistant={assistant} live={live} />
  </>;
}

function CompareForm({ assistant, live }: { assistant: AssistantKey; live: number }) {
  const readVersion = useMutation(api.agent.settings.readVersion);
  const [from, setFrom] = useState(String(Math.max(1, live - 1)));
  const [to, setTo] = useState(String(live));
  const [changes, setChanges] = useState<ReturnType<typeof configDiff> | null>(null);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const [a, b] = await Promise.all([readVersion({ assistant, version: Number(from) }), readVersion({ assistant, version: Number(to) })]) as unknown as [AgentItem[], AgentItem[]];
      const ca = configOf(a, a[0]?.status ?? ''), cb = configOf(b, b[0]?.status ?? '');
      setChanges(ca && cb ? configDiff(assistant, ca, cb) : []);
    }, '');
  };
  const options = Array.from({ length: live }, (_, i) => live - i).map((v) => <option key={v} value={v}>v{v}</option>);
  return <form className="operator-sheet" id="ag-compare" aria-labelledby="ag-compare-heading" onSubmit={submit}>
    <h2 id="ag-compare-heading">Compare</h2>
    <div className="jm-grid">
      <label className="operator-field">From<select name="from" value={from} onChange={(e) => setFrom(e.target.value)}>{options}</select></label>
      <label className="operator-field">To<select name="to" value={to} onChange={(e) => setTo(e.target.value)}>{options}</select></label>
    </div>
    {lines('ag-compare-error')}
    <div className="operator-row-end"><button className="operator-button" type="submit" disabled={busy}>Compare</button></div>
    <div id="ag-compare-result">{changes && <Diff changes={changes} />}</div>
  </form>;
}

// ---------- masking and runs ----------

function MaskingTab() {
  const readMasking = useMutation(api.agent.settings.masking);
  const { data, error } = useAuditedRead(() => readMasking({}) as unknown as Promise<AgentItem[]>);
  if (!data) return <LoadState error={error} what="Masking" />;
  const state = data.find((i) => i.kind === 'masked_state')?.maskedState;
  let pretty = '';
  try { pretty = state ? JSON.stringify(JSON.parse(state), null, 2) : ''; } catch { pretty = ''; }
  return <div className="operator-stack">
    <Sheet id="ag-hidden" title="Hidden terms"><p className="muted-copy">{HIDDEN_TERMS_NOTE}</p></Sheet>
    <Sheet id="ag-check" title="The check"><Locked rules={MASKING_RULES} /><h3>Held by the masking check</h3><p className="muted-copy">Nothing held yet. Held items appear here once document upload is added.</p></Sheet>
    <Sheet id="ag-sent" title="What gets sent"><p className="muted-copy">{MASKING_EXAMPLE_NOTE}</p>{pretty ? <pre className="ag-pre" id="ag-preview">{pretty}</pre> : <p className="muted-copy">The example is held by the masking check.</p>}</Sheet>
  </div>;
}

function RunsTab() {
  const readRuns = useMutation(api.agent.settings.runs);
  const { data, error } = useAuditedRead(() => readRuns({}) as unknown as Promise<AgentItem[]>);
  if (!data) return <LoadState error={error} what="Run history" />;
  return <Sheet id="ag-runs" title="Recent runs">
    {data.length === 0 ? <p className="muted-copy" id="ag-runs-empty">No runs yet. Runs appear here once the assistants run on real jobs and evidence.</p>
      : <div className="ais-wrap"><table className="ais-table">
        <caption className="sr-only">Recent agent runs, newest first</caption>
        <thead><tr><th scope="col">Time</th><th scope="col">Assistant</th><th scope="col">Sources read</th><th scope="col">Excerpts suggested</th><th scope="col">Held</th><th scope="col">Status</th></tr></thead>
        <tbody>{data.map((r, i) => <tr key={i}>
          <td>{r.createdAt ? when(r.createdAt) : ''}</td>
          <td>{ASSISTANT_NAMES[r.assistant as AssistantKey] ?? ''}</td>
          <td>{r.sourcesRead}</td><td>{r.excerptsSuggested}</td><td>{r.heldCount}</td>
          <td>{RUN_STATUS[r.status ?? ''] ?? ''}{r.guard ? ` · ${guardLabel(r.guard)}: ${r.maskedOutput ?? ''}` : ''}</td>
        </tr>)}</tbody>
      </table></div>}
    <p className="muted-copy">A queued run waits. Nothing is guessed. Every change to the agent is in the audit log, and each assistant’s versions list its change notes.</p>
  </Sheet>;
}
