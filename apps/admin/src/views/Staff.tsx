import { STAFF_ROLES, type StaffRole } from '@noodl/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { staffApi } from '../api';

interface Member {
  id: string;
  email: string;
  displayName: string;
  roles: StaffRole[];
  createdAt: string;
  disabledAt: string | null;
}

export function Staff() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['staff'],
    queryFn: () => staffApi<{ staff: Member[] }>('GET', '/staff/v1/staff'),
  });
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [roles, setRoles] = useState<StaffRole[]>(['moderator']);
  const [enrolment, setEnrolment] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const disable = useMutation({
    mutationFn: (id: string) => staffApi('POST', `/staff/v1/staff/${id}/disable`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['staff'] }),
    onError: (e) => setError((e as Error).message),
  });
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await staffApi<{ totpEnrolment: string }>('POST', '/staff/v1/staff', {
        email,
        displayName,
        roles,
        password,
      });
      setEnrolment(res.totpEnrolment);
      setEmail('');
      setDisplayName('');
      setPassword('');
      await queryClient.invalidateQueries({ queryKey: ['staff'] });
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <section>
      <h1>Staff</h1>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Roles</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.data?.staff.map((m) => (
            <tr key={m.id}>
              <td>{m.displayName}</td>
              <td>{m.email}</td>
              <td>{m.roles.join(', ').replaceAll('_', ' ')}</td>
              <td>
                {m.disabledAt ? (
                  'Disabled'
                ) : (
                  <button className="danger" onClick={() => disable.mutate(m.id)}>
                    Disable
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="card" onSubmit={create}>
        <h2>Add a member of staff</h2>
        <label>
          Name
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            minLength={2}
          />
        </label>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Temporary password (at least 16 characters)
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={16}
          />
        </label>
        <fieldset>
          <legend>Roles</legend>
          {STAFF_ROLES.map((r) => (
            <label key={r} className="row" style={{ fontWeight: 400 }}>
              <input
                type="checkbox"
                style={{ width: 24 }}
                checked={roles.includes(r)}
                onChange={(e) =>
                  setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))
                }
              />
              {r.replaceAll('_', ' ')}
            </label>
          ))}
        </fieldset>
        <button className="primary">Create account</button>
      </form>
      {enrolment ? (
        <div className="card" role="status">
          <strong>Authenticator enrolment (shown once)</strong>
          <p className="muted">
            Pass this to the new member of staff over a secure channel. It is not shown again.
          </p>
          <code style={{ wordBreak: 'break-all' }}>{enrolment}</code>
        </div>
      ) : null}
    </section>
  );
}
