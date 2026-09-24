import {
  REPORT_CATEGORY_LABELS,
  SANCTIONS,
  type ReportCategory,
  type Sanction,
} from '@noodl/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { staffApi } from '../api';

interface ReportRow {
  id: string;
  category: ReportCategory;
  priority: 'urgent' | 'normal';
  status: string;
  assignedTo: string | null;
  createdAt: string;
  nonSexualContext: boolean;
}

interface ReportDetail {
  id: string;
  category: ReportCategory;
  priority: string;
  status: string;
  details: string | null;
  context: {
    sharedIntents: string[];
    nonSexualContext: boolean;
    possibleRetaliation?: boolean;
  } | null;
  recentDistinctReporters: number;
  evidence: {
    messages: {
      id: string;
      senderId: string;
      kind: string;
      body: string | null;
      createdAt: string;
    }[];
  };
  subjectId: string | null;
  createdAt: string;
  subjectSanctionHistory: {
    id: string;
    kind: string;
    reasonCode: string;
    createdAt: string;
    reversed: boolean;
  }[];
}

const SANCTION_LABEL: Record<Sanction, string> = {
  warning: 'Warning',
  content_removal: 'Remove content',
  feature_restriction: 'Restrict features',
  temporary_suspension: 'Temporary suspension',
  permanent_ban: 'Permanent ban (senior only)',
};

const tally = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([answer, n]) => `${answer} ${n}`)
    .join(', ') || 'no answers';

function SanctionForm({
  report,
  senior,
  onDone,
}: {
  report: ReportDetail;
  senior: boolean;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<Sanction>('warning');
  const [reasonCode, setReasonCode] = useState(report.category);
  const [notice, setNotice] = useState('');
  const [days, setDays] = useState('7');
  const [error, setError] = useState<string | null>(null);
  const apply = async () => {
    setError(null);
    try {
      await staffApi('POST', '/staff/v1/sanctions', {
        subjectId: report.subjectId,
        reportId: report.id,
        kind,
        reasonCode,
        notice,
        ...(kind === 'temporary_suspension' || kind === 'feature_restriction'
          ? { durationDays: Number(days) }
          : {}),
        ...(kind === 'content_removal'
          ? {
              messageIds: report.evidence.messages
                .filter((m) => m.senderId === report.subjectId)
                .map((m) => m.id),
            }
          : {}),
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="card">
      <h3>Take action</h3>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <label>
        Action
        <select value={kind} onChange={(e) => setKind(e.target.value as Sanction)}>
          {SANCTIONS.filter((s) => senior || s !== 'permanent_ban').map((s) => (
            <option key={s} value={s}>
              {SANCTION_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      {kind === 'temporary_suspension' || kind === 'feature_restriction' ? (
        <label>
          Days
          <input
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </label>
      ) : null}
      <label>
        Reason code
        <input
          value={reasonCode}
          onChange={(e) => setReasonCode(e.target.value as ReportCategory)}
        />
      </label>
      <label>
        Notice to the person (shown to them; never name or hint at the reporter)
        <textarea rows={3} value={notice} onChange={(e) => setNotice(e.target.value)} />
      </label>
      <button
        className="danger"
        onClick={apply}
        disabled={!report.subjectId || notice.trim().length < 10}
      >
        Apply
      </button>
    </div>
  );
}

function Detail({ id, senior, onBack }: { id: string; senior: boolean; onBack: () => void }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['report', id],
    queryFn: () => staffApi<ReportDetail>('GET', `/staff/v1/reports/${id}`),
  });
  const assign = useMutation({
    mutationFn: () => staffApi('POST', `/staff/v1/reports/${id}/assign`),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const close = useMutation({
    mutationFn: (outcome: 'actioned' | 'dismissed') =>
      staffApi('POST', `/staff/v1/reports/${id}/close`, { outcome }),
    onSuccess: () => {
      queryClient.invalidateQueries();
      onBack();
    },
  });
  const feedback = useQuery({
    queryKey: ['feedback', detail.data?.subjectId],
    queryFn: () =>
      staffApi<{
        total: number;
        respectfulCommunication: Record<string, number>;
        photosAccurate: Record<string, number>;
        identityConsistent: Record<string, number>;
        fromPeopleInDisputes: number;
        reciprocalPositive: number;
      }>('GET', `/staff/v1/users/${detail.data?.subjectId}/feedback`),
    enabled: Boolean(detail.data?.subjectId),
  });
  return (
    <section>
      <button onClick={onBack}>Back to queue</button>
      {detail.isError ? (
        <div className="card">
          <p>{(detail.error as Error).message}</p>
          <button className="primary" onClick={() => assign.mutate()}>
            Assign to me
          </button>
        </div>
      ) : null}
      {detail.data ? (
        <>
          <h2>{REPORT_CATEGORY_LABELS[detail.data.category]}</h2>
          {detail.data.status === 'open' ? (
            <button className="primary" onClick={() => assign.mutate()}>
              Assign to me
            </button>
          ) : null}
          <div className="row">
            {detail.data.priority === 'urgent' ? (
              <span className="tag urgent">Urgent</span>
            ) : (
              <span className="tag">Normal</span>
            )}
            <span className="tag">{detail.data.status.replace('_', ' ')}</span>
            {detail.data.context?.nonSexualContext ? (
              <span className="tag">Friendship or chat only connection</span>
            ) : null}
          </div>
          {detail.data.details ? (
            <div className="card">
              <strong>Reporter's words</strong>
              <p>{detail.data.details}</p>
            </div>
          ) : null}
          <div className="card">
            <strong>Attached messages ({detail.data.evidence.messages.length})</strong>
            {detail.data.evidence.messages.map((m) => (
              <div key={m.id} className="bubble">
                <span className="muted">
                  {m.senderId === detail.data?.subjectId ? 'Reported person' : 'Reporter'} ·{' '}
                  {new Date(m.createdAt).toLocaleString('en-GB')}
                </span>
                <div>{m.kind === 'text' ? m.body : `[${m.kind}]`}</div>
              </div>
            ))}
          </div>
          <div className="card">
            <strong>Previous decisions about this person</strong>
            {detail.data.subjectSanctionHistory.length === 0 ? (
              <span className="muted">None</span>
            ) : null}
            {detail.data.subjectSanctionHistory.map((h) => (
              <span key={h.id}>
                {h.createdAt.slice(0, 10)}: {h.kind} ({h.reasonCode}){' '}
                {h.reversed ? '(reversed)' : ''}
              </span>
            ))}
            {feedback.data ? (
              <span className="muted">
                Private feedback:{' '}
                {feedback.data.total === 0
                  ? 'none'
                  : `${feedback.data.total} entries. Respectful: ${tally(feedback.data.respectfulCommunication)}. Photos accurate: ${tally(feedback.data.photosAccurate)}. Identity consistent: ${tally(feedback.data.identityConsistent)}. From people in a dispute with them: ${feedback.data.fromPeopleInDisputes}. Reciprocal all-positive pairs: ${feedback.data.reciprocalPositive}.`}
              </span>
            ) : null}
          </div>
          <SanctionForm
            report={detail.data}
            senior={senior}
            onDone={() => queryClient.invalidateQueries()}
          />
          {senior ? (
            <div className="card">
              <strong>Legal hold</strong>
              <span className="muted">
                For unlawful material or a preservation request: keeps the evidence, the related
                conversation and the reported account until released.
              </span>
              <div className="row">
                <button
                  onClick={() =>
                    void staffApi('POST', `/staff/v1/reports/${id}/legal-hold`, {
                      hold: true,
                      reason: 'preservation',
                    }).then(() => queryClient.invalidateQueries())
                  }
                >
                  Set legal hold
                </button>
                <button
                  onClick={() =>
                    void staffApi('POST', `/staff/v1/reports/${id}/legal-hold`, {
                      hold: false,
                      reason: 'released',
                    }).then(() => queryClient.invalidateQueries())
                  }
                >
                  Release
                </button>
              </div>
            </div>
          ) : null}
          <div className="row">
            <button onClick={() => close.mutate('actioned')}>Close as actioned</button>
            <button onClick={() => close.mutate('dismissed')}>Close as not a violation</button>
          </div>
        </>
      ) : null}
    </section>
  );
}

export function Reports({ senior }: { senior: boolean }) {
  const [status, setStatus] = useState<'open' | 'in_review' | 'actioned' | 'dismissed'>('open');
  const [selected, setSelected] = useState<string | null>(null);
  const queue = useQuery({
    queryKey: ['reports', status],
    queryFn: () => staffApi<{ reports: ReportRow[] }>('GET', `/staff/v1/reports?status=${status}`),
    refetchInterval: 30_000,
  });
  if (selected) return <Detail id={selected} senior={senior} onBack={() => setSelected(null)} />;
  return (
    <section>
      <h1>Reports</h1>
      <p className="muted">
        Urgent reports come first. A number of reports never justifies action by itself: judge the
        evidence.
      </p>
      <div className="row" role="group" aria-label="Status">
        {(['open', 'in_review', 'actioned', 'dismissed'] as const).map((s) => (
          <button
            key={s}
            aria-current={status === s ? 'page' : undefined}
            onClick={() => setStatus(s)}
          >
            {s.replace('_', ' ')}
          </button>
        ))}
      </div>
      {queue.isError ? <p className="error">{(queue.error as Error).message}</p> : null}
      <table>
        <thead>
          <tr>
            <th>Priority</th>
            <th>Category</th>
            <th>Received</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {queue.data?.reports.map((r) => (
            <tr key={r.id}>
              <td>
                {r.priority === 'urgent' ? <span className="tag urgent">Urgent</span> : 'Normal'}
              </td>
              <td>
                {REPORT_CATEGORY_LABELS[r.category]}
                {r.nonSexualContext ? <div className="muted">Friendship or chat only</div> : null}
              </td>
              <td>{new Date(r.createdAt).toLocaleString('en-GB')}</td>
              <td>
                <button onClick={() => setSelected(r.id)}>Open</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {queue.data?.reports.length === 0 ? <p>Nothing here.</p> : null}
    </section>
  );
}
