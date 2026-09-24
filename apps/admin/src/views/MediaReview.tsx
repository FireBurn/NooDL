import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mediaUrl, staffApi } from '../api';

export function MediaReview() {
  const queryClient = useQueryClient();
  const pending = useQuery({
    queryKey: ['pending-media'],
    queryFn: () =>
      staffApi<{ media: { id: string; purpose: string; createdAt: string }[] }>(
        'GET',
        '/staff/v1/media/pending',
      ),
  });
  const decide = useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: 'approve' | 'reject' }) =>
      staffApi('POST', `/staff/v1/media/${id}/decide`, { outcome }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['pending-media'] }),
  });
  return (
    <section>
      <h1>Photo review</h1>
      <p className="muted">
        Profile photos and chat-request face photos that no classifier could check. Approve only
        photos that are not sexually explicit. Opening a photo is recorded.
      </p>
      {pending.data?.media.length === 0 ? <p>Nothing waiting.</p> : null}
      {pending.data?.media.map((m) => (
        <div className="card evidence" key={m.id}>
          <span className="muted">
            {m.purpose === 'profile' ? 'Profile photo' : 'Chat request face photo'} ·{' '}
            {new Date(m.createdAt).toLocaleString('en-GB')}
          </span>
          <img
            src={mediaUrl(`/staff/v1/media/${m.id}/content`)}
            alt="Photo awaiting review"
            loading="lazy"
          />
          <div className="row">
            <button
              className="primary"
              onClick={() => decide.mutate({ id: m.id, outcome: 'approve' })}
            >
              Approve
            </button>
            <button
              className="danger"
              onClick={() => decide.mutate({ id: m.id, outcome: 'reject' })}
            >
              Reject
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
