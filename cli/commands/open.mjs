import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, extname } from 'node:path';
import { guardedWrite, readBpmnSource } from '../io.mjs';

const site = new URL('../../workbench/', import.meta.url);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const maxBytes = 32 * 1024 * 1024;

export async function startWorkbench(api, path) {
  if (!/\.bpmn$/i.test(path)) throw new RangeError('Expected a .bpmn file');
  const file = await realpath(path);
  if (!/\.bpmn$/i.test(file)) throw new RangeError('Expected a .bpmn target');
  async function load() {
    const { bytes, xml, revision } = await readBpmnSource(file);
    if (bytes.length > maxBytes || !Buffer.from(xml).equals(bytes) ||
        /^\uFEFF?<\?xml[^>]*encoding\s*=\s*["'](?!utf-8["'])/i.test(xml)) {
      throw new Error('Expected UTF-8 BPMN up to 32 MiB');
    }
    api.parse(xml);
    return { xml, revision, name: basename(file) };
  }
  await load();
  await readFile(new URL('index.html', site));
  const key = randomBytes(32).toString('hex');
  let origin;
  const server = createServer(async (req, res) => {
    const send = (status, value, type = 'application/json') => {
      res.writeHead(status, {
        'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(value) : value);
    };
    try {
      if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin))
        return send(403, {});
      if (req.url === '/document') {
        if (req.headers.authorization !== 'Bearer ' + key) return send(403, {});
        if (req.method === 'GET') return send(200, await load());
        if (req.method !== 'PUT' || req.headers.origin !== origin) return send(403, {});
        const expected = req.headers['if-match'];
        if (!/^"sha256:[a-f0-9]{64}"$/.test(expected ?? '')) return send(428, {});
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > maxBytes) return send(413, {});
          chunks.push(chunk);
        }
        const xml = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
        api.parse(xml);
        const result = await guardedWrite(file, xml, file, expected.slice(1, -1));
        if (result.exitCode) return send(409, result.output);
        return send(200, { revision: result.revision });
      }
      const asset = req.url === '/' ? 'index.html' : req.url.slice(1);
      if (req.method !== 'GET' || (asset !== 'index.html' && !/^assets\/[\w.-]+\.(js|css|wasm)$/.test(asset)))
        return send(404, {});
      return send(200, await readFile(new URL(asset, site)), types[extname(asset)]);
    } catch (error) {
      send(error.code === 'EEXIST' ? 409 : 400, { error: 'Unable to read or save document' });
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  return { server, url: origin + '/#local=' + key };
}

export async function runOpen(api, args) {
  const files = args.filter(arg => arg !== '--no-browser');
  if (files.length !== 1 || files[0].startsWith('-'))
    return { exitCode: 2, error: 'Usage: bpmn open <file.bpmn> [--no-browser]' };
  const { url } = await startWorkbench(api, files[0]);
  if (!args.includes('--no-browser')) {
    const [program, ...options] = process.platform === 'darwin' ? ['open'] :
      process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler'] : ['xdg-open'];
    const child = spawn(program, [...options, url], { stdio: 'ignore' });
    child.on('error', () => process.stderr.write('Open the printed URL in a local browser.\n'));
    child.unref();
  }
  return { exitCode: 0, text: url };
}
