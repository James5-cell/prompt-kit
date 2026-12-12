import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

function devApiPlugin(): Plugin {
  return {
    name: 'dev-api-middleware',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/') && !rawUrl.startsWith('/_nvidia/')) {
          return next();
        }

        const url = new URL(rawUrl, `http://${req.headers.host || 'localhost:5173'}`);
        const pathname = url.pathname;

        const fetchRoute = pathname === '/api/ai-test' ? '/api/ai-test.ts'
          : pathname === '/_nvidia/v1/chat/completions' || pathname === '/api/nvidia/v1/chat/completions'
            ? '/api/nvidia/v1/chat/completions.ts'
            : undefined;
        if (fetchRoute) {
          const abort = new AbortController();
          const onClose = () => abort.abort();
          res.once('close', onClose);
          try {
            const mod = await server.ssrLoadModule(fetchRoute);
            const method = req.method || 'GET';
            const headers = new Headers();
            for (const [name, value] of Object.entries(req.headers)) {
              if (Array.isArray(value)) value.forEach(item => headers.append(name, item));
              else if (value) headers.set(name, value);
            }
            const streaming: RequestInit & { duplex: 'half' } = {
              method, headers, signal: abort.signal, duplex: 'half',
              body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : Readable.toWeb(req) as ReadableStream<Uint8Array>,
            };
            const response: Response = await mod.default.fetch(new Request(url.href, streaming));
            if (abort.signal.aborted) return;
            res.statusCode = response.status;
            response.headers.forEach((value, name) => res.setHeader(name, value));
            if (response.body) await pipeline(Readable.fromWeb(response.body), res);
            else res.end();
          } catch {
            if (!res.headersSent && !res.destroyed) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Local API unavailable.' }));
            } else if (!res.destroyed) {
              res.destroy();
            }
          } finally {
            res.off('close', onClose);
          }
          return;
        }

        if (pathname === '/api/admin/platform-config') {
          try {
            const mod = await server.ssrLoadModule('/api/admin/platform-config.ts');
            let body: unknown;
            let byteCount = 0;
            if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method || '')) {
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
                byteCount += bytes.length;
                if (byteCount > 4096) {
                  res.statusCode = 413;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'Configuration request too large.' }));
                  return;
                }
                chunks.push(bytes);
              }
              const raw = Buffer.concat(chunks).toString('utf8');
              if (raw) {
                try {
                  body = JSON.parse(raw);
                } catch {
                  body = raw;
                }
              }
            }
            Object.assign(req, { body });

            const vercelRes = {
              status(code: number) {
                res.statusCode = code;
                return vercelRes;
              },
              json(data: unknown) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(data));
              },
              setHeader(k: string, v: string) {
                res.setHeader(k, v);
              },
              end() {
                res.end();
              },
            };

            await mod.default(req, vercelRes);
            return;
          } catch {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Local API unavailable.' }));
            return;
          }
        }

        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Local API route not found.' }));
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) {
    let clean = v;
    if ((clean.startsWith("'") && clean.endsWith("'")) || (clean.startsWith('"') && clean.endsWith('"'))) {
      clean = clean.slice(1, -1);
    }
    process.env[k] = clean;
  }

  return {
    plugins: [react(), devApiPlugin()],
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: {
      'process.env.NEXT_PUBLIC_GA_ID': JSON.stringify(process.env.NEXT_PUBLIC_GA_ID),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
          },
        },
      },
    },
  };
});
