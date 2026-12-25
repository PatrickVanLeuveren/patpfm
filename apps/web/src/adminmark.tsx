import { api } from './api';
import { useData } from './usedata';

/** Pages that manage the app rather than serve the customer. */
export function isAdminPage(page: string, sub?: string) {
  return (
    page === 'calculations' ||
    page === 'reporting' ||
    page === 'care' ||
    page === 'layouts' ||
    page === 'admin' ||
    (page === 'nudges' && !!sub)
  );
}

/**
 * The strip at the top of every admin page: says that this is not a customer screen and who can
 * see it. An administrator can change that here.
 */
export function AdminNote() {
  const { data, reload } = useData<{ access: string; canChange: boolean }>('/admin-access');
  const set = (access: string) => api('/admin-access', { method: 'PUT', body: { access } }).then(reload);
  return (
    <div className="admin-note" data-admin-note>
      <span className="admin-badge">Admin</span>
      <span className="grow">This part manages the app. It is not a customer screen.</span>
      {data &&
        (data.canChange ? (
          <label className="inline small">
            Shown to{' '}
            <select value={data.access} onChange={(e) => set(e.target.value)} aria-label="Who sees the admin parts">
              <option value="everyone">everyone</option>
              <option value="administrators">administrators only</option>
            </select>
          </label>
        ) : (
          <span className="small">
            Shown to {data.access === 'everyone' ? 'everyone, for now' : 'administrators only'}
          </span>
        ))}
    </div>
  );
}
