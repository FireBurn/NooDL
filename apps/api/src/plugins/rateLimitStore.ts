import { createHash } from 'node:crypto';
import { lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { rateLimits } from '../db/schema.js';

type Callback = (error: Error | null, result?: { current: number; ttl: number }) => void;

/**
 * A @fastify/rate-limit store backed by PostgreSQL, for running more than one
 * API instance. Keys are hashed so raw IP addresses are not stored.
 */
export function postgresRateLimitStore(db: Database) {
  class PostgresStore {
    constructor(readonly prefix = 'global') {}

    keyFor(key: string): string {
      return createHash('sha256').update(`${this.prefix}:${key}`).digest('hex');
    }

    incr(key: string, cb: Callback, timeWindow: number): void {
      const k = this.keyFor(key);
      db.execute(
        sql`
        insert into ${rateLimits} (key, count, reset_at)
        values (${k}, 1, now() + (${timeWindow} || ' milliseconds')::interval)
        on conflict (key) do update set
          count = case when ${rateLimits.resetAt} <= now() then 1 else ${rateLimits.count} + 1 end,
          reset_at = case when ${rateLimits.resetAt} <= now() then now() + (${timeWindow} || ' milliseconds')::interval else ${rateLimits.resetAt} end
        returning count, extract(epoch from (reset_at - now())) * 1000 as ttl`,
      )
        .then((res) => {
          const row = (res as unknown as { rows: { count: number; ttl: number | string }[] })
            .rows[0];
          cb(null, {
            current: Number(row?.count ?? 1),
            ttl: Math.max(0, Math.round(Number(row?.ttl ?? timeWindow))),
          });
        })
        .catch((error: Error) => cb(error));
    }

    read(key: string, cb: Callback): void {
      const k = this.keyFor(key);
      db.execute(
        sql`select count, extract(epoch from (reset_at - now())) * 1000 as ttl from ${rateLimits} where key = ${k} and reset_at > now()`,
      )
        .then((res) => {
          const row = (res as unknown as { rows: { count: number; ttl: number | string }[] })
            .rows[0];
          cb(
            null,
            row
              ? { current: Number(row.count), ttl: Math.round(Number(row.ttl)) }
              : { current: 0, ttl: 0 },
          );
        })
        .catch((error: Error) => cb(error));
    }

    child(routeOptions: {
      routeInfo?: { method?: string | string[]; url?: string };
    }): PostgresStore {
      const route = routeOptions.routeInfo;
      return new PostgresStore(`${String(route?.method ?? '')} ${route?.url ?? 'route'}`);
    }
  }
  return PostgresStore;
}

/** Removes expired counters; run by the worker. */
export async function deleteExpiredRateLimits(db: Database): Promise<number> {
  const rows = await db
    .delete(rateLimits)
    .where(lt(rateLimits.resetAt, sql`now()`))
    .returning({ key: rateLimits.key });
  return rows.length;
}
