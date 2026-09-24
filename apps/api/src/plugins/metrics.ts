import type { FastifyInstance } from 'fastify';
import type { Deps } from '../deps.js';
import { constantTimeEqual } from '../lib/tokens.js';

/**
 * Operational metrics in Prometheus text format. Labels are route patterns
 * (for example /v1/profiles/:id), never concrete URLs, so no IDs or other
 * personal data appear. Disabled unless METRICS_TOKEN is set.
 */
export function registerMetrics(
  app: FastifyInstance,
  deps: Deps,
): { liveConnections: { value: number } } {
  const requests = new Map<string, number>();
  const durations = new Map<string, { sum: number; count: number }>();
  const liveConnections = { value: 0 };

  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    const key = `${request.method} ${route} ${reply.statusCode}`;
    requests.set(key, (requests.get(key) ?? 0) + 1);
    const d = durations.get(route) ?? { sum: 0, count: 0 };
    d.sum += reply.elapsedTime;
    d.count += 1;
    durations.set(route, d);
  });

  const token = deps.config.metricsToken;
  if (token) {
    app.get(
      '/metrics',
      { config: { access: 'none', rateLimit: false } },
      async (request, reply) => {
        const header = request.headers.authorization ?? '';
        if (!constantTimeEqual(header, `Bearer ${token}`))
          return reply
            .code(404)
            .send({ error: { code: 'not_found', message: 'That could not be found.' } });
        const lines = ['# TYPE noodl_http_requests_total counter'];
        for (const [key, count] of requests) {
          const [method, route, status] = key.split(' ');
          lines.push(
            `noodl_http_requests_total{method="${method}",route="${route}",status="${status}"} ${count}`,
          );
        }
        lines.push('# TYPE noodl_http_request_duration_ms_avg gauge');
        for (const [route, d] of durations)
          lines.push(
            `noodl_http_request_duration_ms_avg{route="${route}"} ${(d.sum / d.count).toFixed(1)}`,
          );
        lines.push(
          '# TYPE noodl_live_connections gauge',
          `noodl_live_connections ${liveConnections.value}`,
        );
        return reply
          .header('content-type', 'text/plain; version=0.0.4')
          .send(`${lines.join('\n')}\n`);
      },
    );
  }
  return { liveConnections };
}
