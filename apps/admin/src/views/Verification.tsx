import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { mediaUrl, staffApi } from '../api';

interface CheckRow {
  id: string;
  check: string;
  state: string;
  method: string;
  submittedAt: string;
}

interface CheckDetail {
  id: string;
  check: string;
  method: string;
  assistanceNote: string | null;
  assessorAdvice: { outcome: string; tool: string; reason?: string } | null;
  statedDateOfBirth: string | null;
  evidence: { id: string; kind: string; available: boolean }[];
  comparison: { livenessEvidence: string[]; profilePhotos: string[] } | null;
}

const OUTCOMES = [
  'clear',
  'unclear_image',
  'prompts_not_followed',
  'document_unreadable',
  'dob_mismatch',
  'under_age',
  'face_mismatch',
  'suspected_fraud',
  'other',
] as const;

function Review({ id, onBack }: { id: string; onBack: () => void }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['check', id],
    queryFn: () => staffApi<CheckDetail>('GET', `/staff/v1/verification/${id}`),
  });
  const [code, setCode] = useState<(typeof OUTCOMES)[number]>('clear');
  const [dobMatched, setDobMatched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = useMutation({
    mutationFn: (outcome: 'passed' | 'failed') =>
      staffApi('POST', `/staff/v1/verification/${id}/decide`, {
        outcome,
        outcomeCode: outcome === 'passed' ? 'clear' : code,
        ...(detail.data?.check === 'age' ? { dateOfBirthMatched: dobMatched } : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries();
      onBack();
    },
    onError: (e) => setError((e as Error).message),
  });
  if (detail.isError) return <p className="error">{(detail.error as Error).message}</p>;
  const d = detail.data;
  if (!d) return <p>Loading…</p>;
  return (
    <section>
      <button onClick={onBack}>Back to queue</button>
      <h2>
        {d.check} check {d.method === 'assisted' ? '(assisted route)' : ''}
      </h2>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {d.assistanceNote ? (
        <div className="card">
          <strong>What the person needs</strong>
          <p>{d.assistanceNote}</p>
          <p className="muted">
            Arrange the assisted check outside this console, then record the decision here.
          </p>
        </div>
      ) : null}
      {d.assessorAdvice && d.assessorAdvice.outcome !== 'none' ? (
        <div className="card">
          <strong>
            Automated advice ({d.assessorAdvice.tool}):{' '}
            {d.assessorAdvice.outcome.replaceAll('_', ' ')}
          </strong>
          <span className="muted">
            {d.assessorAdvice.reason} Advice only. Make your own judgement from the evidence.
          </span>
        </div>
      ) : null}
      {d.statedDateOfBirth ? (
        <div className="card">
          <strong>Date of birth they gave: {d.statedDateOfBirth}</strong>
          <label className="row">
            <input
              type="checkbox"
              style={{ width: 24 }}
              checked={dobMatched}
              onChange={(e) => setDobMatched(e.target.checked)}
            />
            The document shows the same date of birth
          </label>
        </div>
      ) : null}
      <div className="card evidence">
        {d.evidence.map((e, i) =>
          e.available ? (
            <img
              key={e.id}
              alt={`${e.kind} ${i + 1}`}
              src={mediaUrl(`/staff/v1/verification/${d.id}/evidence/${e.id}`)}
            />
          ) : (
            <span key={e.id}>Deleted under retention</span>
          ),
        )}
        {d.comparison ? (
          <>
            <strong>Live check frames</strong>
            {d.comparison.livenessEvidence.map((eid) => (
              <img
                key={eid}
                alt="Live check frame"
                src={mediaUrl(`/staff/v1/verification/${d.id}/evidence/${eid}`)}
              />
            ))}
            <strong>Profile photos</strong>
            {d.comparison.profilePhotos.map((pid) => (
              <img key={pid} alt="Profile photo" src={mediaUrl(`/staff/v1/media/${pid}/content`)} />
            ))}
          </>
        ) : null}
      </div>
      <div className="card">
        <label>
          Reason if not passing
          <select
            value={code}
            onChange={(e) => setCode(e.target.value as (typeof OUTCOMES)[number])}
          >
            {OUTCOMES.filter((o) => o !== 'clear').map((o) => (
              <option key={o} value={o}>
                {o.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          "Under age" opens an urgent case for a moderator. It does not close the account
          automatically.
        </p>
        <div className="row">
          <button className="primary" onClick={() => decide.mutate('passed')}>
            Pass
          </button>
          <button className="danger" onClick={() => decide.mutate('failed')}>
            Do not pass
          </button>
        </div>
      </div>
    </section>
  );
}

export function Verification() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const queue = useQuery({
    queryKey: ['verification-queue'],
    queryFn: () => staffApi<{ checks: CheckRow[] }>('GET', '/staff/v1/verification'),
    refetchInterval: 30_000,
  });
  const assign = useMutation({
    mutationFn: (id: string) => staffApi('POST', `/staff/v1/verification/${id}/assign`),
    onSuccess: (_d, id) => {
      queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
      setSelected(id);
    },
  });
  if (selected) return <Review id={selected} onBack={() => setSelected(null)} />;
  return (
    <section>
      <h1>Verification queue</h1>
      <p className="muted">
        Prototype process: use with fictitious test accounts only until independent assessment is
        complete.
      </p>
      <table>
        <thead>
          <tr>
            <th>Check</th>
            <th>Route</th>
            <th>Submitted</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {queue.data?.checks.map((c) => (
            <tr key={c.id}>
              <td>{c.check}</td>
              <td>{c.method}</td>
              <td>{new Date(c.submittedAt).toLocaleString('en-GB')}</td>
              <td>
                <button onClick={() => assign.mutate(c.id)}>Review</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {queue.data?.checks.length === 0 ? <p>Nothing waiting.</p> : null}
    </section>
  );
}
