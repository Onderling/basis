/**
 * Self-tests for lint-html-sinks — a guard whose own logic is untested is not a guard.
 * Synthetic sources: a new sink with a peer's value is red, a literal is green, a listed file's holes must be escaped,
 * and a count that no longer matches is red both ways.
 */
import { describe, it, expect } from 'vitest';
import { sinksIn, holesOf, holeOk, isLiteral, checkFile, looseObjectUrls, HTML_SINKS, SERVES_HTML, OBJECT_URLS } from './lint-html-sinks.mjs';

describe('lint-html-sinks', () => {
  it('a literal clear or a fixed hint is not a finding', () => {
    const src = "el.innerHTML = '';\nul.innerHTML = '<li class=\"empty\">None.</li>';\nx.innerHTML = 'a' +\n  'b';";
    expect(sinksIn(src).every((s) => s.literal)).toBe(true);
    expect(checkFile('apps/x/web/a.js', src, undefined)).toEqual([]);
  });

  it("a new sink with a peer's value, in an unlisted file, is red", () => {
    const src = 'const li = document.createElement("li");\nli.innerHTML = `<b>${msg.text}</b>`;\n';
    const p = checkFile('apps/x/web/a.js', src, undefined);
    expect(p).toHaveLength(1);
    expect(p[0]).toContain('apps/x/web/a.js:2');
  });

  it('insertAdjacentHTML, outerHTML, += and document.write are sinks too', () => {
    const src = "a.insertAdjacentHTML('beforeend', html);\nb.outerHTML = s;\nc.innerHTML += row;\ndocument.write(x);";
    expect(sinksIn(src).filter((s) => !s.literal).map((s) => s.line)).toEqual([1, 2, 3, 4]);
  });

  it('in a listed file, an unescaped hole is red and an escaped one green', () => {
    const entry = { sinks: 1, why: 'test' };
    expect(checkFile('f.js', 'li.innerHTML = `<b>${escapeHtml(m.text)}</b><i>${Number(m.n).toFixed(2)}</i>`;', entry)).toEqual([]);
    const red = checkFile('f.js', "li.innerHTML = `<span>depth ${r.depth ?? '?'}</span>`;", entry);
    expect(red).toHaveLength(1);
    expect(red[0]).toContain("r.depth ?? '?'");
  });

  it('a ternary passes only when both branches pass; a declared markup name passes', () => {
    expect(holeOk("on ? 'checked' : ''")).toBe(true);
    expect(holeOk("x ? escapeHtml(a + ' ' + b) : '—'")).toBe(true);
    expect(holeOk("x ? a + ' ' + b : '—'")).toBe(false);
    expect(holeOk('chip', { chip: 'a literal chip' })).toBe(true);
    expect(holeOk('chip')).toBe(false);
  });

  it('concatenation holes are read as well as template holes', () => {
    expect(holesOf("'<div>'+esc(code)+'</div>'+tn")).toEqual(['esc(code)', 'tn']);
    expect(isLiteral("'<p>' + 'x' + '</p>'")).toBe(true);
  });

  it('the count must match: one more or one fewer is red', () => {
    const src = 'a.innerHTML = `${escapeHtml(x)}`;\nb.innerHTML = `${escapeHtml(y)}`;';
    expect(checkFile('f.js', src, { sinks: 1, why: 't' })[0]).toContain('2 non-literal');
    expect(checkFile('f.js', src, { sinks: 3, why: 't' })[0]).toContain('HTML_SINKS says 3');
  });

  it('a sink named in a comment is prose, not a sink', () => {
    expect(sinksIn("// never el.innerHTML = msg;\n * el.innerHTML = msg\n")).toEqual([]);
  });

  it('every list entry names why it is safe', () => {
    for (const [f, e] of Object.entries(HTML_SINKS)) { expect(e.why, f).toBeTruthy(); expect(Number.isInteger(e.sinks), f).toBe(true); }
    for (const [f, why] of Object.entries(SERVES_HTML)) expect(why, f).toBeTruthy();
  });

  it("an object URL made with a sender's type is red; a literal or sniffed type is green", () => {
    const red = "src = URL.createObjectURL(new Blob([bytes], mime ? { type: mime } : undefined));\nconst u = URL.createObjectURL(new Blob([b], { type: ref.enc.mime }));\nURL.createObjectURL(file);";
    expect(looseObjectUrls(red).map((u) => u.line)).toEqual([1, 2, 3]);
    const green = "URL.createObjectURL(new Blob([json], { type: 'application/json' }));\nURL.createObjectURL(new Blob([bytes], { type: pictureBlobType(bytes) }));\n// URL.createObjectURL(x)";
    expect(looseObjectUrls(green)).toEqual([]);
    for (const [f, e] of Object.entries(OBJECT_URLS)) expect(e.why, f).toBeTruthy();
  });
});
