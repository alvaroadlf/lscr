import { NextRequest, NextResponse } from 'next/server';
import { fetchHtml, ProxyError } from '@/lib/safe-fetch';
import { allow } from '@/lib/rate-limit';
import { TtlCache } from '@/lib/cache';
import { processPage, type Mode } from '@/lib/process';

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const GOOGLEBOT_UA = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.6533.119 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

// Ordered strategies: the first one that returns a usable page wins.
const STRATEGIES: { name: string; headers: Record<string, string> }[] = [
  { name: 'google-referer', headers: { 'User-Agent': CHROME_UA, Accept: BROWSER_ACCEPT, 'Accept-Language': 'en-US,en;q=0.9', Referer: 'https://www.google.com/' } },
  { name: 'googlebot', headers: { 'User-Agent': GOOGLEBOT_UA, Accept: BROWSER_ACCEPT, Referer: 'https://www.google.com/' } },
  { name: 'twitter', headers: { 'User-Agent': 'Twitterbot/1.0', Accept: BROWSER_ACCEPT } },
];
const GOOGLEBOT_FIRST = ['nytimes.com', 'ft.com', 'washingtonpost.com'];

const hasUsableContent = (html: string) => html.replace(/<[^>]+>/g, '').trim().length > 500;

async function fetchWithStrategies(targetUrl: string): Promise<{ html: string; finalUrl: URL; archived: boolean }> {
  const host = new URL(targetUrl).hostname;
  const order = GOOGLEBOT_FIRST.some((s) => host === s || host.endsWith(`.${s}`))
    ? [STRATEGIES[1], STRATEGIES[0], STRATEGIES[2]]
    : STRATEGIES;
  let lastError: unknown;
  let shortResult: { html: string; finalUrl: URL; archived: boolean } | null = null;
  for (const strategy of order) {
    try {
      const result = await fetchHtml(targetUrl, strategy.headers, 1);
      if (hasUsableContent(result.html)) return { ...result, archived: false };
      shortResult ??= { ...result, archived: false };
    } catch (error) {
      if (error instanceof ProxyError && /not allowed|Invalid|resolved|Only http/i.test(error.message)) throw error;
      lastError = error;
    }
  }
  if (shortResult && shortResult.html.length > 0 && !/paywall|subscribe|subscri|suscr/i.test(shortResult.html)) return shortResult;
  // Last resort: latest Wayback Machine snapshot.
  try {
    const result = await fetchHtml(`https://web.archive.org/web/2id_/${targetUrl}`, STRATEGIES[0].headers, 1);
    if (hasUsableContent(result.html)) return { ...result, finalUrl: new URL(targetUrl), archived: true };
  } catch {
    // fall through
  }
  if (shortResult) return shortResult;
  throw lastError instanceof ProxyError ? lastError : new ProxyError('Could not retrieve this page', 502);
}

const pageCache = new TtlCache<string>(100, 5 * 60_000);
const CACHE_HEADERS = { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' };

export async function GET(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
    if (!allow(ip)) {
      return NextResponse.json({ error: 'Too many requests, slow down' }, { status: 429, headers: { 'Retry-After': '60' } });
    }
    const url = request.nextUrl.searchParams.get('url')?.trim();
    if (!url || url === '/:path*') {
      return NextResponse.json({ error: 'URL parameter is required' }, { status: 400 });
    }

    // Default to https:// if protocol is missing, and clean duplicate slashes
    let targetUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    targetUrl = targetUrl.replace(/(https?:\/\/)\/+/g, '$1');

    try {
      new URL(targetUrl);
    } catch {
      return NextResponse.json({ error: 'Invalid URL format' }, { status: 400 });
    }

    const mode: Mode = request.nextUrl.searchParams.get('mode') === 'reader' ? 'reader' : 'clean';
    const cacheKey = `${mode}:${targetUrl}`;
    const cached = pageCache.get(cacheKey);
    if (cached) return NextResponse.json({ html: cached }, { headers: CACHE_HEADERS });

    const { html, finalUrl, archived } = await fetchWithStrategies(targetUrl);
    const processed = processPage(html, { finalUrl, targetUrl, mode, archived });
    pageCache.set(cacheKey, processed);
    return NextResponse.json({ html: processed }, { headers: CACHE_HEADERS });
  } catch (error) {
    if (error instanceof ProxyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Proxy error:', error);
    return NextResponse.json({ error: 'Failed to fetch content' }, { status: 500 });
  }
}