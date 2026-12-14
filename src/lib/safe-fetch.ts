import dns from 'dns/promises';
import net from 'net';

export class ProxyError extends Error {
  constructor(message: string, public status: number = 400) {
    super(message);
  }
}

const MAX_REDIRECTS = 5;
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const TIMEOUT_MS = 10_000;

function isPrivateIPv4(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return /^(fc|fd|fe[89ab])/.test(lower); // ULA and link-local
}

/** Rejects non-http(s) URLs and hosts that resolve to private/internal addresses (SSRF guard). */
export async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ProxyError('Only http(s) URLs are supported');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new ProxyError('This address is not allowed', 403);
    return;
  }
  if (!host || host.split('.').length < 2) {
    throw new ProxyError('Invalid hostname in URL');
  }
  let addresses: { address: string }[];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new ProxyError('Hostname cannot be resolved');
  }
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateIp(address))) {
    throw new ProxyError('This address is not allowed', 403);
  }
}

async function readBody(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw new ProxyError('Page is too large', 413);
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new ProxyError('Page is too large', 413);
    }
    chunks.push(value);
  }
  const charset = /charset=([^;]+)/i.exec(response.headers.get('content-type') || '')?.[1]?.trim();
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset || 'utf-8');
  } catch {
    decoder = new TextDecoder('utf-8');
  }
  return decoder.decode(Buffer.concat(chunks));
}

/** Fetches HTML following redirects manually so every hop is validated. */
export async function fetchHtml(
  startUrl: string,
  headers: HeadersInit,
  retries = 2,
): Promise<{ html: string; finalUrl: URL }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      let current = new URL(startUrl);
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        await assertPublicUrl(current);
        const response = await fetch(current, {
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
          current = new URL(response.headers.get('location')!, current);
          continue;
        }
        if (!response.ok) {
          throw new ProxyError(`Remote server responded with ${response.status}`, 502);
        }
        const type = response.headers.get('content-type') || '';
        if (type && !/html|xml/i.test(type)) {
          throw new ProxyError('URL does not point to a web page', 415);
        }
        return { html: await readBody(response), finalUrl: current };
      }
      throw new ProxyError('Too many redirects', 502);
    } catch (error) {
      if (error instanceof ProxyError && error.status < 500 && error.status !== 502) throw error;
      lastError = error;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastError instanceof ProxyError ? lastError : new ProxyError('Failed to fetch content', 502);
}
