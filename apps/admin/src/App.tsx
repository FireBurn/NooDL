import type { StaffRole } from '@noodl/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { staffApi, StaffApiError } from './api';
import { Appeals } from './views/Appeals';
import { AuditLog } from './views/AuditLog';
import { DateOfBirth } from './views/DateOfBirth';
import { Recovery } from './views/Recovery';
import { Staff } from './views/Staff';
import { Login } from './views/Login';
import { MediaReview } from './views/MediaReview';
import { Reports } from './views/Reports';
import { Verification } from './views/Verification';

type View =
  'reports' | 'appeals' | 'media' | 'verification' | 'dob' | 'recovery' | 'audit' | 'staff';

const VIEWS: { id: View; label: string; roles: StaffRole[] }[] = [
  { id: 'reports', label: 'Reports', roles: ['moderator', 'senior_moderator'] },
  { id: 'appeals', label: 'Appeals', roles: ['moderator', 'senior_moderator'] },
  { id: 'media', label: 'Photo review', roles: ['moderator', 'senior_moderator'] },
  { id: 'verification', label: 'Verification', roles: ['verification_reviewer'] },
  { id: 'dob', label: 'Date of birth changes', roles: ['verification_reviewer'] },
  { id: 'recovery', label: 'Account recovery', roles: ['verification_reviewer'] },
  { id: 'audit', label: 'Audit log', roles: ['auditor', 'administrator'] },
  { id: 'staff', label: 'Staff', roles: ['administrator'] },
];

export function App() {
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ['staff-me'],
    queryFn: async () => {
      try {
        return await staffApi<{ roles: StaffRole[]; displayName: string }>('GET', '/staff/v1/me');
      } catch (e) {
        if (e instanceof StaffApiError && e.status === 401) return null;
        throw e;
      }
    },
  });
  const [view, setView] = useState<View | null>(null);
  if (me.isPending) return <p style={{ padding: 24 }}>Loading…</p>;
  if (me.isError)
    return (
      <p className="error" style={{ padding: 24 }}>
        {(me.error as Error).message}
      </p>
    );
  if (!me.data)
    return <Login onSignedIn={() => queryClient.invalidateQueries({ queryKey: ['staff-me'] })} />;

  // The console shows only what the API would allow; the API enforces it regardless.
  const allowed = VIEWS.filter((v) => v.roles.some((r) => me.data?.roles.includes(r)));
  const current = view && allowed.some((v) => v.id === view) ? view : allowed[0]?.id;
  const senior = me.data.roles.includes('senior_moderator');
  const signOut = async () => {
    await staffApi('POST', '/staff/v1/logout').catch(() => undefined);
    queryClient.clear();
    await queryClient.invalidateQueries({ queryKey: ['staff-me'] });
  };
  return (
    <div className="layout">
      <nav className="side" aria-label="Staff sections">
        <strong>NooDL staff</strong>
        <span className="muted">{me.data.displayName}</span>
        <span className="muted">{me.data.roles.join(', ').replaceAll('_', ' ')}</span>
        {allowed.map((v) => (
          <button
            key={v.id}
            aria-current={current === v.id ? 'page' : undefined}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </button>
        ))}
        <button onClick={signOut}>Sign out</button>
      </nav>
      <main>
        {current === 'reports' ? <Reports senior={senior} /> : null}
        {current === 'appeals' ? <Appeals /> : null}
        {current === 'media' ? <MediaReview /> : null}
        {current === 'verification' ? <Verification /> : null}
        {current === 'dob' ? <DateOfBirth /> : null}
        {current === 'recovery' ? <Recovery /> : null}
        {current === 'audit' ? <AuditLog /> : null}
        {current === 'staff' ? <Staff /> : null}
        {!current ? <p>Your roles do not give access to any section.</p> : null}
      </main>
    </div>
  );
}
