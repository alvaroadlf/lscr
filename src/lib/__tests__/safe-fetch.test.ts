import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('dns/promises', () => ({
  default: {
    lookup: vi.fn(async (host: string) => {
      const map: Record<string, string> = {
        'public.test': '93.184.216.34',
        'internal.test': '10.0.0.5',
        'meta.test': '169.254.169.254',
        'v6.test': '::1',
        'mapped.test': '::ffff:127.0.0.1',
        'cnet.test': '192.0.66.145',
      };
      if (!map[host]) throw new Error('ENOTFOUND');
      return [{ address: map[host], family: map[host].includes(':') ? 6 : 4 }];
    }),
  },
}));

import { assertPublicUrl, fetchHtml } from '../safe-fetch';

afterEach(() => vi.unstubAllGlobals());

describe('assertPublicUrl', () => {
  it.each(['http://127.0.0.1/', 'http://10.1.2.3/', 'http://192.168.1.1/', 'http://172.16.0.1/', 'http://169.254.169.254/', 'http://[::1]/', 'http://0.0.0.0/', 'http://100.64.0.1/'])(
    'blocks %s',
    async (u) => {
      await expect(assertPublicUrl(new URL(u))).rejects.toMatchObject({ status: 403 });
    },
  );
  it.each(['http://internal.test/', 'http://meta.test/', 'http://v6.test/', 'http://mapped.test/'])('blocks names resolving to private IPs: %s', async (u) => {
    await expect(assertPublicUrl(new URL(u))).rejects.toMatchObject({ status: 403 });
  });
  it('allows public hosts, including 192.0.66.x', async () => {
    await expect(assertPublicUrl(new URL('https://public.test/'))).resolves.toBeUndefined();
    await expect(assertPublicUrl(new URL('https://cnet.test/'))).resolves.toBeUndefined();
  });
  it('rejects other protocols, unresolvable and single-label hosts', async () => {
    await expect(assertPublicUrl(new URL('file:///etc/passwd'))).rejects.toThrow(/http/);
    await expect(assertPublicUrl(new URL('ftp://public.test/'))).rejects.toThrow(/http/);
    await expect(assertPublicUrl(new URL('https://nope.test/'))).rejects.toThrow(/resolved/);
    await expect(assertPublicUrl(new URL('http://localhost/'))).rejects.toThrow(/hostname/);
  });
});

const res = (body: string, init: ResponseInit & { headers?: Record<string, string> } = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

describe('fetchHtml', () => {
  it('returns html and final url', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res('<p>hi</p>')));
    const r = await fetchHtml('https://public.test/a', {}, 1);
    expect(r.html).toBe('<p>hi</p>');
    expect(r.finalUrl.href).toBe('https://public.test/a');
  });
  it('follows redirects but blocks redirects into private networks', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://internal.test/admin' } }));
    vi.stubGlobal('fetch', f);
    await expect(fetchHtml('https://public.test/a', {}, 1)).rejects.toMatchObject({ status: 403 });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('follows a valid redirect and resolves relative locations', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: '/b' } }))
      .mockResolvedValueOnce(res('ok'));
    vi.stubGlobal('fetch', f);
    const r = await fetchHtml('https://public.test/a', {}, 1);
    expect(r.finalUrl.href).toBe('https://public.test/b');
  });
  it('stops redirect loops', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: '/loop' } })));
    await expect(fetchHtml('https://public.test/a', {}, 1)).rejects.toThrow(/redirect/i);
  });
  it('rejects non-html and oversized responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res('{}', { headers: { 'content-type': 'application/json' } })));
    await expect(fetchHtml('https://public.test/a', {}, 1)).rejects.toMatchObject({ status: 415 });
    vi.stubGlobal('fetch', vi.fn(async () => res('x', { headers: { 'content-type': 'text/html', 'content-length': String(10 * 1024 * 1024) } })));
    await expect(fetchHtml('https://public.test/a', {}, 1)).rejects.toMatchObject({ status: 413 });
  });
  it('reports upstream errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 })));
    await expect(fetchHtml('https://public.test/a', {}, 1)).rejects.toMatchObject({ status: 502 });
  });
});
