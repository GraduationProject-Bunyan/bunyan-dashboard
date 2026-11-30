import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import domain, { empty } from '../server/domain.mjs';

const port = Number(process.env.PORT || 8888);
const distDir = join(process.cwd(), 'dist');
const envPath = join(process.cwd(), '.env');
const localDbPath = join(process.cwd(), 'database', 'local-dashboard.json');

const placeholders = new Set([
  'https://YOUR_PROJECT.supabase.co',
  'YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY',
  'YOUR_SERVER_ONLY_SERVICE_ROLE_OR_SECRET_KEY',
  'your-admin@example.com',
]);

async function loadRuntimeEnv() {
  let fileEnv = {};
  try {
    const raw = await readFile(envPath, 'utf8');
    fileEnv = parseEnv(raw);
  } catch {
    // .env does not exist yet
  }
  const merged = { ...process.env, ...fileEnv };
  for (const [key, value] of Object.entries(merged)) {
    if (typeof value === 'string' && placeholders.has(value.trim())) {
      merged[key] = '';
    }
  }
  const dashMatch = /^https:\/\/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i.exec(merged.SUPABASE_URL?.trim() || '');
  if (dashMatch) merged.SUPABASE_URL = `https://${dashMatch[1]}.supabase.co`;
  merged.BUNYAN_ADMIN_EMAIL = merged.BUNYAN_ADMIN_EMAIL?.trim() || 'eng.m.alsayed.it@gmail.com';
  return merged;
}

async function readLocalRow(env) {
  try {
    const raw = await readFile(localDbPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.revision === 'number' && typeof parsed.data === 'string') {
      return parsed;
    }
  } catch {
    // Try initial one-time pull from Supabase if online, otherwise seed locally
  }

  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const res = await Promise.race([
        client.from('bunyan_dashboard').select('revision,data').eq('id', 1).maybeSingle(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
      ]);
      if (res?.data?.data) {
        const row = { revision: res.data.revision || 0, data: res.data.data };
        await writeLocalRow(row);
        return row;
      }
    } catch {
      // Offline or unreachable — fall back to local seed
    }
  }

  const initial = { revision: 0, data: JSON.stringify(empty) };
  await writeLocalRow(initial);
  return initial;
}

async function writeLocalRow(row) {
  await mkdir(dirname(localDbPath), { recursive: true });
  await writeFile(localDbPath, JSON.stringify(row, null, 2), 'utf8');
}

function mirrorToSupabaseAsync(env, row) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    client.from('bunyan_dashboard').upsert({
      id: 1,
      revision: row.revision,
      data: row.data,
    }, { onConflict: 'id' }).then(() => {}).catch(() => {});
  } catch {
    // Offline — ignore
  }
}

function createLocalDatabase(env) {
  return {
    prepare(sql) {
      return statement([]);
      function statement(parameters) {
        return {
          bind: (...values) => statement(values),
          async first() {
            if (sql !== 'SELECT revision, data FROM dashboard WHERE id = 1') throw new Error('Unsupported query');
            return await readLocalRow(env);
          },
          async run() {
            if (sql === 'INSERT OR IGNORE INTO dashboard (id, revision, data) VALUES (1, 0, ?)') {
              const current = await readLocalRow(env);
              if (!current) {
                const row = { revision: 0, data: parameters[0] };
                await writeLocalRow(row);
                mirrorToSupabaseAsync(env, row);
              }
              return { meta: { changes: 0 } };
            }
            if (sql === 'UPDATE dashboard SET revision = revision + 1, data = ? WHERE id = 1 AND revision = ?') {
              const current = await readLocalRow(env);
              if (current.revision !== parameters[1]) return { meta: { changes: 0 } };
              const updated = { revision: parameters[1] + 1, data: parameters[0] };
              await writeLocalRow(updated);
              mirrorToSupabaseAsync(env, updated);
              return { meta: { changes: 1 } };
            }
            throw new Error('Unsupported mutation');
          },
        };
      }
    },
  };
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

const server = createServer(async (req, res) => {
  try {
    const origin = `http://${req.headers.host || `localhost:${port}`}`;
    const url = new URL(req.url || '/', origin);

    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/functions/api/')) {
      const env = await loadRuntimeEnv();
      const endpoint = url.pathname.startsWith('/.netlify/functions/api/')
        ? url.pathname.slice('/.netlify/functions/api/'.length)
        : url.pathname.slice('/api/'.length);

      if (endpoint === 'config') {
        const body = JSON.stringify({
          mode: 'local',
          url: env.SUPABASE_URL || '',
          anonKey: env.SUPABASE_ANON_KEY || '',
          adminEmail: env.BUNYAN_ADMIN_EMAIL,
        });
        res.writeHead(200, { ...noStore, 'Content-Type': 'application/json; charset=utf-8' }).end(body);
        return;
      }

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;

      const localRole = (req.headers['x-bunyan-local-user'] || 'admin').toString().trim();
      const headers = new Headers(req.headers);
      for (const name of [...headers.keys()]) {
        if (name.toLowerCase().startsWith('oai-')) headers.delete(name);
      }
      headers.set('oai-authenticated-user-id', 'local-' + localRole);
      if (localRole === 'admin' || !localRole) {
        headers.set('oai-authenticated-user-email', env.BUNYAN_ADMIN_EMAIL);
        headers.set('oai-authenticated-user-full-name', encodeURIComponent('مدير اللوحة (وضع محلي)'));
        headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf8');
      } else {
        headers.set('oai-authenticated-user-member-id', localRole);
        headers.set('oai-authenticated-user-email', `${localRole}@local.bunyan`);
      }

      const forwarded = new Request(new URL('/api/' + endpoint, url), {
        method: req.method,
        headers,
        body,
      });

      const webRes = await domain.fetch(forwarded, {
        DB: createLocalDatabase(env),
        BUNYAN_ADMIN_EMAIL: env.BUNYAN_ADMIN_EMAIL,
        GITHUB_TOKEN: env.GITHUB_TOKEN,
        LOCAL_MODE: true,
      });
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await webRes.arrayBuffer()));
      return;
    }

    const relativePath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const safePath = resolve(distDir, relativePath);
    if (safePath !== distDir && !safePath.startsWith(distDir + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    const content = await readFile(safePath);
    res.writeHead(200, {
      'Content-Type': mimeTypes[extname(safePath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(content);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Internal Server Error');
  }
});

server.listen(port, () => {
  console.log(`Bunyan local offline-capable server running at http://localhost:${port}`);
});
