import type { CheerioAPI } from 'cheerio';

// Class/id tokens that reliably mean "advertising" (token-based to avoid matching "header", "shadow", "download"...).
const AD_TOKEN =
  /(^|[-_\s])(ad|ads|adv|advert|adverts|advertisement|advertising|adslot|adunit|adwrapper|adcontainer|adbox|adbanner|sponsored|sponsor|promoted|publi|publicidad|publicitat|anuncio|anuncios|taboola|outbrain|dfp|gpt|admanager|ad-slot|ad-unit|native-ad|google-ad|billboard)([-_\s\d]|$)/i;

const CLUTTER_TOKEN =
  /(^|[-_\s])(newsletter|subscribe|subscription|suscripcion|suscribete|popup|pop-up|modal|interstitial|overlay|sticky-bar|push-notification|notification-prompt|cookie|cookies|consent|gdpr|cmp|onetrust|didomi|social-share|share-bar|related-posts|recommended|trending|comments-section|outbrain|taboola|paywall|metered|regwall|adblock|notificaciones|notifications|web-push|webpush|push-prompt|onesignal|pushengage)([-_\s\d]|$)/i;

const AD_SELECTORS = [
  'ins.adsbygoogle',
  '[id^="google_ads"]',
  '[id^="div-gpt-ad"]',
  '[data-ad-slot]',
  '[data-ad-unit]',
  '[data-google-query-id]',
  'amp-ad',
  'amp-sticky-ad',
  'amp-embed[type="taboola"]',
  '[aria-label="Advertisement" i]',
  '[aria-label="Publicidad" i]',
  'img[src*="doubleclick"]',
  'img[src*="pixel" i][width="1"]',
  'img[width="1"][height="1"]',
  'link[rel="preload"][as="script"]',
  'link[rel="prefetch"]',
  'link[rel="modulepreload"]',
];

const PROTECTED = 'html, head, body, main, article, [role="main"]';

function tokens(el: { attribs?: Record<string, string> }): string {
  const a = el.attribs || {};
  return `${a.class || ''} ${a.id || ''}`;
}

export function removeAds($: CheerioAPI): void {
  $(AD_SELECTORS.join(',')).remove();
  $('*').each((_, el) => {
    const $el = $(el);
    if ($el.is(PROTECTED) || $el.find('article, h1, main').length) return;
    if (AD_TOKEN.test(tokens(el as { attribs?: Record<string, string> }))) $el.remove();
  });
}

/** Removes cookie walls, newsletter popups, share bars, etc. Only small/decorative blocks, never containers of the article. */
export function removeClutter($: CheerioAPI): void {
  $('div, section, aside, dialog, iframe, form').each((_, el) => {
    const $el = $(el);
    if ($el.is(PROTECTED) || $el.find('article, h1, main').length) return;
    const t = tokens(el as { attribs?: Record<string, string> });
    if (CLUTTER_TOKEN.test(t) && $el.find('p').length < 4) $el.remove();
  });
  $('dialog, [aria-modal="true"]').remove();
  // Scroll locks and blurred/clipped content left behind by walls
  $('html, body').each((_, el) => {
    const $el = $(el);
    const style = ($el.attr('style') || '')
      .replace(/overflow(-y)?\s*:\s*hidden\s*!?\s*(important)?\s*;?/gi, '')
      .replace(/position\s*:\s*fixed\s*;?/gi, '');
    $el.attr('style', style);
    const cls = ($el.attr('class') || '').split(/\s+/).filter((c) => !/no-?scroll|modal-open|overflow-hidden|scroll-lock|has-overlay|fixed/i.test(c));
    $el.attr('class', cls.join(' '));
  });
  $('[style*="filter"][style*="blur"], [class*="blur"]').each((_, el) => {
    const $el = $(el);
    if ($el.find('p').length) {
      $el.attr('style', ($el.attr('style') || '').replace(/filter\s*:[^;]+;?/gi, ''));
    }
  });
  $('[style*="max-height"][style*="overflow"]').each((_, el) => {
    const $el = $(el);
    if ($el.find('p').length >= 2) {
      $el.attr('style', ($el.attr('style') || '').replace(/(max-)?height\s*:[^;]+;?/gi, '').replace(/overflow[^;]*;?/gi, ''));
    }
  });
}

function escapeHtml(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Builds a minimal distraction-free "reader" document from an already sanitized page. */
export function buildReader($: CheerioAPI, pageUrl: URL, originalHref: string): string {
  const title = ($('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text() || pageUrl.hostname).trim();
  const byline = ($('meta[name="author"]').attr('content') || $('[rel="author"]').first().text() || '').trim();
  const lead = $('meta[property="og:image"]').attr('content');

  let root = $('article').filter((_, el) => $(el).find('p').length >= 3).first();
  if (!root.length) root = $('[role="main"], main').first();
  if (!root.length) {
    let best = { score: 0, el: $('body') };
    $('div, section').each((_, el) => {
      const score = $(el).children('p').text().length;
      if (score > best.score) best = { score, el: $(el) };
    });
    root = best.el;
  }

  const parts: string[] = [];
  root.find('h1, h2, h3, h4, p, blockquote, ul, ol, pre, figure, img').each((_, el) => {
    const $el = $(el);
    if ($el.parents('figure, blockquote, li, ul, ol').length && !$el.is('figure, blockquote, ul, ol')) return;
    if ($el.is('img')) {
      if ($el.parents('figure').length) return;
      const src = $el.attr('src');
      if (src && !/^data:/.test(src)) parts.push(`<img src="${escapeHtml(new URL(src, pageUrl).href)}" alt="${escapeHtml($el.attr('alt') || '')}">`);
      return;
    }
    const text = $el.text().trim();
    if (!text && !$el.find('img').length) return;
    if ($el.is('h1, h2') && text.toLowerCase() === title.toLowerCase()) return; // already shown as page title
    if ($el.is('p') && text.length < 2) return;
    $el.find('img').each((__, img) => {
      const src = $(img).attr('src');
      if (src) $(img).attr('src', new URL(src, pageUrl).href);
    });
    parts.push($.html(el));
  });
  const tag = parts.join('\n');

  return `<!DOCTYPE html><html lang="${escapeHtml($('html').attr('lang') || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title>
<style>:root{color-scheme:light dark}body{margin:0;background:#fafaf9;color:#1c1917;font:19px/1.7 Georgia,'Times New Roman',serif}@media(prefers-color-scheme:dark){body{background:#1c1917;color:#e7e5e4}a{color:#6ee7b7}}main{max-width:42rem;margin:0 auto;padding:2rem 1.25rem 6rem}h1{font:700 2.1rem/1.2 system-ui,sans-serif;margin:0 0 .5rem}h2,h3,h4{font-family:system-ui,sans-serif;line-height:1.3;margin-top:2rem}.meta{font:14px system-ui,sans-serif;opacity:.7;margin-bottom:1.5rem}img,figure,video{max-width:100%;height:auto;margin:1.25rem auto;display:block}figcaption{font:14px system-ui,sans-serif;opacity:.7}blockquote{border-left:3px solid #10b981;margin:1.5rem 0;padding-left:1rem;font-style:italic}pre{overflow:auto;font-size:15px}a{color:#047857}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><div class="meta">${escapeHtml(byline)}${byline ? ' · ' : ''}<a href="${escapeHtml(originalHref)}">${escapeHtml(pageUrl.hostname)}</a></div>${lead && !tag.includes(lead) ? `<img src="${escapeHtml(lead)}" alt="">` : ''}${tag}</main></body></html>`;
}
