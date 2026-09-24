import { useQuery } from '@tanstack/react-query';
import { staffApi } from '../api';

interface Entry {
  id: string;
  staffId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

export function AuditLog() {
  const log = useQuery({
    queryKey: ['audit'],
    queryFn: () => staffApi<{ entries: Entry[] }>('GET', '/staff/v1/audit'),
  });
  return (
    <section>
      <h1>Audit log</h1>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Staff</th>
            <th>Action</th>
            <th>Target</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {log.data?.entries.map((e) => (
            <tr key={e.id}>
              <td>{new Date(e.createdAt).toLocaleString('en-GB')}</td>
              <td>{e.staffId?.slice(0, 8)}</td>
              <td>{e.action.replaceAll('_', ' ')}</td>
              <td>
                {e.targetType} {e.targetId?.slice(0, 8)}
              </td>
              <td>{Object.keys(e.detail).length ? JSON.stringify(e.detail) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
