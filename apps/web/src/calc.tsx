import { addEdge, Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type Edge, type Node, type OnEdgesChange, type OnNodesChange } from '@xyflow/react';
import '@xyflow/react/style.css';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, money } from './api';
import { useData } from './main';

type Val = { type: string; value: number | boolean | null };
type Res = { value?: Val; error?: string };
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

const Ctx = createContext<{
  catalog: any; categories: any[]; results: Record<string, Res>; output: string | null; readOnly: boolean; selfId?: string;
  setParam: (id: string, name: string, value: unknown) => void; setOutput: (id: string) => void; remove: (id: string) => void;
}>(null as any);

/** Several choices in one parameter: a summary that opens a list to tick. Nothing ticked means all. */
function Multi({ options, value, onChange, disabled, all }: { options: [string, string][]; value: unknown; onChange: (v: string[] | undefined) => void; disabled: boolean; all: string }) {
  const chosen: string[] = Array.isArray(value) ? value : value ? [String(value)] : [];
  const name = (id: string) => (options.find(([v]) => v === id)?.[1] ?? '?').trim();
  const summary = !chosen.length ? all : chosen.length === 1 ? name(chosen[0]) : `${name(chosen[0])} + ${chosen.length - 1} more`;
  const toggle = (id: string) => { const next = chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]; onChange(next.length ? next : undefined); };
  return (
    <details className="multi">
      <summary title={chosen.map(name).join(', ') || all}>{summary}</summary>
      <div className="multi-list nowheel">
        {chosen.length > 0 && !disabled && <button type="button" className="link small" onClick={() => onChange(undefined)}>Clear: {all.toLowerCase()}</button>}
        {options.map(([v, l]) => (
          <label key={v} style={{ paddingLeft: 4 + (l.length - l.trimStart().length) * 5 }}>
            <input type="checkbox" disabled={disabled} checked={chosen.includes(v)} onChange={() => toggle(v)} />{l.trim()}
          </label>
        ))}
      </div>
    </details>
  );
}

function Block({ id, data }: { id: string; data: BlockData }) {
  const x = useContext(Ctx);
  const def = x.catalog.blocks.find((b: any) => b.type === data.type);
  const r = x.results[id];
  if (!def) return <div className="block">Unknown block</div>;
  const calc = data.type === 'calculation' ? x.catalog.calculations.find((c: any) => c.id === data.params.calculation) : null;
  const options = (p: any): [string, string][] => {
    const o = { period: x.catalog.periods, window: x.catalog.windows, op: x.catalog.operators, unit: x.catalog.units, scope: x.catalog.scopes, necessity: x.catalog.necessities, calendar: x.catalog.calendar, preference: x.catalog.preferences, income_fact: x.catalog.incomeFacts }[p.kind as string];
    if (o) return Object.entries(o) as [string, string][];
    if (p.kind === 'category') return x.categories.filter((c) => c.kind !== 'transfer').map((c) => [c.id, `${'  '.repeat(c.level - 1)}${c.icon} ${c.name}`]);
    if (p.kind === 'merchant') return (x.catalog.merchants ?? []).map((m: any) => [m.id, m.name]);
    if (p.kind === 'account') return (x.catalog.accounts ?? []).map((m: any) => [m.id, m.name]);
    if (p.kind === 'tag') return (x.catalog.tags ?? []).map((t: string) => [t, `#${t}`]);
    if (p.kind === 'goal') return (x.catalog.goals ?? []).map((g: any) => [g.id, `🎯 ${g.name}`]);
    return x.catalog.calculations.filter((c: any) => c.id !== x.selfId).map((c: any) => [c.id, c.name]);
  };
  return (
    <div className={`block g-${def.group.replace(/\W+/g, '-').toLowerCase()} ${x.output === id ? 'is-output' : ''} ${r?.error ? 'has-error' : ''}`}>
      <div className="block-head">
        <span>{calc ? calc.name : def.label}</span>
        {!x.readOnly && <button className="nodrag block-x" title="Remove" onClick={() => x.remove(id)}>×</button>}
      </div>
      {def.inputs.map((i: any, n: number) => (
        <div className="block-in" key={i.port}>
          <Handle type="target" position={Position.Left} id={i.port} style={{ top: 'auto' }} />
          {i.label}
        </div>
      ))}
      {def.params.filter((p: any) => !(p.kind === 'calculation' && calc)).map((p: any) => (
        <label className="block-param nodrag" key={p.name}>
          {p.multiple
            ? <Multi options={options(p)} value={data.params[p.name]} disabled={x.readOnly} all="All categories" onChange={(v) => x.setParam(id, p.name, v)} />
            : p.kind === 'number'
            ? <input type="number" step="any" disabled={x.readOnly} value={data.params[p.name] ?? ''} onChange={(e) => x.setParam(id, p.name, e.target.value === '' ? '' : Number(e.target.value))} />
            : <select disabled={x.readOnly} value={data.params[p.name] ?? ''} onChange={(e) => x.setParam(id, p.name, e.target.value || undefined)}>
                {(p.optional || data.params[p.name] === undefined) && <option value="">{p.kind === 'category' ? 'All categories' : p.kind === 'goal' ? 'All goals / the nudged goal' : `Choose ${p.label.toLowerCase()}…`}</option>}
                {options(p).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>}
        </label>
      ))}
      <div className="block-foot">
        {r?.error ? <span className="block-err">{r.error}</span> : <b>{show(r?.value)}</b>}
        {x.output === id ? <span className="chip on">Result</span> : !x.readOnly && <button className="nodrag chip" onClick={() => x.setOutput(id)}>Make result</button>}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { block: Block };

const toFlow = (g: any): { nodes: BlockNode[]; edges: Edge[] } => ({
  nodes: g.nodes.map((n: any) => ({ id: n.id, type: 'block', position: { x: n.x ?? 0, y: n.y ?? 0 }, data: { type: n.type, params: n.params ?? {} } })),
  edges: g.edges.map((e: any) => ({ id: `${e.from}>${e.to}.${e.port}`, source: e.from, target: e.to, targetHandle: e.port })),
});
const toGraph = (nodes: BlockNode[], edges: Edge[], output: string | null, withPositions = true) => ({
  nodes: nodes.map((n) => ({ id: n.id, type: n.data.type, params: n.data.params, ...(withPositions ? { x: Math.round(n.position.x), y: Math.round(n.position.y) } : {}) })),
  edges: edges.map((e) => ({ from: e.source, to: e.target, port: e.targetHandle })),
  output,
});

function Editor({ id, dark }: { id: string; dark: boolean }) {
  const isNew = id === 'new';
  const catalog = useData<any>('/calculations/catalog');
  const categories = useData<any[]>('/categories');
  const [meta, setMeta] = useState<{ name: string; description: string; system: boolean; usedBy: any[] }>({ name: '', description: '', system: false, usedBy: [] });
  const [nodes, setNodes] = useState<BlockNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [output, setOutput] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ result: Res; nodes: Record<string, Res> }>({ result: {}, nodes: {} });
  const [loaded, setLoaded] = useState(isNew);
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const flow = useReactFlow();
  const seq = useRef(0);

  useEffect(() => {
    if (isNew) return;
    api(`/calculations/${id}`).then((c) => {
      const f = toFlow(c.graph);
      setNodes(f.nodes); setEdges(f.edges); setOutput(c.graph.output);
      setMeta({ name: c.name, description: c.description ?? '', system: c.system, usedBy: c.usedBy });
      setLoaded(true);
      setTimeout(() => flow.fitView({ padding: 0.15, maxZoom: 1 }), 50);
    }).catch((e) => setMessage(e.message));
  }, [id]);

  // Only what changes the outcome triggers a new preview: moving blocks around does not.
  const logical = useMemo(() => JSON.stringify(toGraph(nodes, edges, output, false)), [nodes, edges, output]);
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => api('/calculations/preview', { method: 'POST', body: { graph: JSON.parse(logical), id: isNew ? undefined : id } }).then(setPreview).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [logical, loaded]);

  const readOnly = meta.system;
  const touch = () => { setDirty(true); setMessage(''); };
  const onNodesChange = useCallback<OnNodesChange<BlockNode>>((ch) => { setNodes((n) => ch.applyTo(n)); if (ch.getByType('remove').length) setDirty(true); }, []);
  const onEdgesChange = useCallback<OnEdgesChange>((ch) => { setEdges((e) => ch.applyTo(e)); if (ch.getByType('remove').length) setDirty(true); }, []);
  const onConnect = useCallback((c: Connection) => {
    if (c.source === c.target) return;
    // An input takes one connection: a new one replaces the old one.
    setEdges((e) => addEdge({ ...c, id: `${c.source}>${c.target}.${c.targetHandle}` }, e.filter((x) => !(x.target === c.target && x.targetHandle === c.targetHandle))));
    touch();
  }, []);
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const def = catalog.data.blocks.find((b: any) => b.type === type);
    const defaults = Object.fromEntries(def.params.filter((p: any) => p.default !== undefined).map((p: any) => [p.name, p.default]));
    const nid = `b${Date.now().toString(36)}${seq.current++}`;
    // New blocks land in a tidy grid inside the visible area, so they never cover each other.
    const el = document.querySelector('.canvas')!.getBoundingClientRect();
    const k = nodes.length;
    const at = flow.screenToFlowPosition({ x: el.left + 40 + (k % 3) * 260 * flow.getZoom(), y: el.top + 30 + (Math.floor(k / 3) % 3) * 230 * flow.getZoom() });
    setNodes((n) => [...n, { id: nid, type: 'block', position: at, data: { type, params: { ...defaults, ...params } } }]);
    if (!nodes.length) setOutput(nid);
    touch();
  };
  const ctx = {
    catalog: catalog.data, categories: categories.data ?? [], results: preview.nodes, output, readOnly, selfId: isNew ? undefined : id,
    setParam: (nid: string, name: string, value: unknown) => { setNodes((ns) => ns.map((n) => (n.id === nid ? { ...n, data: { ...n.data, params: { ...n.data.params, [name]: value } } } : n))); touch(); },
    setOutput: (nid: string) => { setOutput(nid); touch(); },
    remove: (nid: string) => { setNodes((n) => n.filter((x) => x.id !== nid)); setEdges((e) => e.filter((x) => x.source !== nid && x.target !== nid)); if (output === nid) setOutput(null); touch(); },
  };
  const save = () => {
    const body = { name: meta.name, description: meta.description || null, graph: toGraph(nodes, edges, output) };
    (isNew ? api('/calculations', { method: 'POST', body }) : api(`/calculations/${id}`, { method: 'PUT', body }))
      .then((r) => { setDirty(false); setMessage('Saved ✓'); if (isNew) location.hash = `calculations/${r.id}`; })
      .catch((e) => setMessage(e.message));
  };
  const duplicate = () => {
    sessionStorage.setItem('calc-draft', JSON.stringify({ name: `${meta.name} (my version)`, description: meta.description, graph: toGraph(nodes, edges, output) }));
    location.hash = 'calculations/new';
  };
  const del = () => confirm(`Delete "${meta.name}"?`) && api(`/calculations/${id}`, { method: 'DELETE' }).then(() => (location.hash = 'calculations')).catch((e) => setMessage(e.message));
  useEffect(() => {
    const draft = isNew && sessionStorage.getItem('calc-draft');
    if (!draft) return;
    sessionStorage.removeItem('calc-draft');
    const d = JSON.parse(draft), f = toFlow(d.graph);
    setNodes(f.nodes); setEdges(f.edges); setOutput(d.graph.output); setMeta({ name: d.name, description: d.description, system: false, usedBy: [] }); setDirty(true);
    setTimeout(() => flow.fitView({ padding: 0.15, maxZoom: 1 }), 50);
  }, []);

  if (!catalog.data || !loaded) return <p className={message ? 'error' : 'muted'}>{message || 'Loading…'}</p>;
  const groups: string[] = [...new Set<string>(catalog.data.blocks.map((b: any) => b.group))].filter((g) => g !== 'Calculations');
  const others = catalog.data.calculations.filter((c: any) => c.id !== id);
  return (
    <Ctx.Provider value={ctx}>
      <div className="editor-bar">
        <a href="#calculations" className="back">‹ Calculations</a>
        <input className="name" placeholder="Name your calculation" value={meta.name} disabled={readOnly} onChange={(e) => { setMeta({ ...meta, name: e.target.value }); touch(); }} />
        <input className="desc" placeholder="What does it tell you? (optional)" value={meta.description} disabled={readOnly} onChange={(e) => { setMeta({ ...meta, description: e.target.value }); touch(); }} />
        {message && <span className={message.startsWith('Saved') ? 'pos' : 'error'}>{message}</span>}
        {readOnly ? <button className="primary" onClick={duplicate}>Make my own version</button> : (
          <>
            {!isNew && <button onClick={del}>Delete</button>}
            <button className="primary" disabled={!dirty || !meta.name.trim() || !preview.result.value} onClick={save}>Save</button>
          </>
        )}
      </div>
      <div className="editor">
        {!readOnly && (
          <aside className="palette">
            {groups.map((g) => (
              <div key={g}>
                <h4>{g}</h4>
                {catalog.data.blocks.filter((b: any) => b.group === g).map((b: any) => (
                  <button key={b.type} className={`pal g-${g.replace(/\W+/g, '-').toLowerCase()}`} title={b.hint} onClick={() => add(b.type)}>{b.label}</button>
                ))}
              </div>
            ))}
            <div>
              <h4>Calculations</h4>
              {others.map((c: any) => <button key={c.id} className="pal g-calculations" title={`Use the result of "${c.name}" (${KIND[c.type]})`} onClick={() => add('calculation', { calculation: c.id })}>{c.name}{c.system && <i> · built in</i>}</button>)}
              {!others.length && <p className="muted small">Saved calculations show up here, ready to reuse.</p>}
            </div>
          </aside>
        )}
        <div className="canvas">
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
            nodesDraggable nodesConnectable={!readOnly} elementsSelectable deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
            forceColorMode={dark ? 'dark' : 'light'} defaultViewport={{ x: 0, y: 0, zoom: 1 }} minZoom={0.3} maxZoom={1.5} proOptions={{ hideAttribution: true }} defaultEdgeOptions={{ animated: true }}>
            <Background gap={20} />
            <Controls showInteractive={false} />
          </ReactFlow>
          {!nodes.length && <div className="canvas-empty"><b>Start with a block from the left</b><span>Pick some data, then connect it to math or logic blocks by dragging from the dot on the right of a block to a dot on the left of another.</span></div>}
          <div className={`result-bar ${preview.result.error ? 'bad' : ''}`}>
            <span>{readOnly ? 'Built-in calculation · result' : 'Result'}</span>
            {preview.result.error ? <b>{preview.result.error}</b> : <b>{show(preview.result.value)}</b>}
            {preview.result.value && <i>{KIND[preview.result.value.type]}</i>}
          </div>
        </div>
      </div>
      {meta.usedBy.length > 0 && <p className="muted small">Used by: {meta.usedBy.map((u) => u.name).join(', ')}</p>}
    </Ctx.Provider>
  );
}

const SCREENS = [['home.tiles', 'Home'], ['insights.tiles', 'Insights'], ['outlook.tiles', 'Outlook']];

export function Calculations({ sub, dark }: { sub?: string; dark: boolean }) {
  const { data, error, reload } = useData<any[]>('/calculations');
  // Pin a result to a screen, or take it off again.
  const pin = (c: any, slot: string) => api(`/calculations/${c.id}/placements`, { method: 'PUT', body: { slots: c.slots.includes(slot) ? c.slots.filter((s: string) => s !== slot) : [...c.slots, slot] } }).then(reload);
  if (sub) return <ReactFlowProvider key={sub}><Editor id={sub} dark={dark} /></ReactFlowProvider>;
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  return (
    <>
      <div className="page-head">
        <div><h1>Calculations</h1><p className="muted">Your own numbers, built from blocks. No formulas needed.</p></div>
        <a className="button primary" href="#calculations/new">+ New calculation</a>
      </div>
      <div className="calc-grid">
        {data.map((c) => (
          <div key={c.id} className="card calc-card">
            <a href={`#calculations/${c.id}`}>
              <span className="chip">{c.system ? 'Built in' : 'Yours'}</span>
              <h2>{c.name}</h2>
              <div className={`hero small ${c.result.error ? 'error' : ''}`}>{c.result.error ? 'Needs fixing' : show(c.result.value)}</div>
              <p className="muted small">{c.description ?? `${c.blocks} blocks`}</p>
            </a>
            <div className="pins"><span className="muted small">Show on</span>
              {SCREENS.map(([slot, name]) => <button key={slot} className={`chip pin ${c.slots.includes(slot) ? 'on' : ''}`} aria-pressed={c.slots.includes(slot)} onClick={() => pin(c, slot)}>{c.slots.includes(slot) ? '✓ ' : ''}{name}</button>)}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
