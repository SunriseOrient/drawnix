import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { AuthContext } from './auth.js';
import { registerAuthRoutes } from './auth.js';
import { registerDocumentRoutes } from './documents.js';
import { ApiError } from './errors.js';

export type AppContext = AuthContext;

export type BuildAppOptions = {
  webDistDir?: string | null;
  logger?: boolean;
};

export const buildApp = async (
  ctx: AppContext,
  options: BuildAppOptions = {}
): Promise<FastifyInstance> => {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: ctx.config.limits.documentMaxBytes * 2 + 1024 * 1024,
  });

  await app.register(cookie);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
        ...error.details,
      });
      return;
    }
    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (statusCode === 413) {
      reply.code(413).send({
        code: 'DOC_TOO_LARGE',
        message: 'Request payload is too large',
      });
      return;
    }
    if (statusCode >= 400 && statusCode < 500) {
      reply.code(statusCode).send({
        code: 'VALIDATION_ERROR',
        message: error instanceof Error ? error.message : 'Invalid request',
      });
      return;
    }
    reply.code(500).send({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
  });

  registerAuthRoutes(app, ctx);
  registerDocumentRoutes(app, ctx);

  const webDistDir = options.webDistDir ? path.resolve(options.webDistDir) : null;
  if (webDistDir && fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ code: 'NOT_FOUND', message: 'Not found' });
    });
  } else {
    app.setNotFoundHandler((_request, reply) =>
      reply.code(404).send({ code: 'NOT_FOUND', message: 'Not found' })
    );
  }

  return app;
};
