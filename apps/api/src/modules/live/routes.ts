import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { requireAuth } from '../../plugins/auth.js';

const PING_INTERVAL_MS = 25_000;

export async function liveRoutes(
  app: FastifyInstance,
  deps: Deps,
  connections: { value: number } = { value: 0 },
): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 1024 } });

  app.get(
    '/v1/live',
    {
      websocket: true,
      preHandler: async (request) => {
        // Browsers send cookies with WebSocket upgrades from any site, so cookie sessions must come from an allowed origin.
        const origin = request.headers.origin;
        if (request.auth?.viaCookie && (!origin || !deps.config.webOrigins.includes(origin))) {
          throw errors.forbidden('origin_not_allowed', 'This connection was refused.');
        }
      },
    },
    (socket, request) => {
      const auth = requireAuth(request);
      connections.value += 1;
      const unsubscribe = deps.events.subscribe(auth.userId, (event) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(event));
      });
      const ping = setInterval(() => {
        if (socket.readyState === socket.OPEN) socket.ping();
      }, PING_INTERVAL_MS);
      // Clients never send anything meaningful; close if they try.
      socket.on('message', () => socket.close(1008, 'Unexpected message'));
      socket.on('close', () => {
        connections.value -= 1;
        clearInterval(ping);
        unsubscribe();
      });
    },
  );
}
