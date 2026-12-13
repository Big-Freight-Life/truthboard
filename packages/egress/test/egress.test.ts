import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDnsResolver, createEgressClient, EgressError, sendPinned, type EgressDependencies, type PinnedHttpsRequest } from '../src/egress';

const PUBLIC_IP = '93.184.216.34';
const openedServers: Array<{ close(callback: (error?: Error) => void): unknown }> = [];

afterEach(async () => {
  await Promise.all(openedServers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

async function localServer(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler);
  openedServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('expected a TCP server address');
  return { port: address.port };
}

function localTransport(port: number): EgressDependencies['send'] {
  return (url, _pinnedAddress, signal) => new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port, path: url.pathname, method: 'GET', signal }, (response) => {
      resolve({
        status: response.statusCode ?? 0,
        headers: response.headers as Record<string, string | string[] | undefined>,
        body: response,
        cancel: () => { response.destroy(); },
      });
    });
    request.on('error', reject);
    request.end();
  });
}

const publicResolver: EgressDependencies['resolve'] = async () => [PUBLIC_IP];
const okResponse: EgressDependencies['send'] = async () => ({
  status: 200,
  headers: { 'content-type': 'text/plain' },
  body: [new TextEncoder().encode('ok')],
  cancel() {},
});

const blockedAnswers = [
  ['loopback IPv4', '127.0.0.1'],
  ['private IPv4', '10.0.0.1'],
  ['link-local IPv4', '169.254.1.1'],
  ['metadata IPv4', '169.254.169.254'],
  ['IPv4-mapped loopback IPv6', '::ffff:127.0.0.1'],
  ['IPv4-mapped metadata IPv6', '::ffff:a9fe:a9fe'],
] as const;

describe('fetchEgress address validation', () => {
  it.each([
    { maxBytes: -1 },
    { maxBytes: Number.NaN },
    { timeoutMs: 0 },
    { timeoutMs: Number.POSITIVE_INFINITY },
    { maxRedirects: -1 },
    { maxRedirects: 1.5 },
  ])('rejects invalid resource limits before resolving DNS: %o', async (options) => {
    let resolved = false;
    const client = createEgressClient({
      resolve: async () => { resolved = true; return [PUBLIC_IP]; },
      send: okResponse,
    });
    await expect(client('https://example.com/', options)).rejects.toMatchObject({ code: 'invalid_options' });
    expect(resolved).toBe(false);
  });

  it.each(blockedAnswers)('fails closed for %s', async (_label, address) => {
    let sent = false;
    const client = createEgressClient({
      resolve: async () => [address],
      send: async () => { sent = true; return { status: 200, headers: {}, body: [], cancel() {} }; },
    });
    await expect(client('https://example.com/')).rejects.toMatchObject({ code: 'blocked_address' });
    expect(sent).toBe(false);
  });

  it.each([
    'http://example.com/',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/plain,hello',
  ])('rejects non-HTTPS scheme %s before DNS', async (url) => {
    let resolved = false;
    const client = createEgressClient({
      resolve: async () => { resolved = true; return [PUBLIC_IP]; },
      send: okResponse,
    });
    await expect(client(url)).rejects.toBeInstanceOf(EgressError);
    expect(resolved).toBe(false);
  });

  it('requires exact caller host allowlists when supplied', async () => {
    let resolved = false;
    const client = createEgressClient({
      resolve: async () => { resolved = true; return [PUBLIC_IP]; },
      send: okResponse,
    });
    await expect(client('https://sub.example.com/', { allowedHosts: ['example.com'] })).rejects.toMatchObject({ code: 'host_not_allowlisted' });
    expect(resolved).toBe(false);
  });

  it('rejects an allowlist mismatch on a redirect before another connection', async () => {
    let sends = 0;
    const client = createEgressClient({
      resolve: publicResolver,
      send: async () => {
        sends++;
        return { status: 302, headers: { location: 'https://other.example/path' }, body: [], cancel() {} };
      },
    });
    await expect(client('https://allowed.example/', { allowedHosts: ['allowed.example'] })).rejects.toMatchObject({ code: 'host_not_allowlisted' });
    expect(sends).toBe(1);
  });
});

describe('fetchEgress pinning and redirects', () => {
  it('pins the production HTTPS socket and preserves hostname SNI', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'truthboard-egress-tls-'));
    const keyPath = join(directory, 'key.pem');
    const certificatePath = join(directory, 'certificate.pem');
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath,
      '-out', certificatePath, '-days', '1', '-subj', '/CN=pinned.test',
      '-addext', 'subjectAltName=DNS:pinned.test',
    ], { stdio: 'ignore' });
    const certificate = readFileSync(certificatePath);
    let peerAddress: string | undefined;
    let serverName: string | undefined;
    const server = createHttpsServer({ key: readFileSync(keyPath), cert: certificate }, (_request, response) => response.end('pinned'));
    server.on('secureConnection', (socket) => {
      peerAddress = socket.remoteAddress;
      serverName = typeof socket.servername === 'string' ? socket.servername : undefined;
    });
    openedServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('expected a TLS server address');
    const trustedRequest: PinnedHttpsRequest = (options, callback) =>
      httpsRequest({ ...options, ca: certificate }, callback);
    try {
      const wire = await sendPinned(
        new URL(`https://pinned.test:${address.port}/`),
        '127.0.0.1',
        new AbortController().signal,
        trustedRequest,
      );
      const text = await (async () => {
        const chunks: Uint8Array[] = [];
        for await (const chunk of wire.body) chunks.push(chunk);
        return new TextDecoder().decode(Buffer.concat(chunks));
      })();
      expect(text).toBe('pinned');
      expect(peerAddress).toBe('127.0.0.1');
      expect(serverName).toBe('pinned.test');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('awaits redirect response cancellation before opening the next connection', async () => {
    let cancellationFinished = false;
    let sends = 0;
    const client = createEgressClient({
      resolve: publicResolver,
      send: async (url) => {
        sends++;
        if (url.pathname === '/start') {
          return {
            status: 302,
            headers: { location: '/final' },
            body: [],
            cancel: async () => { await new Promise((resolve) => setTimeout(resolve, 20)); cancellationFinished = true; },
          };
        }
        expect(cancellationFinished).toBe(true);
        return { status: 200, headers: {}, body: [new TextEncoder().encode('done')], cancel() {} };
      },
    });
    await expect(client('https://source.example/start')).resolves.toMatchObject({ status: 200, bodyText: 'done' });
    expect(sends).toBe(2);
  });

  it('uses the validated answer even if a later DNS answer swaps to loopback', async () => {
    let lookups = 0;
    const addresses: string[] = [];
    const client = createEgressClient({
      resolve: async () => (++lookups === 1 ? [PUBLIC_IP] : ['127.0.0.1']),
      send: async (_url, pinnedAddress) => {
        addresses.push(pinnedAddress);
        return { status: 200, headers: {}, body: [new TextEncoder().encode('pinned')], cancel() {} };
      },
    });
    const response = await client('https://example.com/');
    expect(response.status).toBe(200);
    expect(response.bodyText).toBe('pinned');
    expect(lookups).toBe(1);
    expect(addresses).toEqual([PUBLIC_IP]);
  });

  it('re-resolves and re-pins each redirect target', async () => {
    const seen: string[] = [];
    let resolverCalls = 0;
    const client = createEgressClient({
      resolve: async (hostname) => { seen.push(hostname); resolverCalls++; return [resolverCalls === 1 ? PUBLIC_IP : '1.1.1.1']; },
      send: async (url, pinnedAddress) => {
        if (url.pathname === '/start') return { status: 302, headers: { location: 'https://target.example/final' }, body: [], cancel() {} };
        expect(pinnedAddress).toBe('1.1.1.1');
        return { status: 200, headers: {}, body: [new TextEncoder().encode('done')], cancel() {} };
      },
    });
    await expect(client('https://source.example/start')).resolves.toMatchObject({ status: 200, bodyText: 'done' });
    expect(seen).toEqual(['source.example', 'target.example']);
  });

  it('rejects redirect targets that resolve to private or metadata addresses', async () => {
    const location = await localServer((_request, response) => {
      response.writeHead(302, { location: 'https://169.254.169.254/latest/meta-data/' });
      response.end();
    });
    let sends = 0;
    const client = createEgressClient({ resolve: publicResolver, send: async (url, ip, signal) => {
      sends++;
      return localTransport(location.port)(url, ip, signal);
    } });
    await expect(client('https://source.example/redirect')).rejects.toMatchObject({ code: 'ip_literal_host' });
    expect(sends).toBe(1);
  });

  it('rejects DNS rebinding answers if any answer is private', async () => {
    const client = createEgressClient({
      resolve: async () => [PUBLIC_IP, '169.254.169.254'],
      send: okResponse,
    });
    await expect(client('https://example.com/')).rejects.toMatchObject({ code: 'blocked_address' });
  });
});

describe('fetchEgress response limits', () => {
  it('cancels a pending DNS resolver when the overall timeout fires', async () => {
    let cancelCalls = 0;
    const pendingRejects: Array<(error: Error) => void> = [];
    const resolve = createDnsResolver(() => ({
      resolve4: () => new Promise<string[]>((_resolve, reject) => pendingRejects.push(reject)),
      resolve6: () => new Promise<string[]>((_resolve, reject) => pendingRejects.push(reject)),
      cancel: () => {
        cancelCalls++;
        for (const reject of pendingRejects) reject(Object.assign(new Error('cancelled'), { code: 'ECANCELLED' }));
      },
    }));
    const client = createEgressClient({
      resolve,
      send: okResponse,
    });
    await expect(client('https://slow-dns.example/', { timeoutMs: 20 })).rejects.toMatchObject({ code: 'timeout' });
    expect(cancelCalls).toBe(1);
  });

  it('cancels a still-pending address-family query when its sibling fails', async () => {
    let cancelCalls = 0;
    let siblingCancelled = false;
    let rejectSibling: ((error: Error) => void) | undefined;
    const resolve = createDnsResolver(() => ({
      resolve4: async () => { throw Object.assign(new Error('no such host'), { code: 'ENOTFOUND' }); },
      resolve6: () => new Promise<string[]>((_resolve, reject) => { rejectSibling = reject; }),
      cancel: () => {
        cancelCalls++;
        siblingCancelled = true;
        rejectSibling?.(Object.assign(new Error('cancelled'), { code: 'ECANCELLED' }));
      },
    }));
    await expect(resolve('missing.example', new AbortController().signal)).rejects.toMatchObject({ code: 'dns_failed' });
    expect(cancelCalls).toBe(1);
    expect(siblingCancelled).toBe(true);
  });

  it('rejects an oversized Content-Length before reading the response body', async () => {
    let bodyRead = false;
    const client = createEgressClient({
      resolve: publicResolver,
      send: async () => ({
        status: 200,
        headers: { 'content-length': '6' },
        body: { async *[Symbol.asyncIterator]() { bodyRead = true; yield new TextEncoder().encode('123456'); } },
        cancel() {},
      }),
    });
    await expect(client('https://large.example/', { maxBytes: 5 })).rejects.toMatchObject({ code: 'response_too_large' });
    expect(bodyRead).toBe(false);
  });

  it('clamps oversized byte and redirect limits to hard ceilings', async () => {
    const oversizedChunk = new Uint8Array(5 * 1_048_576 + 1);
    const sizeClient = createEgressClient({
      resolve: publicResolver,
      send: async () => ({ status: 200, headers: {}, body: [oversizedChunk], cancel() {} }),
    });
    await expect(sizeClient('https://large.example/', { maxBytes: Number.MAX_SAFE_INTEGER })).rejects.toMatchObject({ code: 'response_too_large' });

    let sends = 0;
    const redirectClient = createEgressClient({
      resolve: publicResolver,
      send: async () => { sends++; return { status: 302, headers: { location: '/again' }, body: [], cancel() {} }; },
    });
    await expect(redirectClient('https://redirect.example/', { maxRedirects: Number.MAX_SAFE_INTEGER })).rejects.toMatchObject({ code: 'too_many_redirects' });
    expect(sends).toBe(6);
  });

  it('returns an error when the outbound transport fails', async () => {
    const client = createEgressClient({
      resolve: publicResolver,
      send: async () => { throw new Error('connection reset'); },
    });
    await expect(client('https://unavailable.example/')).rejects.toMatchObject({ code: 'request_failed' });
  });

  it('stops an oversized streamed response from a local test server', async () => {
    const location = await localServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.write('1234');
      response.end('5678');
    });
    const client = createEgressClient({ resolve: publicResolver, send: localTransport(location.port) });
    await expect(client('https://large.example/', { maxBytes: 5 })).rejects.toMatchObject({ code: 'response_too_large' });
  });

  it('times out a slow local test server and aborts its socket', async () => {
    let disconnected = false;
    const location = await localServer((request, response) => {
      request.on('close', () => { disconnected = true; });
      setTimeout(() => { if (!response.destroyed) response.end('late'); }, 200);
    });
    const client = createEgressClient({ resolve: publicResolver, send: localTransport(location.port) });
    await expect(client('https://slow.example/', { timeoutMs: 30 })).rejects.toMatchObject({ code: 'timeout' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(disconnected).toBe(true);
  });
});
