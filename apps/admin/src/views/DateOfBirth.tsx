import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { staffApi } from '../api';

interface Change {
  id: string;
  currentDateOfBirth: string;
  requestedDateOfBirth: string;
  reason: string;
  createdAt: string;
}

export function DateOfBirth() {
  const queryClient = useQueryClient();
  const changes = useQuery({
    queryKey: ['dob-changes'],
    queryFn: () => staffApi<{ changes: Change[] }>('GET', '/staff/v1/date-of-birth-changes'),
  });
  const decide = useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: 'approved' | 'refused' }) =>
      staffApi('POST', `/staff/v1/date-of-birth-changes/${id}/decide`, { outcome }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['dob-changes'] }),
  });
  return (
    <section>
      <h1>Date of birth corrections</h1>
      <p className="muted">
        Approving updates the date and cancels the current age check, so the person must complete a
        new one. A corrected date under the minimum age opens an urgent case.
      </p>
      {changes.data?.changes.length === 0 ? <p>Nothing waiting.</p> : null}
      {changes.data?.changes.map((c) => (
        <div className="card" key={c.id}>
          <span>
            From <strong>{c.currentDateOfBirth}</strong> to{' '}
            <strong>{c.requestedDateOfBirth}</strong>
          </span>
          <div className="bubble">{c.reason}</div>
          <div className="row">
            <button
              className="primary"
              onClick={() => decide.mutate({ id: c.id, outcome: 'approved' })}
            >
              Approve
            </button>
            <button onClick={() => decide.mutate({ id: c.id, outcome: 'refused' })}>Refuse</button>
          </div>
        </div>
      ))}
    </section>
  );
}
