import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { staffApi } from '../api';

interface Appeal {
  id: string;
  statement: string;
  createdAt: string;
  sanction: { id: string; kind: string; reasonCode: string; notice: string };
}

export function Appeals() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const appeals = useQuery({
    queryKey: ['appeals'],
    queryFn: () => staffApi<{ appeals: Appeal[] }>('GET', '/staff/v1/appeals'),
  });
  const decide = useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: 'upheld' | 'overturned' }) =>
      staffApi('POST', `/staff/v1/appeals/${id}/decide`, { outcome }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['appeals'] }),
    onError: (e) => setError((e as Error).message),
  });
  return (
    <section>
      <h1>Appeals</h1>
      <p className="muted">You cannot decide an appeal against your own decision.</p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {appeals.data?.appeals.length === 0 ? <p>No open appeals.</p> : null}
      {appeals.data?.appeals.map((a) => (
        <div className="card" key={a.id}>
          <strong>
            {a.sanction.kind.replaceAll('_', ' ')} · {a.sanction.reasonCode}
          </strong>
          <span className="muted">Notice given: {a.sanction.notice}</span>
          <div className="bubble">{a.statement}</div>
          <div className="row">
            <button onClick={() => decide.mutate({ id: a.id, outcome: 'upheld' })}>
              Uphold decision
            </button>
            <button
              className="primary"
              onClick={() => decide.mutate({ id: a.id, outcome: 'overturned' })}
            >
              Overturn and restore
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
