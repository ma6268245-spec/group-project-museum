import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

try {
  loadEnvFile(fileURLToPath(new URL('./.env', import.meta.url)));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const projectUrl = process.env.SUPABASE_URL?.trim();
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
let supabaseConfig = null;
if (projectUrl || publishableKey) {
  const url = URL.parse(projectUrl ?? '');
  const isOrigin = url && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
  const isSupported = url && (url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
  if (!isOrigin || !isSupported || !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(publishableKey ?? '')) {
    throw new Error('Set SUPABASE_URL to the project origin and SUPABASE_PUBLISHABLE_KEY to its publishable key.');
  }
  supabaseConfig = { url: url.origin, publishableKey };
}
const assets = new Map([
  ['/', ['./public/index.html', 'text/html; charset=utf-8']],
  ['/replay.js', ['./public/replay.js', 'text/javascript; charset=utf-8']],
  ['/account', ['./public/account.html', 'text/html; charset=utf-8']],
  ['/exhibit', ['./public/exhibit.html', 'text/html; charset=utf-8']],
  ['/exhibit.js', ['./public/exhibit.js', 'text/javascript; charset=utf-8']],
  ['/exhibit-content.js', ['./public/exhibit-content.js', 'text/javascript; charset=utf-8']],
  ['/workspace', ['./public/workspace.html', 'text/html; charset=utf-8']],
  ['/gallery-motion.mp4', ['./public/gallery-motion.mp4', 'video/mp4']],
  ['/gallery-motion.png', ['./public/gallery-motion.png', 'image/png']],
  ['/styles.css', ['./public/styles.css', 'text/css; charset=utf-8']],
  ['/progress-chart.js', ['./public/progress-chart.js', 'text/javascript; charset=utf-8']],
  ['/domain.js', ['./public/domain.js', 'text/javascript; charset=utf-8']],
  ['/account.js', ['./public/account.js', 'text/javascript; charset=utf-8']],
  ['/workspace.js', ['./public/workspace.js', 'text/javascript; charset=utf-8']],
  ['/vendor/supabase.js', ['./node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'text/javascript; charset=utf-8']],
]);
const port = Number(process.env.PORT || 4173);
const address = 'http://127.0.0.1:' + port;
const openOnWindows = process.platform === 'win32' && process.argv.includes('--open');
function openWorkspace() {
  execFile('rundll32.exe', ['url.dll,FileProtocolHandler', address + '/workspace'], { windowsHide: true }, error => {
    if (error) console.log('Open ' + address + '/workspace in your browser.');
  });
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  if (pathname === '/config.json') {
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : JSON.stringify({ supabase: supabaseConfig }));
    return;
  }
  const asset = assets.get(pathname);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }
  try {
    const contents = await readFile(new URL(asset[0], import.meta.url));
    response.writeHead(200, {'Content-Type': asset[1], 'X-Content-Type-Options': 'nosniff'});
    response.end(request.method === 'HEAD' ? undefined : contents);
  } catch {
    response.writeHead(500).end('Unable to read the requested asset.');
  }
});

server.on('error', async error => {
  if (error.code === 'EADDRINUSE' && openOnWindows) {
    try {
      const response = await fetch(address + '/workspace', { signal: AbortSignal.timeout(2000) });
      if (response.ok && (await response.text()).includes('<title>Workspace | Group Project Museum</title>')) {
        console.log('Group Project Museum is already running.');
        openWorkspace();
        return;
      }
    } catch {
      // The occupied port is reported below.
    }
  }
  console.error(error.code === 'EADDRINUSE' ? address + ' is already in use.' : error.message);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(address + '/workspace');
  if (openOnWindows) openWorkspace();
});
