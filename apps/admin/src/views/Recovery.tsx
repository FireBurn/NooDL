import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { staffApi } from '../api';

interface RecoveryRequest {
  id: string;
  nickname: string | null;
  details: string;
  createdAt: string;
  passedChecks: string[];
}

export function Recovery() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['recovery'],
    queryFn: () => staffApi<{ requests: RecoveryRequest[] }>('GET', '/staff/v1/recovery'),
  });
  const decide = useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: 'approved' | 'refused' }) =>
      staffApi('POST', `/staff/v1/recovery/${id}/decide`, { outcome }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recovery'] }),
    onError: (e) => setError((e as Error).message),
  });
  return (
    <section>
      <h1>Account recovery</h1>
      <p className="muted">
        Approve only after the person has passed a fresh live face check that matches the account's
        confirmed photos, or an equivalent assisted check. Approving moves the account to the new
        email, signs out every device and sends a password reset link.
      </p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {list.data?.requests.length === 0 ? <p>Nothing waiting.</p> : null}
      {list.data?.requests.map((r) => (
        <div className="card" key={r.id}>
          <strong>{r.nickname ?? 'Account without a profile'}</strong>
          <span className="muted">
            Received {new Date(r.createdAt).toLocaleString('en-GB')} · passed checks:{' '}
            {r.passedChecks.join(', ') || 'none'}
          </span>
          <div className="bubble">{r.details}</div>
          <div className="row">
            <button
              className="primary"
              onClick={() => decide.mutate({ id: r.id, outcome: 'approved' })}
            >
              Approve
            </button>
            <button onClick={() => decide.mutate({ id: r.id, outcome: 'refused' })}>Refuse</button>
          </div>
        </div>
      ))}
    </section>
  );
}
