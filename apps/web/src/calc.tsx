import {
  addEdge,
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/style.css';
import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CalcExample,
  CalcPreview,
  CalcValue,
  ExampleData,
  ExamplePerson,
  GraphGuard,
  GuardResult,
  NodeResult,
} from '@patpfm/api-contract';
import { api, money } from './api';
import { AdminNote } from './adminmark';
import { useData } from './usedata';

type Val = CalcValue;
type Res = NodeResult;
type BlockData = { type: string; params: Record<string, any> };
type BlockNode = Node<BlockData>;

export function show(v?: Val): string {
  if (!v) return '—';
  if (v.value === null) return 'No value';
  if (v.type === 'boolean') return v.value ? 'Yes ✅' : 'No ❌';
  if (v.type === 'money') return money(v.value as number);
  const n = Math.round((v.value as number) * 100) / 100;
  return v.type === 'percentage' ? `${n > 0 ? '+' : ''}${n}%` : String(n);
}
const KIND: Record<string, string> = { money: 'amount', number: 'number', percentage: 'percent', boolean: 'yes / no' };
/** How much bank data an example person has, in the order the editor offers it. */
const EXAMPLE_DATA: Record<ExampleData, string> = {
  two_years: 'two years of bank data',
  six_months: 'six months of bank data',
  two_months: 'two months of bank data',
  three_weeks: 'three weeks of bank data',
  none: 'no bank data yet',
};

const Ctx = createContext<{
  catalog: any;
  categories: any[];
  results: Record<string, Res>;
  output: string | null;
  readOnly: boolean;
  selfId?: string;
  outputs: { name: string; node: string }[];
  nameOutput: (id: string, name: string | null) => string | null;
  setParam: (id: string, name: string, value: unknown) => void;
  setOutput: (id: string) => void;
  remove: (id: string) => void;
  /** Shows the explanation of a block on the canvas after a moment, beside its title; `tipOff` takes it away. */
  tipOn: (block: PaletteBlock, at: HTMLElement) => void;
  tipOff: () => void;
}>(null as any);

/** Several choices in one parameter: a summary that opens a list to tick. Nothing ticked means all. */
function Multi({
  options,
  value,
  onChange,
  disabled,
  all,
}: {
  options: [string, string][];
  value: unknown;
  onChange: (v: string[] | undefined) => void;
  disabled: boolean;
  all: string;
}) {
  const chosen: string[] = Array.isArray(value) ? value : value ? [String(value)] : [];
  const name = (id: string) => (options.find(([v]) => v === id)?.[1] ?? '?').trim();
  const summary = !chosen.length
    ? all
    : chosen.length === 1
      ? name(chosen[0])
      : `${name(chosen[0])} + ${chosen.length - 1} more`;
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id];
    onChange(next.length ? next : undefined);
  };
  return (
    <details className="multi">
      <summary title={chosen.map(name).join(', ') || all}>{summary}</summary>
      <div className="multi-list nowheel">
        {chosen.length > 0 && !disabled && (
          <button type="button" className="link small" onClick={() => onChange(undefined)}>
            Clear: {all.toLowerCase()}
          </button>
        )}
        {options.map(([v, l]) => (
          <label key={v} style={{ paddingLeft: 4 + (l.length - l.trimStart().length) * 5 }}>
            <input type="checkbox" disabled={disabled} checked={chosen.includes(v)} onChange={() => toggle(v)} />
            {l.trim()}
          </label>
        ))}
      </div>
    </details>
  );
}

/** Turns what was typed into an output name: lower case, digits and underscores. */
const fieldName = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'n$1')
    .slice(0, 30);

/** The name under which a block's value is offered to other calculations and to widgets. */
function OutputName({ id }: { id: string }) {
  const x = useContext(Ctx);
  const current = x.outputs.find((o) => o.node === id)?.name ?? null;
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState('');
  if (x.readOnly && !current) return null;
  const done = (text: string) => {
    const name = fieldName(text);
    const err = x.nameOutput(id, name || null);
    setProblem(err ?? '');
    if (!err) setEditing(false);
  };
  if (editing)
    return (
      <div className="block-out nodrag">
        <input
          autoFocus
          defaultValue={current ?? ''}
          placeholder="name, e.g. spent"
          aria-label="Output name"
          onBlur={(e) => done(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setProblem('');
              setEditing(false);
            }
          }}
        />
        {problem && <span className="block-err">{problem}</span>}
      </div>
    );
  return (
    <div className="block-out nodrag">
      {current ? (
        <button
          className="chip out"
          disabled={x.readOnly}
          title="A named output: other calculations and widgets can use this value. Click to rename; empty the name to remove it."
          onClick={() => setEditing(true)}
        >
          ⇢ {current}
        </button>
      ) : (
        <button
          className="link small"
          title="Give this value a name, so other calculations and widgets can use it next to the result"
          onClick={() => setEditing(true)}
        >
          + Name this output
        </button>
      )}
    </div>
  );
}

/** Settings a block works out with its default when they are not set, as *Usual spending per day* in older calculations. */
const UNSET_IS_DEFAULT = new Set(['months_back', 'measure', 'spending_kind', 'scope']);

function Block({ id, data }: { id: string; data: BlockData }) {
  const x = useContext(Ctx);
  const def = x.catalog.blocks.find((b: any) => b.type === data.type);
  const r = x.results[id];
  if (!def) return <div className="block">Unknown block</div>;
  const calc =
    data.type === 'calculation' ? x.catalog.calculations.find((c: any) => c.id === data.params.calculation) : null;
  const options = (p: any): [string, string][] => {
    const o = {
      period: x.catalog.periods,
      window: x.catalog.windows,
      op: x.catalog.operators,
      unit: x.catalog.units,
      scope: x.catalog.scopes,
      necessity: x.catalog.necessities,
      cover_outcome: x.catalog.coverOutcomes,
      round_step: x.catalog.roundSteps,
      months_back: x.catalog.monthsBack,
      measure: x.catalog.measures,
      spending_kind: x.catalog.spendingKinds,
      calendar: x.catalog.calendar,
      preference: x.catalog.preferences,
      income_fact: x.catalog.incomeFacts,
    }[p.kind as string];
    if (o) return Object.entries(o) as [string, string][];
    if (p.kind === 'category')
      return x.categories
        .filter((c) => c.kind !== 'transfer')
        .map((c) => [c.id, `${'  '.repeat(c.level - 1)}${c.icon} ${c.name}`]);
    if (p.kind === 'merchant') return (x.catalog.merchants ?? []).map((m: any) => [m.id, m.name]);
    if (p.kind === 'account') return (x.catalog.accounts ?? []).map((m: any) => [m.id, m.name]);
    if (p.kind === 'tag') return (x.catalog.tags ?? []).map((t: string) => [t, `#${t}`]);
    if (p.kind === 'goal') return (x.catalog.goals ?? []).map((g: any) => [g.id, `🎯 ${g.name}`]);
    return x.catalog.calculations.filter((c: any) => c.id !== x.selfId).map((c: any) => [c.id, c.name]);
  };
  // The explanation the palette shows, for the block as it is on the canvas.
  const tip: PaletteBlock = calc
    ? { type: def.type, label: calc.name, hint: `Uses the result of "${calc.name}" (${KIND[calc.type]}).`, params: [] }
    : def;
  return (
    <div
      className={`block g-${def.group.replace(/\W+/g, '-').toLowerCase()} ${x.output === id ? 'is-output' : ''} ${r?.error ? 'has-error' : ''}`}
    >
      <div className="block-head">
        <span
          data-block-title
          onPointerEnter={(e) =>
            // Beside the whole block, so its own settings stay in view.
            e.pointerType === 'mouse' && x.tipOn(tip, e.currentTarget.closest<HTMLElement>('.block') ?? e.currentTarget)
          }
          onPointerLeave={x.tipOff}
          onPointerDown={x.tipOff}
        >
          {calc ? calc.name : def.label}
        </span>
        {!x.readOnly && (
          <button className="nodrag block-x" title="Remove" onClick={() => x.remove(id)}>
            ×
          </button>
        )}
      </div>
      {def.inputs.map((i: any) => (
        <div className="block-in" key={i.port}>
          <Handle type="target" position={Position.Left} id={i.port} style={{ top: 'auto' }} />
          {i.label}
        </div>
      ))}
      {def.params
        .filter((p: any) => !(p.kind === 'calculation' && calc))
        .map((p: any) => (
          <label className="block-param nodrag" key={p.name}>
            {p.multiple ? (
              <Multi
                options={options(p)}
                value={data.params[p.name]}
                disabled={x.readOnly}
                all="All categories"
                onChange={(v) => x.setParam(id, p.name, v)}
              />
            ) : p.kind === 'number' ? (
              <input
                type="number"
                step="any"
                disabled={x.readOnly}
                value={data.params[p.name] ?? ''}
                onChange={(e) => x.setParam(id, p.name, e.target.value === '' ? '' : Number(e.target.value))}
              />
            ) : (
              <select
                disabled={x.readOnly}
                value={data.params[p.name] ?? (UNSET_IS_DEFAULT.has(p.kind) ? p.default : undefined) ?? ''}
                onChange={(e) => x.setParam(id, p.name, e.target.value || undefined)}
              >
                {(p.optional || (data.params[p.name] === undefined && !UNSET_IS_DEFAULT.has(p.kind))) && (
                  <option value="">
                    {p.kind === 'category'
                      ? 'All categories'
                      : p.kind === 'goal'
                        ? 'All goals / the nudged goal'
                        : `Choose ${p.label.toLowerCase()}…`}
                  </option>
                )}
                {options(p).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            )}
          </label>
        ))}
      {calc?.fields?.length > 0 && (
        <label className="block-param nodrag">
          <select
            disabled={x.readOnly}
            value={data.params.field ?? ''}
            onChange={(e) => x.setParam(id, 'field', e.target.value || undefined)}
            aria-label="Which output"
          >
            <option value="">Its result</option>
            {calc.fields.map((f: any) => (
              <option key={f.name} value={f.name}>
                ⇢ {f.name} ({KIND[f.type]})
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="block-foot">
        {r?.error ? <span className="block-err">{r.error}</span> : <b>{show(r?.value)}</b>}
        {x.output === id ? (
          <span className="chip on">Result</span>
        ) : (
          !x.readOnly && (
            <button className="nodrag chip" onClick={() => x.setOutput(id)}>
              Make result
            </button>
          )
        )}
      </div>
      {r?.value?.why && <p className="block-why">{r.value.why}</p>}
      <OutputName id={id} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { block: Block };

const toFlow = (g: any): { nodes: BlockNode[]; edges: Edge[] } => ({
  nodes: g.nodes.map((n: any) => ({
    id: n.id,
    type: 'block',
    position: { x: n.x ?? 0, y: n.y ?? 0 },
    data: { type: n.type, params: n.params ?? {} },
  })),
  edges: g.edges.map((e: any) => ({
    id: `${e.from}>${e.to}.${e.port}`,
    source: e.from,
    target: e.to,
    targetHandle: e.port,
  })),
});
const toGraph = (
  nodes: BlockNode[],
  edges: Edge[],
  output: string | null,
  withPositions = true,
  outputs: { name: string; node: string }[] = [],
  guard: GraphGuard | null = null,
) => ({
  ...(outputs.length ? { outputs: outputs.filter((o) => nodes.some((n) => n.id === o.node)) } : {}),
  ...(guard ? { guard } : {}),
  nodes: nodes.map((n) => ({
    id: n.id,
    type: n.data.type,
    params: n.data.params,
    ...(withPositions ? { x: Math.round(n.position.x), y: Math.round(n.position.y) } : {}),
  })),
  edges: edges.map((e) => ({ from: e.source, to: e.target, port: e.targetHandle })),
  output,
});

/** A block in the palette, as the catalog describes it. */
interface PaletteBlock {
  type: string;
  label: string;
  hint: string;
  how?: string;
  params: { kind: string }[];
}
/** Where the explanation of a palette block shows: beside the palette, or below the button where there is no room. */
interface BlockTip {
  block: PaletteBlock;
  left: number;
  top?: number;
  bottom?: number;
}
const TIP_WIDTH = 320;

/**
 * Beside what it explains: on the right, else on the left (a block on the right of the canvas), else
 * below it where neither side has room (a phone).
 */
function tipFor(block: PaletteBlock, at: HTMLElement): BlockTip {
  const r = at.getBoundingClientRect();
  const left =
    r.right + 12 + TIP_WIDTH <= innerWidth
      ? r.right + 12
      : r.left - 12 - TIP_WIDTH >= 0
        ? r.left - 12 - TIP_WIDTH
        : null;
  if (left === null)
    return { block, left: Math.max(8, Math.min(r.left, innerWidth - TIP_WIDTH - 8)), top: r.bottom + 6 };
  // Low on the screen it grows upwards, so it stays on screen.
  return r.top > innerHeight * 0.6 ? { block, left, bottom: innerHeight - r.bottom } : { block, left, top: r.top };
}
/** On the canvas the explanation waits a moment, so it does not pop up while you work on the blocks. */
const CANVAS_TIP_DELAY = 700;

function Editor({ id, dark }: { id: string; dark: boolean }) {
  const isNew = id === 'new';
  const [tip, setTip] = useState<BlockTip | null>(null);
  const tipTimer = useRef(0);
  const tipOff = useCallback(() => {
    clearTimeout(tipTimer.current);
    setTip(null);
  }, []);
  const tipOn = useCallback((block: PaletteBlock, at: HTMLElement) => {
    clearTimeout(tipTimer.current);
    tipTimer.current = window.setTimeout(() => at.isConnected && setTip(tipFor(block, at)), CANVAS_TIP_DELAY);
  }, []);
  useEffect(() => () => clearTimeout(tipTimer.current), []);
  const catalog = useData<any>('/calculations/catalog');
  const categories = useData<any[]>('/categories');
  const [meta, setMeta] = useState<{ name: string; description: string; system: boolean; usedBy: any[] }>({
    name: '',
    description: '',
    system: false,
    usedBy: [],
  });
  const [nodes, setNodes] = useState<BlockNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [output, setOutput] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<{ name: string; node: string }[]>([]);
  const [guard, setGuard] = useState<GraphGuard | null>(null);
  const [preview, setPreview] = useState<Partial<CalcPreview> & { result: Res; nodes: Record<string, Res> }>({
    result: {},
    nodes: {},
  });
  const [loaded, setLoaded] = useState(isNew);
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const flow = useReactFlow();
  const seq = useRef(0);
  const [savedAt, setSavedAt] = useState(0);
  // Whom the editor works it out for: your own data, or an example person made up for each try.
  const persons = useData<ExamplePerson[]>('/prototypes').data ?? [];
  const [example, setExample] = useState<CalcExample | null>(null);
  const [trying, setTrying] = useState(false);
  const asked = useRef(0);
  const inFlight = useRef<Promise<unknown> | null>(null);

  useEffect(() => {
    if (isNew) return;
    api(`/calculations/${id}`)
      .then((c) => {
        const f = toFlow(c.graph);
        setNodes(f.nodes);
        setEdges(f.edges);
        setOutput(c.graph.output);
        setOutputs(c.graph.outputs ?? []);
        setGuard(c.graph.guard ?? null);
        setMeta({ name: c.name, description: c.description ?? '', system: c.system, usedBy: c.usedBy });
        setLoaded(true);
        setTimeout(() => flow.fitView({ padding: 0.15, maxZoom: 1 }), 50);
      })
      .catch((e) => setMessage(e.message));
  }, [id]);

  // Only what changes the outcome triggers a new preview: moving blocks around does not.
  const logical = useMemo(
    () => JSON.stringify(toGraph(nodes, edges, output, false, outputs, guard)),
    [nodes, edges, output, outputs, guard],
  );
  const exampleKey = example ? `${example.person}:${example.data}` : '';
  useEffect(() => {
    if (!loaded) return;
    const mine = ++asked.current;
    const t = setTimeout(async () => {
      // One at a time: an example person is made up again for every try, which takes a moment.
      while (inFlight.current) await inFlight.current.catch(() => {});
      if (mine !== asked.current) return;
      setTrying(!!example);
      const p = api<CalcPreview>('/calculations/preview', {
        method: 'POST',
        body: { graph: JSON.parse(logical), id: isNew ? undefined : id, example: example ?? undefined },
      });
      inFlight.current = p;
      try {
        const r = await p;
        if (mine === asked.current) setPreview(r);
      } catch {
        // The next change tries again.
      } finally {
        inFlight.current = null;
        if (mine === asked.current) setTrying(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [logical, loaded, exampleKey]);
  const person = persons.find((p) => p.key === example?.person);

  const readOnly = meta.system;
  const touch = () => {
    setDirty(true);
    setMessage('');
  };
  const onNodesChange = useCallback<OnNodesChange<BlockNode>>((ch) => {
    setNodes((n) => ch.applyTo(n));
    if (ch.getByType('remove').length) setDirty(true);
  }, []);
  const onEdgesChange = useCallback<OnEdgesChange>((ch) => {
    setEdges((e) => ch.applyTo(e));
    if (ch.getByType('remove').length) setDirty(true);
  }, []);
  const onConnect = useCallback((c: Connection) => {
    if (c.source === c.target) return;
    // An input takes one connection: a new one replaces the old one.
    setEdges((e) =>
      addEdge(
        { ...c, id: `${c.source}>${c.target}.${c.targetHandle}` },
        e.filter((x) => !(x.target === c.target && x.targetHandle === c.targetHandle)),
      ),
    );
    touch();
  }, []);
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const def = catalog.data.blocks.find((b: any) => b.type === type);
    const defaults = Object.fromEntries(
      def.params.filter((p: any) => p.default !== undefined).map((p: any) => [p.name, p.default]),
    );
    const nid = `b${Date.now().toString(36)}${seq.current++}`;
    // New blocks land in a tidy grid inside the visible area, so they never cover each other.
    const el = document.querySelector('.canvas')!.getBoundingClientRect();
    const k = nodes.length;
    const at = flow.screenToFlowPosition({
      x: el.left + 40 + (k % 3) * 260 * flow.getZoom(),
      y: el.top + 30 + (Math.floor(k / 3) % 3) * 230 * flow.getZoom(),
    });
    setNodes((n) => [
      ...n,
      { id: nid, type: 'block', position: at, data: { type, params: { ...defaults, ...params } } },
    ]);
    if (!nodes.length) setOutput(nid);
    touch();
  };
  const ctx = {
    catalog: catalog.data,
    categories: categories.data ?? [],
    results: preview.nodes,
    output,
    readOnly,
    selfId: isNew ? undefined : id,
    outputs,
    // Names a block's value, renames it, or (with null) takes the name away. Returns what is wrong, if anything.
    nameOutput: (nid: string, name: string | null) => {
      if (name === 'result') return '"result" is the calculation itself';
      if (name && outputs.some((o) => o.name === name && o.node !== nid)) return `"${name}" is used already`;
      if (name && outputs.length >= 12 && !outputs.some((o) => o.node === nid)) return '12 named outputs at most';
      const rest = outputs.filter((o) => o.node !== nid);
      setOutputs(name ? [...rest, { name, node: nid }] : rest);
      touch();
      return null;
    },
    setParam: (nid: string, name: string, value: unknown) => {
      setNodes((ns) =>
        ns.map((n) => (n.id === nid ? { ...n, data: { ...n.data, params: { ...n.data.params, [name]: value } } } : n)),
      );
      touch();
    },
    setOutput: (nid: string) => {
      setOutput(nid);
      touch();
    },
    tipOn,
    tipOff,
    remove: (nid: string) => {
      tipOff();
      setNodes((n) => n.filter((x) => x.id !== nid));
      setEdges((e) => e.filter((x) => x.source !== nid && x.target !== nid));
      if (output === nid) setOutput(null);
      setOutputs((o) => o.filter((x) => x.node !== nid));
      touch();
    },
  };
  const save = () => {
    const body = {
      name: meta.name,
      description: meta.description || null,
      graph: toGraph(nodes, edges, output, true, outputs, guard),
    };
    (isNew ? api('/calculations', { method: 'POST', body }) : api(`/calculations/${id}`, { method: 'PUT', body }))
      .then((r) => {
        setDirty(false);
        setMessage('Saved ✓');
        setSavedAt(Date.now());
        if (isNew) location.hash = `calculations/${r.id}`;
      })
      .catch((e) => setMessage(e.message));
  };
  const duplicate = () => {
    sessionStorage.setItem(
      'calc-draft',
      JSON.stringify({
        name: `${meta.name} (my version)`,
        description: meta.description,
        graph: toGraph(nodes, edges, output, true, outputs, guard),
      }),
    );
    location.hash = 'calculations/new';
  };
  const del = () =>
    confirm(`Delete "${meta.name}"?`) &&
    api(`/calculations/${id}`, { method: 'DELETE' })
      .then(() => (location.hash = 'calculations'))
      .catch((e) => setMessage(e.message));
  useEffect(() => {
    const draft = isNew && sessionStorage.getItem('calc-draft');
    if (!draft) return;
    sessionStorage.removeItem('calc-draft');
    const d = JSON.parse(draft),
      f = toFlow(d.graph);
    setNodes(f.nodes);
    setEdges(f.edges);
    setOutput(d.graph.output);
    setOutputs(d.graph.outputs ?? []);
    setGuard(d.graph.guard ?? null);
    setMeta({ name: d.name, description: d.description, system: false, usedBy: [] });
    setDirty(true);
    setTimeout(() => flow.fitView({ padding: 0.15, maxZoom: 1 }), 50);
  }, []);

  if (!catalog.data || !loaded) return <p className={message ? 'error' : 'muted'}>{message || 'Loading…'}</p>;
  const groups: string[] = [...new Set<string>(catalog.data.blocks.map((b: any) => b.group))].filter(
    (g) => g !== 'Calculations',
  );
  const others = catalog.data.calculations.filter((c: any) => c.id !== id);
  return (
    <Ctx.Provider value={ctx}>
      <div className="editor-bar">
        <a href="#calculations" className="back">
          ‹ Calculations
        </a>
        <input
          className="name"
          placeholder="Name your calculation"
          value={meta.name}
          disabled={readOnly}
          onChange={(e) => {
            setMeta({ ...meta, name: e.target.value });
            touch();
          }}
        />
        <input
          className="desc"
          placeholder="What does it tell you? (optional)"
          value={meta.description}
          disabled={readOnly}
          onChange={(e) => {
            setMeta({ ...meta, description: e.target.value });
            touch();
          }}
        />
        {message && <span className={message.startsWith('Saved') ? 'pos' : 'error'}>{message}</span>}
        {readOnly ? (
          <button className="primary" onClick={duplicate}>
            Make my own version
          </button>
        ) : (
          <>
            {!isNew && <button onClick={del}>Delete</button>}
            <button className="primary" disabled={!dirty || !meta.name.trim() || !preview.result.value} onClick={save}>
              Save
            </button>
          </>
        )}
      </div>
      <div className="editor">
        {!readOnly && (
          <aside className="palette" onScroll={() => setTip(null)}>
            {groups.map((g) => (
              <div key={g}>
                <h4>{g}</h4>
                {catalog.data.blocks
                  .filter((b: any) => b.group === g)
                  .map((b: any) => (
                    <button
                      key={b.type}
                      className={`pal g-${g.replace(/\W+/g, '-').toLowerCase()}`}
                      aria-describedby={tip?.block.type === b.type ? 'block-tip' : undefined}
                      onMouseEnter={(e) => setTip(tipFor(b, e.currentTarget))}
                      onFocus={(e) => setTip(tipFor(b, e.currentTarget))}
                      onMouseLeave={() => setTip(null)}
                      onBlur={() => setTip(null)}
                      onClick={() => {
                        setTip(null);
                        add(b.type);
                      }}
                    >
                      {b.label}
                    </button>
                  ))}
              </div>
            ))}
            <div>
              <h4>Calculations</h4>
              {others.map((c: any) => (
                <button
                  key={c.id}
                  className="pal g-calculations"
                  title={`Use the result of "${c.name}" (${KIND[c.type]})`}
                  onClick={() => add('calculation', { calculation: c.id })}
                >
                  {c.name}
                  {c.system && <i> · built in</i>}
                </button>
              ))}
              {!others.length && <p className="muted small">Saved calculations show up here, ready to reuse.</p>}
            </div>
          </aside>
        )}
        {tip &&
          createPortal(
            <div
              id="block-tip"
              role="tooltip"
              className="block-tip"
              style={{ left: tip.left, top: tip.top, bottom: tip.bottom, width: TIP_WIDTH }}
            >
              <b>{tip.block.label}</b>
              <p>{tip.block.hint}</p>
              {tip.block.how && (
                <>
                  <small>How it is worked out</small>
                  <p>{tip.block.how}</p>
                </>
              )}
              {tip.block.params.some((p) => p.kind === 'period') && (
                <p className="muted">
                  No value, with the reason, when your bank data covers less than nine tenths of the period.
                </p>
              )}
            </div>,
            document.body,
          )}
        <div className={`canvas ${example ? 'on-example' : ''}`}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeDragStart={tipOff}
            onMoveStart={tipOff}
            nodesDraggable
            nodesConnectable={!readOnly}
            elementsSelectable
            deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
            forceColorMode={dark ? 'dark' : 'light'}
            defaultViewport={{ x: 0, y: 0, zoom: 1 }}
            minZoom={0.3}
            maxZoom={1.5}
            proOptions={{ hideAttribution: true }}
            defaultEdgeOptions={{ animated: true }}
          >
            <Background gap={20} />
            <Controls showInteractive={false} />
          </ReactFlow>
          {!nodes.length && (
            <div className="canvas-empty">
              <b>Start with a block from the left</b>
              <span>
                Pick some data, then connect it to math or logic blocks by dragging from the dot on the right of a block
                to a dot on the left of another.
              </span>
            </div>
          )}
          <div
            className={`result-bar ${preview.result.error ? 'bad' : ''} ${example ? 'on-example' : ''}`}
            aria-busy={trying}
          >
            <label className="try-on">
              <span>{readOnly ? 'Built-in calculation · result for' : 'Result for'}</span>
              <select
                aria-label="Try it on"
                title={person?.summary ?? 'Your own bank data'}
                value={example?.person ?? ''}
                onChange={(e) =>
                  setExample(e.target.value ? { person: e.target.value, data: example?.data ?? 'two_years' } : null)
                }
              >
                <option value="">your own data</option>
                <optgroup label="An example person">
                  {persons.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            {example && (
              <select
                aria-label="How much bank data the example person has"
                value={example.data}
                onChange={(e) => setExample({ ...example, data: e.target.value as ExampleData })}
              >
                {(Object.keys(EXAMPLE_DATA) as ExampleData[]).map((d) => (
                  <option key={d} value={d}>
                    with {EXAMPLE_DATA[d]}
                  </option>
                ))}
              </select>
            )}
            {preview.result.error ? <b>{preview.result.error}</b> : <b>{show(preview.result.value)}</b>}
            {preview.result.value && <i>{KIND[preview.result.value.type]}</i>}
            {preview.result.value?.why && (
              <small className="why" data-result-why>
                {preview.result.value.why}
              </small>
            )}
            {outputs.map((o) => (
              <span key={o.name} className="field" title={`Named output "${o.name}"`}>
                ⇢ {o.name} <b>{preview.fields?.[o.name]?.error ? '⚠' : show(preview.fields?.[o.name]?.value)}</b>
              </span>
            ))}
            {example && (
              <small className="example-note" role="status">
                {trying ? 'Making up the example person…' : 'Made up for this try: your own data is not used'}
              </small>
            )}
          </div>
        </div>
      </div>
      {(!readOnly || guard) && (
        <GuardPanel
          guard={guard}
          state={preview.guard}
          forExample={!!example}
          readOnly={readOnly}
          others={others}
          onChange={(g) => {
            setGuard(g);
            touch();
          }}
        />
      )}
      {meta.usedBy.length > 0 && <p className="muted small">Used by: {meta.usedBy.map((u) => u.name).join(', ')}</p>}
      {!isNew && (
        <CalcWidgets
          key={savedAt}
          id={id}
          name={meta.name}
          dirty={dirty}
          outputs={[
            { name: 'result', type: preview.result.value?.type },
            ...outputs.map((o) => ({ name: o.name, type: preview.fields?.[o.name]?.value?.type })),
          ]}
        />
      )}
    </Ctx.Provider>
  );
}

/**
 * What a calculation needs before its outcome counts (its guard), and what widgets and rules get when
 * that is not there yet: nothing, a sentence, or the outcome of another calculation.
 */
function GuardPanel({
  guard,
  state,
  forExample,
  readOnly,
  others,
  onChange,
}: {
  guard: GraphGuard | null;
  state?: GuardResult;
  /** The state is that of an example person, not of your own data. */
  forExample: boolean;
  readOnly: boolean;
  others: { id: string; name: string; type: string }[];
  onChange: (g: GraphGuard | null) => void;
}) {
  const g: GraphGuard = guard ?? { otherwise: 'nothing' };
  // Ticking nothing takes the guard away; the choice below is kept while something is ticked.
  const set = (change: Partial<GraphGuard>) => {
    const next = { ...g, ...change };
    for (const k of ['months', 'income', 'sentence', 'calculation'] as const)
      if (next[k] === undefined || next[k] === '' || next[k] === false) delete next[k];
    onChange(next.months || next.income ? next : null);
  };
  return (
    <section className="card calc-guard" data-calc-guard aria-label="What it needs">
      <h3>What it needs</h3>
      <p className="muted small">
        Before its outcome counts. Blocks without enough bank data already give no value, with the reason; here you say
        what this calculation needs as a whole, and what widgets and rules get until it is there.
      </p>
      <div className="calc-guard-needs">
        <label className="check">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={!!g.months}
            onChange={(e) => set({ months: e.target.checked ? 3 : undefined })}
          />
          At least
          <input
            type="number"
            min={1}
            max={24}
            className="months"
            aria-label="Full months of bank data"
            disabled={readOnly || !g.months}
            value={g.months ?? 3}
            onChange={(e) => set({ months: Math.max(1, Math.min(24, Number(e.target.value) || 1)) })}
          />
          full months of bank data
        </label>
        <label className="check">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={!!g.income}
            onChange={(e) => set({ income: e.target.checked || undefined })}
          />
          A regular income
        </label>
      </div>
      {guard && (
        <fieldset className="calc-guard-otherwise" disabled={readOnly}>
          <legend>Until then</legend>
          <label className="check">
            <input
              type="radio"
              name="guard-otherwise"
              checked={g.otherwise === 'nothing'}
              onChange={() => set({ otherwise: 'nothing', sentence: undefined, calculation: undefined })}
            />
            Show nothing: widgets stay away, rules do not fire
          </label>
          <label className="check">
            <input
              type="radio"
              name="guard-otherwise"
              checked={g.otherwise === 'sentence'}
              onChange={() => set({ otherwise: 'sentence', calculation: undefined })}
            />
            Show a sentence in its widgets
          </label>
          {g.otherwise === 'sentence' && (
            <input
              className="sentence"
              maxLength={160}
              placeholder={state?.why ?? 'Only 2 of 3 full months of bank data so far'}
              aria-label="The sentence"
              value={g.sentence ?? ''}
              onChange={(e) => set({ sentence: e.target.value })}
            />
          )}
          <label className="check">
            <input
              type="radio"
              name="guard-otherwise"
              checked={g.otherwise === 'calculation'}
              onChange={() => set({ otherwise: 'calculation', sentence: undefined })}
            />
            Use another calculation
          </label>
          {g.otherwise === 'calculation' && (
            <select
              aria-label="The calculation to use instead"
              value={g.calculation ?? ''}
              onChange={(e) => set({ calculation: e.target.value || undefined })}
            >
              <option value="">Choose…</option>
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({KIND[c.type]})
                </option>
              ))}
            </select>
          )}
        </fieldset>
      )}
      {guard && state && (
        <p className={`small ${state.met ? 'pos' : ''}`} data-guard-state role="status">
          {state.met
            ? forExample
              ? '✓ The example person has what it needs.'
              : '✓ It has what it needs today.'
            : `${forExample ? 'Not for the example person' : 'Not today'}: ${state.why}. ${
                state.otherwise === 'nothing'
                  ? 'Its widgets and rules wait.'
                  : state.otherwise === 'sentence'
                    ? 'Its widgets show the sentence.'
                    : 'Widgets and rules use the other calculation.'
              }`}
        </p>
      )}
    </section>
  );
}

const emptyWidget = {
  screen: 'home',
  title: '',
  body: '',
  visual: 'number',
  fields: {} as Record<string, string>,
  showWhen: '',
};

/** The widgets made from one calculation: where they show, which picture, and which output fills each part of it. */
function CalcWidgets({
  id,
  name,
  outputs,
  dirty,
}: {
  id: string;
  name: string;
  outputs: { name: string; type?: string }[];
  dirty: boolean;
}) {
  const { data, reload } = useData<any[]>(`/custom-widgets?calculation=${id}`);
  const opts = useData<any>('/custom-widgets/options').data;
  const [form, setForm] = useState<(typeof emptyWidget & { id?: string }) | null>(null);
  const [error, setError] = useState('');
  if (!data || !opts) return null;
  const numeric = outputs.filter((o) => o.type && o.type !== 'boolean'),
    yesNo = outputs.filter((o) => o.type === 'boolean');
  const label = (o: string) => (o === 'result' ? `Result (${name || 'this calculation'})` : `⇢ ${o}`);
  const slots: { slot: string; label: string }[] = form ? opts.visuals[form.visual].slots : [];
  const save = () => {
    if (!form) return;
    const body = {
      calculationId: id,
      screen: form.screen,
      title: form.title,
      body: form.body,
      visual: form.visual,
      showWhen: form.showWhen || null,
      fields: Object.fromEntries(slots.map((s) => [s.slot, form.fields[s.slot] ?? numeric[0]?.name ?? 'result'])),
    };
    (form.id
      ? api(`/custom-widgets/${form.id}`, { method: 'PUT', body })
      : api('/custom-widgets', { method: 'POST', body })
    )
      .then(() => {
        setForm(null);
        setError('');
        reload();
      })
      .catch((e) => setError(e.message));
  };
  return (
    <section className="card calc-widgets">
      <div className="row between">
        <div>
          <h2>Widgets</h2>
          <p className="muted small">
            Show this calculation as a card with a picture on one of your screens. Each part of the picture takes the
            result or a named output.
          </p>
        </div>
        {!form && (
          <button
            onClick={() => {
              setForm({ ...emptyWidget, title: name });
              setError('');
            }}
          >
            + Add a widget
          </button>
        )}
      </div>
      {data.map((w) => (
        <div className="row between pref" key={w.id}>
          <div>
            <b>{w.title}</b> <span className="tag">{opts.screens[w.screen]}</span>{' '}
            <span className="tag">{opts.visuals[w.visual]?.label}</span>
            <div className={`small ${w.problem ? 'error' : 'muted'}`}>
              {w.problem ??
                Object.entries(w.fields)
                  .map(([slot, f]) => `${slot}: ${f}`)
                  .join(' · ')}
              {!w.problem && w.showWhen ? ` · only while ${w.showWhen} is yes` : ''}
            </div>
          </div>
          <div className="row">
            <button
              onClick={() => {
                setForm({ ...emptyWidget, ...w, showWhen: w.showWhen ?? '' });
                setError('');
              }}
            >
              Change
            </button>
            <button onClick={() => api(`/custom-widgets/${w.id}`, { method: 'DELETE' }).then(reload)}>Remove</button>
          </div>
        </div>
      ))}
      {!data.length && !form && <p className="muted">No widgets yet.</p>}
      {form && (
        <div className="widget-form">
          {dirty && (
            <p className="muted small">
              Save the calculation first: a widget uses the saved version, so outputs you just named are not there yet.
            </p>
          )}
          <div className="fields">
            <label>
              Title
              <input value={form.title} maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </label>
            <label>
              Screen
              <select value={form.screen} onChange={(e) => setForm({ ...form, screen: e.target.value })}>
                {Object.entries(opts.screens).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v as string}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Picture
              <select value={form.visual} onChange={(e) => setForm({ ...form, visual: e.target.value })}>
                {Object.entries(opts.visuals).map(([k, v]: any) => (
                  <option key={k} value={k}>
                    {v.label}: {v.hint.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            {slots.map((s) => (
              <label key={s.slot}>
                {s.label}
                <select
                  value={form.fields[s.slot] ?? numeric[0]?.name ?? 'result'}
                  onChange={(e) => setForm({ ...form, fields: { ...form.fields, [s.slot]: e.target.value } })}
                >
                  {numeric.map((o) => (
                    <option key={o.name} value={o.name}>
                      {label(o.name)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Show
              <select value={form.showWhen} onChange={(e) => setForm({ ...form, showWhen: e.target.value })}>
                <option value="">Always</option>
                {yesNo.map((o) => (
                  <option key={o.name} value={o.name}>
                    Only while {label(o.name)} is yes
                  </option>
                ))}
              </select>
            </label>
            <label className="wide">
              Text{' '}
              <span className="muted small">
                (optional; quote an output with {'{{name}}'}, for example{' '}
                {outputs
                  .slice(0, 3)
                  .map((o) => `{{${o.name}}}`)
                  .join(' ')}
                )
              </span>
              <input value={form.body} maxLength={300} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            </label>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button className="primary" disabled={!form.title.trim()} onClick={save}>
              {form.id ? 'Save widget' : 'Add widget'}
            </button>
            <button onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

const SCREENS = [
  ['home.tiles', 'Home'],
  ['insights.tiles', 'Insights'],
  ['outlook.tiles', 'Outlook'],
];

export function Calculations({ sub, dark }: { sub?: string; dark: boolean }) {
  const { data, error, reload } = useData<any[]>('/calculations');
  // Pin a result to a screen, or take it off again.
  const pin = (c: any, slot: string) =>
    api(`/calculations/${c.id}/placements`, {
      method: 'PUT',
      body: { slots: c.slots.includes(slot) ? c.slots.filter((s: string) => s !== slot) : [...c.slots, slot] },
    }).then(reload);
  if (sub)
    return (
      <ReactFlowProvider key={sub}>
        <Editor id={sub} dark={dark} />
      </ReactFlowProvider>
    );
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Calculations</h1>
          <p className="muted">Your own numbers, built from blocks. No formulas needed.</p>
        </div>
        <a className="button primary" href="#calculations/new">
          + New calculation
        </a>
      </div>
      <AdminNote />
      <div className="calc-grid">
        {data.map((c) => (
          <div key={c.id} className="card calc-card">
            <a href={`#calculations/${c.id}`}>
              <span className="chip">{c.system ? 'Built in' : 'Yours'}</span>
              <h2>{c.name}</h2>
              <div className={`hero small ${c.result.error ? 'error' : ''}`}>
                {c.result.error ? 'Needs fixing' : show(c.result.value)}
              </div>
              {c.result.value?.why && <p className="small why">{c.result.value.why}</p>}
              <p className="muted small">{c.description ?? `${c.blocks} blocks`}</p>
            </a>
            <div className="pins">
              <span className="muted small">Show on</span>
              {SCREENS.map(([slot, name]) => (
                <button
                  key={slot}
                  className={`chip pin ${c.slots.includes(slot) ? 'on' : ''}`}
                  aria-pressed={c.slots.includes(slot)}
                  onClick={() => pin(c, slot)}
                >
                  {c.slots.includes(slot) ? '✓ ' : ''}
                  {name}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
