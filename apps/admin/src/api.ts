const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000';

export class StaffApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The staff session lives in an HttpOnly cookie scoped to /staff; this code
 * never sees the token. The custom header satisfies the API's CSRF check.
 */
export async function staffApi<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'include',
      headers: {
        'x-noodl-csrf': '1',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new StaffApiError(0, 'network', 'The API could not be reached.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code: string; message: string };
  };
  if (!res.ok)
    throw new StaffApiError(
      res.status,
      data.error?.code ?? 'unknown',
      data.error?.message ?? 'Request failed.',
    );
  return data as T;
}

export const mediaUrl = (path: string) => `${BASE}${path}`;
