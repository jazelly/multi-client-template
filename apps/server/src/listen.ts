import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { app } from './app';

// The built web app (pnpm build) is served from the same origin, so the session cookie just works. In development
// the Vite dev server serves it instead and proxies /api here.
const webDist = path.relative(process.cwd(), path.resolve(import.meta.dirname, '../../web/dist'));
app.use('/*', serveStatic({ root: webDist }));
app.get('/*', serveStatic({ root: webDist, path: 'index.html' }));

const port = Number(process.env.PORT ?? 3100);
const hostname = process.env.HOST ?? '127.0.0.1';
export const server = serve({ fetch: app.fetch, port, hostname }, ({ port }) => console.log(`Server on http://${hostname}:${port}`));
