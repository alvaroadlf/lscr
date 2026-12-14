import { describe, expect, it } from 'vitest';
import { processPage } from '../process';

const base = new URL('https://news.example.com/section/story.html');
const run = (html: string, mode: 'clean' | 'reader' = 'clean') =>
  processPage(html, { finalUrl: base, targetUrl: base.href, mode });
const article = (n = 6) => Array.from({ length: n }, (_, i) => `<p>Paragraph number ${i} with enough words to count as content.</p>`).join('');

describe('security', () => {
  it('removes scripts, iframes, comments and inline handlers', () => {
    const out = run(`<html><body><script>alert(1)</script><iframe src="https://evil"></iframe><!--[if IE]><script src=x></script><![endif]--><img src=x onerror="alert(1)"><a href="javascript:alert(1)">x</a><h1>T</h1>${article()}</body></html>`);
    expect(out).not.toMatch(/<script|<iframe|onerror|javascript:|\[if IE\]/i);
  });
  it('removes obfuscated javascript: URLs and meta refresh', () => {
    const out = run(`<html><head><meta http-equiv="refresh" content="0;url=https://evil"></head><body><a href="  jav&#x09;ascript:alert(1)">x</a><h1>T</h1>${article()}</body></html>`);
    expect(out).not.toMatch(/javascript|http-equiv="refresh"/i);
  });
  it('escapes JSON-LD article bodies', () => {
    const ld = JSON.stringify({ '@type': 'NewsArticle', articleBody: `<img src=x onerror=alert(1)>${'word '.repeat(80)}` });
    const out = run(`<html><body><script type="application/ld+json">${ld}</script><h1>T</h1></body></html>`);
    expect(out).toContain('&lt;img');
    expect(out).not.toMatch(/<img src=x/i);
  });
  it('does not execute in reader mode either', () => {
    const out = run(`<html><body><article><h1>T</h1><p onclick="x()">Hello <script>1</script> world, this is long enough.</p>${article()}</article></body></html>`, 'reader');
    expect(out).not.toMatch(/<script|onclick/i);
  });
});

describe('cleaning', () => {
  it('removes ads and keeps article text', () => {
    const out = run(`<html><body><ins class="adsbygoogle"></ins><div class="ad-slot">BUY</div><div id="div-gpt-ad-1">AD</div><div class="publicidad">AD2</div><div class="header shadow download">keep</div><h1>Title</h1>${article()}</body></html>`);
    expect(out).not.toMatch(/BUY|AD2|adsbygoogle|div-gpt/);
    expect(out).toContain('keep');
    expect(out).toContain('Paragraph number 5');
  });
  it('removes cookie walls and unlocks scroll but never wipes a wrapper of the article', () => {
    const out = run(`<html><body style="overflow:hidden" class="modal-open"><div class="cookie-banner">COOKIES</div><div class="consent-wrapper"><h1>Title</h1>${article()}</div></body></html>`);
    expect(out).not.toContain('COOKIES');
    expect(out).toContain('Paragraph number 0');
    expect(out).not.toMatch(/overflow:\s*hidden|modal-open/);
  });
  it('recovers the full article body from JSON-LD', () => {
    const ld = JSON.stringify({ '@type': 'NewsArticle', articleBody: `First.\n${'Second paragraph. '.repeat(20)}` });
    const out = run(`<html><body><script type="application/ld+json">${ld}</script><header></header><h1>T</h1><div class="paywall">PAY</div></body></html>`);
    expect(out).toContain('lscr-bypass-content');
    expect(out).toContain('Second paragraph.');
    expect(out).not.toContain('PAY');
  });
  it('adds the JSON-LD headline when the page has no h1', () => {
    const ld = JSON.stringify({ '@type': 'NewsArticle', headline: 'Great Headline', articleBody: 'Body text. '.repeat(40) });
    const out = run(`<html><body><script type="application/ld+json">${ld}</script><header></header></body></html>`);
    expect(out).toContain('Great Headline');
  });
  it('removes push-notification prompts', () => {
    const out = run(`<html><body><div class="notificaciones-push">ACTIVAR</div><h1>T</h1>${article()}</body></html>`);
    expect(out).not.toContain('ACTIVAR');
  });
  it('promotes lazy images', () => {
    const out = run(`<html><body><h1>T</h1><img src="data:image/gif;base64,R0" data-src="/img/a.jpg">${article()}</body></html>`);
    expect(out).toContain('src="https://news.example.com/img/a.jpg"');
  });
});

describe('urls', () => {
  it('makes resources absolute and routes links through the proxy', () => {
    const out = run(`<html><head><link rel="stylesheet" href="../s.css"><style>.a{background:url(/bg.png)}</style></head><body><h1>T</h1><img srcset="a.png 1x, /b.png 2x"><a href="/other">o</a><a href="#top">t</a><a href="mailto:a@b.c">m</a>${article()}</body></html>`);
    expect(out).toContain('href="https://news.example.com/s.css"');
    expect(out).toContain('url(https://news.example.com/bg.png)');
    expect(out).toContain('https://news.example.com/section/a.png 1x, https://news.example.com/b.png 2x');
    expect(out).toContain(`href="/proxy?url=${encodeURIComponent('https://news.example.com/other')}"`);
    expect(out).toContain('href="#top"');
    expect(out).toContain('href="mailto:a@b.c"');
    expect(out).not.toContain('<base');
  });
});

describe('reader', () => {
  it('builds a minimal readable document', () => {
    const out = run(`<html><head><title>My title</title></head><body><nav>NAV</nav><article><h1>My title</h1>${article()}</article><footer>FOOT</footer></body></html>`, 'reader');
    expect(out).toContain('<h1>My title</h1>');
    expect(out).toContain('Paragraph number 3');
    expect(out).not.toMatch(/NAV|FOOT/);
  });
  it('does not repeat the title inside the body', () => {
    const out = run(`<html><head><title>Same</title></head><body><article><h1>Same</h1>${article()}</article></body></html>`, 'reader');
    expect(out.match(/Same/g)?.length).toBe(2); // <title> + single <h1>
  });
});
