import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import { buildReader, removeAds, removeClutter } from './clean';

export type Mode = 'clean' | 'reader';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PAYWALL_SELECTORS = [
  '.paywall', '.subscription-wall', '.premium-overlay', '.login-required', '.register-wall',
  '.signup-modal', '.modal-backdrop', '.overlay-mask', '.popup-container', '.banner-adblock',
  '.content-wall', '.suscripcion-overlay', '.abono-modal', '.plus-wall', '.pro-banner',
  '.subscriber-only', '.premium-content-gate',
  '[data-paywall="true"]', '[data-subscription="required"]', '[data-premium="overlay"]',
  '[data-testid="paywall-overlay"]', '[data-testid="subscription-modal"]', '[data-cookieconsent]',
  'div[class*="cookie"]', 'div[class*="consent"]', 'div[id*="cookie"]', 'div[id*="consent"]',
  'div[aria-label*="cookie" i]', 'div[role="alert"]',
];

/** Removes matches unless they wrap the actual article, so a loose class name never wipes the page. */
function safeRemove($: CheerioAPI, selectors: string[]): void {
  $(selectors.join(',')).each((_, el) => {
    const $el = $(el);
    if ($el.is('html, head, body, main, article') || $el.find('article, h1, main').length || $el.find('p').length >= 6) return;
    $el.remove();
  });
}

function extractArticleBody($: CheerioAPI): { body: string; headline: string } {
  let body = '';
  let headline = '';
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const json = JSON.parse($(el).text() || '{}');
      const items: unknown[] = Array.isArray(json) ? json : json['@graph'] ? json['@graph'] : [json];
      for (const raw of items) {
        const item = raw as Record<string, unknown>;
        const type = item['@type'];
        const types = Array.isArray(type) ? type : [type];
        if (types.some((t) => t === 'NewsArticle' || t === 'Article' || t === 'ReportageNewsArticle') && typeof item.articleBody === 'string' && item.articleBody.length > 200) {
          body = item.articleBody;
          headline = typeof item.headline === 'string' ? item.headline : '';
          return false;
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  });
  return { body, headline };
}

function injectArticleBody($: CheerioAPI, articleBody: string, headline: string): void {
  const paragraphs = articleBody
    .split(/\n{1,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('');
  const container = `<div id="lscr-bypass-content" style="max-width:48rem;margin:0 auto;padding:2rem 1rem;text-align:left;font:1.15rem/1.7 Georgia,serif;color:#111;background:#fff"><div style="text-align:center;margin-bottom:1.5rem"><span style="display:inline-block;border-radius:9999px;background:#ecfdf5;color:#047857;padding:.5rem 1.25rem;font:500 .875rem system-ui,sans-serif">🔓 Full article recovered by <strong>{lscr}</strong></span></div><article>${headline && !$('h1').length ? `<h1 style="font:700 2rem/1.2 system-ui,sans-serif;margin:0 0 1rem">${escapeHtml(headline)}</h1>` : ''}${paragraphs}</article></div>`;

  $('article, [role="main"]').not(':has(h1)').remove();
  $('.voc-d p').remove();
  const anchor = $('.voc-author').last().length ? $('.voc-author').last() : $('header').first().length ? $('header').first() : null;
  if ($('.voc-author').length) anchor!.after(container);
  else if (anchor) anchor.after(container);
  else if ($('h1').first().length) $('h1').first().parent().after(container);
  else $('body').prepend(container);
}

function stripExecutable($: CheerioAPI): void {
  $('script, iframe, frame, frameset, object, embed, applet, noscript, base').remove();
  $('meta[http-equiv="refresh" i]').remove();
  $('*').contents().filter((_, n) => n.type === 'comment').remove();
  $.root().contents().filter((_, n) => n.type === 'comment').remove();
  $('*').each((_, el) => {
    const attribs = (el as { attribs?: Record<string, string> }).attribs || {};
    for (const [name, value] of Object.entries(attribs)) {
      const n = name.toLowerCase();
      if (n.startsWith('on')) {
        $(el).removeAttr(name);
      } else if (
        ['href', 'src', 'action', 'formaction', 'xlink:href', 'srcdoc', 'data'].includes(n) &&
        /^(javascript|vbscript|data:text\/html)/i.test(value.replace(/[\u0000- ]/g, ''))
      ) {
        $(el).removeAttr(name);
      }
    }
  });
  $('form').each((_, el) => {
    $(el).removeAttr('action').attr('onsubmit', 'return false');
  });
  $('[onsubmit]').removeAttr('onsubmit');
}

function promoteLazyMedia($: CheerioAPI): void {
  $('img, source, video').each((_, el) => {
    const $el = $(el);
    const lazySrc = $el.attr('data-src') || $el.attr('data-lazy-src') || $el.attr('data-original') || $el.attr('data-lazy');
    const current = $el.attr('src');
    if (lazySrc && (!current || current.startsWith('data:'))) $el.attr('src', lazySrc);
    const lazySet = $el.attr('data-srcset') || $el.attr('data-lazy-srcset');
    if (lazySet) $el.attr('srcset', lazySet);
    $el.removeAttr('loading');
    $el.removeAttr('hidden');
  });
}

const SKIP_URL = /^(#|data:|blob:|about:|mailto:|tel:|javascript:)/i;

function makeAbsolute(value: string, base: URL): string {
  const v = value.trim();
  if (!v || SKIP_URL.test(v)) return value;
  try {
    return new URL(v, base).href;
  } catch {
    return value;
  }
}

function absolutizeCss(css: string, base: URL): string {
  return css
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, q: string, u: string) => `url(${q}${makeAbsolute(u, base)}${q})`)
    .replace(/@import\s+(['"])([^'"]+)\1/gi, (_m, q: string, u: string) => `@import ${q}${makeAbsolute(u, base)}${q}`);
}

/** The page ends up in a sandboxed srcdoc, so every relative URL must be made absolute. */
function absolutizeUrls($: CheerioAPI, base: URL): void {
  $('[src], [data-src], [poster], link[href]').each((_, el) => {
    const $el = $(el);
    for (const attr of ['src', 'data-src', 'poster']) {
      const v = $el.attr(attr);
      if (v) $el.attr(attr, makeAbsolute(v, base));
    }
    if (el.type === 'tag' && el.name === 'link') {
      const v = $el.attr('href');
      if (v) $el.attr('href', makeAbsolute(v, base));
    }
  });
  $('[srcset], [data-srcset]').each((_, el) => {
    const $el = $(el);
    for (const attr of ['srcset', 'data-srcset']) {
      const v = $el.attr(attr);
      if (!v) continue;
      $el.attr(
        attr,
        v.split(',').map((c) => {
          const [u, ...rest] = c.trim().split(/\s+/);
          return [makeAbsolute(u, base), ...rest].join(' ');
        }).join(', '),
      );
    }
  });
  $('style').each((_, el) => {
    $(el).text(absolutizeCss($(el).text(), base));
  });
  $('[style*="url("]').each((_, el) => {
    $(el).attr('style', absolutizeCss($(el).attr('style') || '', base));
  });
}

function proxyLinks($: CheerioAPI, base: URL, mode: Mode): void {
  $('a[href], area[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (/^(#|mailto:|tel:)/i.test(href.trim())) return;
    try {
      const abs = new URL(href.trim(), base);
      if (abs.protocol === 'http:' || abs.protocol === 'https:') {
        const extra = mode === 'reader' ? '&mode=reader' : '';
        $(el).attr('href', `/proxy?url=${encodeURIComponent(abs.href)}${extra}`);
        $(el).attr('target', '_top');
        $(el).removeAttr('ping');
      }
    } catch {
      $(el).removeAttr('href');
    }
  });
}

const BADGE_STYLE =
  'position:fixed;bottom:0;right:1rem;z-index:2147483647;padding:.5rem 1rem;background:#6ee7b7;border:1px solid #10b981;border-bottom:none;border-radius:.5rem .5rem 0 0;font:.875rem/1.25rem system-ui,sans-serif;color:#374151;box-shadow:0 -4px 6px -1px rgba(0,0,0,.1)';

export interface ProcessOptions {
  finalUrl: URL;
  targetUrl: string;
  mode?: Mode;
  archived?: boolean;
}

/** Turns raw remote HTML into a safe, clean document meant for a sandboxed iframe. */
export function processPage(html: string, { finalUrl, targetUrl, mode = 'clean', archived = false }: ProcessOptions): string {
  const $ = cheerio.load(html);
  const { body: articleBody, headline } = extractArticleBody($);
  if (articleBody) injectArticleBody($, articleBody, headline);

  stripExecutable($);
  safeRemove($, PAYWALL_SELECTORS);
  removeAds($);
  removeClutter($);
  promoteLazyMedia($);

  if (mode === 'reader') {
    // Reader output is rebuilt from scratch from text/img only, so it is safe by construction.
    return buildReader($, finalUrl, `/proxy?url=${encodeURIComponent(targetUrl)}`);
  }

  absolutizeUrls($, finalUrl);
  proxyLinks($, finalUrl, mode);

  $('head').prepend('<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">');
  $('body').append(
    `<div style="${BADGE_STYLE}"><strong>${archived ? 'Archived copy · ' : ''}<a href="/proxy?url=${encodeURIComponent(targetUrl)}&amp;mode=reader" target="_top" style="color:inherit;margin-right:.75rem">Reader view</a>Cleaned by <a href="https://lscr.xyz" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">{lscr}</a></strong></div>`,
  );
  return $.html();
}
