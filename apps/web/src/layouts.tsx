import { useEffect, useState } from 'react';
import type {
  ExperienceUser,
  Layout,
  LayoutChange,
  LayoutElement,
  LayoutsAnswer,
  LayoutView,
  PageInfo,
} from '@patpfm/api-contract';
import { api } from './api';
import { AdminNote } from './adminmark';
import { previewLayout } from './layout';
import { useAction, useData } from './usedata';

type Data = LayoutsAnswer;
type Group = Data['groups'][number];

/** Four bars, as many filled as the group shows: the same mark the user sees in Preferences. */
const Bars = ({ n }: { n: number }) => (
  <span className="level-bars" aria-hidden="true">
    {[0, 1, 2, 3].map((i) => (
      <i key={i} className={i <= n ? 'on' : ''} />
    ))}
  </span>
);

const move = <T,>(list: T[], from: number, to: number) => {
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
};

/** A row of a list that is put in order: with the arrows, or by dragging it onto another row. */
function Row({
  index,
  count,
  on,
  locked,
  onToggle,
  onMove,
  children,
}: {
  index: number;
  count: number;
  on: boolean;
  locked?: boolean;
  onToggle: () => void;
  onMove: (from: number, to: number) => void;
  children: React.ReactNode;
}) {
  return (
    <li
      className={`lay-row ${on ? '' : 'off'}`}
      draggable={on}
      onDragStart={(e) => e.dataTransfer.setData('text/plain', String(index))}
      onDragOver={(e) => on && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData('text/plain'));
        if (on && Number.isInteger(from)) onMove(from, index);
      }}
    >
      <span className="lay-grip" aria-hidden="true">
        {on ? '⋮⋮' : ''}
      </span>
      <input
        type="checkbox"
        checked={on}
        disabled={locked}
        onChange={onToggle}
        title={locked ? 'The page does not work without it' : undefined}
      />
      <div className="lay-what">{children}</div>
      {on && (
        <span className="lay-arrows">
          <button className="icon" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label="Up">
            ↑
          </button>
          <button
            className="icon"
            disabled={index === count - 1}
            onClick={() => onMove(index, index + 1)}
            aria-label="Down"
          >
            ↓
          </button>
        </span>
      )}
    </li>
  );
}

/** The page as boxes: what a user of this layout finds, in order and width. */
function Wireframe({ page, shown }: { page: PageInfo; shown: LayoutElement[] }) {
  return (
    <div className="lay-wire" data-wireframe aria-label={`${page.name} as this layout shows it`}>
      {shown.map((e) => {
        const d = page.elements.find((x) => x.id === e.id);
        return (
          <div key={e.id} className={`lay-box ${e.width}`}>
            <b>{d?.name ?? e.id}</b>
            {e.variant === 'simple' && <span className="tag">simple</span>}
          </div>
        );
      })}
      {!shown.length && <p className="muted small">Nothing on this page.</p>}
    </div>
  );
}

function Editor({
  view,
  pages,
  onSaved,
  onCopied,
}: {
  view: LayoutView;
  pages: PageInfo[];
  onSaved: () => void;
  onCopied: (id: string) => void;
}) {
  const [name, setName] = useState(view.name);
  const [description, setDescription] = useState(view.description);
  const [layout, setLayout] = useState<Layout>(view.layout);
  const [tab, setTab] = useState('menu');
  const [saved, setSaved] = useState(false);
  const act = useAction(onSaved);
  const locked = view.builtIn;
  const changed =
    name !== view.name || description !== view.description || JSON.stringify(layout) !== JSON.stringify(view.layout);
  const change = (next: Layout) => {
    setSaved(false);
    setLayout(next);
  };
  const body: LayoutChange = { name, description, ...layout };
  const save = async () => {
    if (await act.run(api(`/admin/layouts/${view.id}`, { method: 'PUT', body }))) setSaved(true);
  };
  const copy = async () => {
    const copyName = prompt('Name of the new layout', locked ? `${view.name} (changed)` : `${view.name} (copy)`);
    if (!copyName) return;
    await act.run(
      api<{ id: string }>('/admin/layouts', { method: 'POST', body: { name: copyName, copyOf: view.id } }).then((r) =>
        onCopied(r.id),
      ),
    );
  };
  const remove = () =>
    confirm(
      `Remove the layout "${view.name}"?${view.users ? ` Its ${view.users} user(s) go back to the layout of their group.` : ''}`,
    ) && act.run(api(`/admin/layouts/${view.id}`, { method: 'DELETE' }));
  const tryIt = () => {
    previewLayout({ name, layout });
    location.hash = 'home';
  };

  const arranged = pages.filter((p) => p.elements.length);
  const page = arranged.find((p) => p.id === tab);
  const menuRows = [...layout.nav, ...pages.map((p) => p.id).filter((id) => !layout.nav.includes(id))];
  const shown = page ? (layout.pages[page.id] ?? []) : [];
  const rows = page
    ? [...shown.map((e) => e.id), ...page.elements.map((e) => e.id).filter((id) => !shown.some((e) => e.id === id))]
    : [];
  const setShown = (next: LayoutElement[]) =>
    page && change({ ...layout, pages: { ...layout.pages, [page.id]: next } });
  const setElement = (id: string, part: Partial<LayoutElement>) =>
    setShown(shown.map((e) => (e.id === id ? { ...e, ...part } : e)));

  return (
    <div className="lay-editor" data-layout-editor>
      <div className="row form-row">
        <label className="grow">
          Name
          <input value={name} disabled={locked} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grow two">
          What it is for
          <input
            value={description}
            disabled={locked}
            maxLength={300}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>
      {locked && (
        <p className="muted small">
          This layout comes with the app and stays as it is.{' '}
          <button className="link" onClick={copy}>
            Make a copy
          </button>{' '}
          to change it, then give the copy to a group or a user.
        </p>
      )}
      <div className="seg lay-tabs" role="tablist">
        <button role="tab" className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}>
          Menu
        </button>
        {arranged.map((p) => (
          <button key={p.id} role="tab" className={tab === p.id ? 'on' : ''} onClick={() => setTab(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      <fieldset className="lay-cols" disabled={locked}>
        {tab === 'menu' ? (
          <>
            <div>
              <p className="muted small">
                The pages in the menu, in this order. A page that is not in the menu still opens from a link, such as a
                nudge or a card on Home.
              </p>
              <ul className="lay-list">
                {menuRows.map((id, i) => {
                  const p = pages.find((x) => x.id === id)!;
                  const on = layout.nav.includes(id);
                  return (
                    <Row
                      key={id}
                      index={i}
                      count={layout.nav.length}
                      on={on}
                      locked={id === 'home'}
                      onToggle={() =>
                        change({ ...layout, nav: on ? layout.nav.filter((x) => x !== id) : [...layout.nav, id] })
                      }
                      onMove={(from, to) => change({ ...layout, nav: move(layout.nav, from, to) })}
                    >
                      <b>{p.name}</b>
                      {p.needs && <span className="muted small"> · only for a user with {p.needs}</span>}
                      {!p.elements.length && <span className="muted small"> · the whole page, as it is</span>}
                    </Row>
                  );
                })}
              </ul>
            </div>
            <div>
              <p className="muted small">The menu of a user with this layout:</p>
              <div className="lay-menu" data-wireframe>
                {layout.nav.map((id) => (
                  <span key={id} className="tag">
                    {pages.find((p) => p.id === id)?.name}
                  </span>
                ))}
              </div>
            </div>
          </>
        ) : (
          page && (
            <>
              <div>
                <p className="muted small">
                  Tick what is on {page.name}, and put it in order with the arrows or by dragging. Two half-wide
                  elements stand next to each other; an element with nothing to show takes no room.
                </p>
                <ul className="lay-list">
                  {rows.map((id, i) => {
                    const d = page.elements.find((x) => x.id === id)!;
                    const e = shown.find((x) => x.id === id);
                    return (
                      <Row
                        key={id}
                        index={i}
                        count={shown.length}
                        on={!!e}
                        locked={d.required}
                        onToggle={() =>
                          setShown(
                            e ? shown.filter((x) => x.id !== id) : [...shown, { id, width: d.width, variant: 'full' }],
                          )
                        }
                        onMove={(from, to) => setShown(move(shown, from, to))}
                      >
                        <b>{d.name}</b>
                        <div className="muted small">{d.about}</div>
                        {e && (
                          <div className="row lay-options">
                            {d.sizable && (
                              <select
                                value={e.width}
                                aria-label={`Width of ${d.name}`}
                                onChange={(x) => setElement(id, { width: x.target.value as LayoutElement['width'] })}
                              >
                                <option value="half">Half a row</option>
                                <option value="full">A whole row</option>
                              </select>
                            )}
                            {d.variants && (
                              <select
                                value={e.variant}
                                aria-label={`How much of ${d.name}`}
                                onChange={(x) =>
                                  setElement(id, { variant: x.target.value as LayoutElement['variant'] })
                                }
                              >
                                <option value="full">In full</option>
                                <option value="simple">Simple: the figure only</option>
                              </select>
                            )}
                          </div>
                        )}
                      </Row>
                    );
                  })}
                </ul>
              </div>
              <div>
                <p className="muted small">{page.name} for a user with this layout:</p>
                <Wireframe page={page} shown={shown} />
              </div>
            </>
          )
        )}
      </fieldset>
      {act.error && (
        <p className="error" role="alert">
          {act.error}
        </p>
      )}
      <div className="row lay-actions">
        {!locked && (
          <button className="primary" disabled={!changed || !name.trim()} onClick={save}>
            Save
          </button>
        )}
        <button onClick={tryIt} title="Shows your own screens in this layout, in this tab only, until you stop">
          Try it on my screens
        </button>
        <button onClick={copy}>Make a copy</button>
        {!locked && (
          <button className="link danger" onClick={remove}>
            Remove
          </button>
        )}
        {saved && !changed && (
          <span className="muted small" role="status">
            Saved. Users with this layout see it from their next screen.
          </span>
        )}
        {changed && !locked && <span className="muted small">Not saved yet.</span>}
      </div>
    </div>
  );
}

function Groups({ data, act }: { data: Data; act: ReturnType<typeof useAction> }) {
  const assign = (g: Group, layoutId: string) =>
    act.run(api(`/admin/experiences/${g.key}/layout`, { method: 'PUT', body: { layoutId } }));
  return (
    <section className="card" data-groups>
      <h2>User groups</h2>
      <p className="muted small">
        Every user is in one of four groups, by how much they want to see. A group gets one layout. The app puts a new
        user in a group from what they have; the user can change it under Preferences, and you can below.
      </p>
      <div className="lay-groups">
        {data.groups.map((g, i) => (
          <div key={g.key} className="lay-group" data-group={g.key}>
            <Bars n={i} />
            <b>{g.name}</b>
            <span className="muted small">{g.who}</span>
            <span className="small">
              {g.users} {g.users === 1 ? 'user' : 'users'}
            </span>
            <label className="small">
              Layout
              <select value={g.layoutId} onChange={(e) => assign(g, e.target.value)}>
                {data.layouts
                  .filter((l) => !l.builtIn || l.id === `builtin:${g.key}`)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.builtIn ? ' (comes with the app)' : ''}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        ))}
      </div>
    </section>
  );
}

function Users({ data, act, onMade }: { data: Data; act: ReturnType<typeof useAction>; onMade: (id: string) => void }) {
  const groupName = (key: string) => data.groups.find((g) => g.key === key)?.name ?? key;
  const layoutName = (id: string) => data.layouts.find((l) => l.id === id)?.name ?? '';
  const patch = (u: ExperienceUser, body: { type?: string; layoutId?: string | null }) =>
    act.run(api(`/admin/users/${u.id}/experience`, { method: 'PATCH', body }));
  const own = data.layouts.filter((l) => !l.builtIn);
  const make = (u: ExperienceUser) => {
    const group = data.groups.find((g) => g.key === u.type)!;
    return act.run(
      api<{ id: string }>('/admin/layouts', {
        method: 'POST',
        body: { name: `For ${u.name}`, description: `Made for ${u.name} alone`, copyOf: group.layoutId, forUser: u.id },
      }).then((r) => onMade(r.id)),
    );
  };
  return (
    <section className="card" data-experience-users>
      <h2>Users</h2>
      <p className="muted small">
        The group of each user and the layout they get. Give someone a layout of their own to arrange the app for that
        one person; it starts as a copy of the layout of their group.
      </p>
      <table className="cards plain">
        <thead>
          <tr>
            <th>User</th>
            <th>Group</th>
            <th>What the app sees</th>
            <th>Layout</th>
          </tr>
        </thead>
        <tbody>
          {data.users.map((u) => {
            const group = data.groups.find((g) => g.key === u.type)!;
            return (
              <tr key={u.id} data-user={u.login ?? 'owner'}>
                <td>
                  <b>{u.name}</b>
                  {u.login && <div className="muted small">{u.login}</div>}
                </td>
                <td>
                  <select
                    value={u.type}
                    aria-label={`Group of ${u.name}`}
                    onChange={(e) => patch(u, { type: e.target.value })}
                  >
                    {data.groups.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <div className="muted small">
                    chosen by{' '}
                    {u.chosenBy === 'app' ? 'the app' : u.chosenBy === 'user' ? 'the user' : 'an administrator'}
                  </div>
                </td>
                <td className="small">
                  {u.reasons.join(', ')}
                  {u.suggested !== u.type && (
                    <div>
                      The app would choose <b>{groupName(u.suggested)}</b>.{' '}
                      <button className="link" onClick={() => patch(u, { type: u.suggested })}>
                        Use that
                      </button>
                    </div>
                  )}
                </td>
                <td>
                  <select
                    value={u.layoutId ?? ''}
                    aria-label={`Layout of ${u.name}`}
                    onChange={(e) => patch(u, { layoutId: e.target.value || null })}
                  >
                    <option value="">Of the group: {layoutName(group.layoutId)}</option>
                    {own.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  {!u.layoutId && (
                    <div>
                      <button className="link" onClick={() => make(u)}>
                        Make one for {u.name} alone
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** How far the app can be made to fit one person, and where each step is done. */
function Personal() {
  return (
    <section className="card" data-personal>
      <h2>From a group to one person</h2>
      <p className="muted small">
        What a user sees is decided in layers. Each one is narrower than the one before, and the narrowest that applies
        wins.
      </p>
      <ol className="lay-steps">
        <li>
          <b>The group.</b> Four layouts come with the app, one per group. Enough for most users, and nothing to keep
          up.
        </li>
        <li>
          <b>Your layout for a group.</b> Copy a layout, change it and choose it for the group under <i>User groups</i>.
          Every user of the group follows.
        </li>
        <li>
          <b>A layout for one person.</b> Under <i>Users</i>, <i>Make one for … alone</i>: a copy of their group's
          layout that only they get. Move the mortgage to the top for one user, take budgets away for another.
        </li>
        <li>
          <b>What the user has.</b> Inside any layout an element only shows when there is something to show: no
          mortgage, no Mortgage page; nothing missed, no card about it. Two users with the same layout still see
          different screens.
        </li>
        <li>
          <b>The user's own choice.</b> Under Preferences, <i>How much you see</i>, a user moves to another group
          themselves. That choice wins from a layout you made for them.
        </li>
      </ol>
      <p className="muted small">
        The column <i>What the app sees</i> is the start of doing this without hands: the app reads what a user has and
        names the group that fits. Today it uses that once, for a new user, and shows it here when it would now choose
        differently.
      </p>
    </section>
  );
}

function Manage() {
  const { data, error, reload } = useData<Data>('/admin/layouts');
  const act = useAction(reload);
  const [picked, setPicked] = useState('');
  // A layout that was just made is opened once the list has it.
  const [open, setOpen] = useState('');
  useEffect(() => {
    if (open && data?.layouts.some((l) => l.id === open)) {
      setPicked(open);
      setOpen('');
    }
  }, [open, data]);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const view = data.layouts.find((l) => l.id === picked) ?? data.layouts[0];
  const made = (id: string) => {
    setOpen(id);
    reload();
  };
  return (
    <>
      {act.error && (
        <p className="error" role="alert">
          {act.error}
        </p>
      )}
      <Groups data={data} act={act} />
      <section className="card" data-layouts>
        <h2>Layouts</h2>
        <p className="muted small">
          Choose a layout to look at it or change it. A change is there for its users from their next screen.
        </p>
        <div className="lay-pick">
          {data.layouts.map((l) => (
            <button
              key={l.id}
              className={`lay-chip ${l.id === view.id ? 'on' : ''}`}
              onClick={() => setPicked(l.id)}
              data-layout={l.id}
            >
              <b>{l.name}</b>
              <span className="muted small">
                {l.builtIn ? 'comes with the app' : 'yours'}
                {l.groups.length ? ` · ${l.groups.length === 1 ? 'a group' : `${l.groups.length} groups`}` : ''}
                {l.users ? ` · ${l.users === 1 ? 'one user' : `${l.users} users`}` : ''}
              </span>
            </button>
          ))}
        </div>
        <Editor key={view.id} view={view} pages={data.pages} onSaved={reload} onCopied={made} />
      </section>
      <Users data={data} act={act} onMade={made} />
      <Personal />
    </>
  );
}

export function Layouts({ role }: { role: string }) {
  return (
    <>
      <AdminNote />
      <div className="page-head">
        <div>
          <h1>Layouts</h1>
          <p className="muted">
            Who sees what: the pages in the menu and the elements on each page, per group of users or for one user.
          </p>
        </div>
      </div>
      {role === 'administrator' ? (
        <Manage />
      ) : (
        <section className="card">
          <p className="muted">Only an administrator can change what users see.</p>
        </section>
      )}
    </>
  );
}
