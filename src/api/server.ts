import Fastify from 'fastify';
import fastifyWebSocket from '@fastify/websocket';
import { config } from '../config.js';
import type { TrendStore } from '../store/trend-store.js';
import type { SourceName } from '../types/trend.js';
import { logger } from '../util/logger.js';

export async function createServer(store: TrendStore) {
  const app = Fastify({ logger: false });

  await app.register(fastifyWebSocket);

  // --- REST routes ---

  app.get('/trends', (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const trends = store.getTrends({
      source: query.source as SourceName | undefined,
      min_heat: query.min_heat ? Number(query.min_heat) : undefined,
      is_meme: query.is_meme !== undefined ? query.is_meme === 'true' : undefined,
      direction: query.direction,
      limit: query.limit ? Number(query.limit) : 50,
    });
    return { trends, meta: { total: trends.length, updated_at: new Date().toISOString() } };
  });

  app.get('/trends/:clusterId', (req, reply) => {
    const { clusterId } = req.params as { clusterId: string };
    const trend = store.getTrendByCluster(Number(clusterId));
    if (!trend) {
      reply.code(404);
      return { error: 'Trend not found' };
    }
    return trend;
  });

  app.get('/sources', () => {
    return store.getSourceStats();
  });

  app.get('/health', () => {
    return {
      status: 'ok',
      uptime: process.uptime(),
      sources: store.getSourceStats(),
    };
  });

  // Compatibility endpoint matching reference API
  app.get('/live-trending', (req, reply) => {
    const trends = store.getTrends({ limit: 50 });
    return { trends };
  });

  // --- WebSocket ---

  app.register(async function (fastify) {
    fastify.get('/ws/trends', { websocket: true }, (socket, req) => {
      logger.info('WebSocket client connected');

      // Send current state immediately
      socket.send(JSON.stringify({ type: 'snapshot', trends: store.getTrends() }));

      const onUpdate = (trends: typeof store extends { getTrends: () => infer R } ? R : never) => {
        if (socket.readyState === 1) { // OPEN
          socket.send(JSON.stringify({ type: 'update', trends }));
        }
      };

      store.on('update', onUpdate);

      socket.on('close', () => {
        store.off('update', onUpdate);
        logger.info('WebSocket client disconnected');
      });
    });
  });

  return app;
}

export async function startServer(store: TrendStore) {
  const app = await createServer(store);

  await app.listen({ port: config.api.port, host: config.api.host });
  logger.info('API server listening on http://%s:%d', config.api.host, config.api.port);

  return app;
}
