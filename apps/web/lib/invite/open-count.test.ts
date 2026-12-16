import { describe, expect, it } from 'vitest';
import { browserCookieOptions, codeToCount, newBrowserId, validBrowserId } from './open-count';

const code = 'a'.repeat(24);

describe('invite open count', () => {
  it('counts only a well-formed code', () => {
    expect(codeToCount(code)).toBe(code);
    for (const bad of [null, undefined, 42, '', 'inv-j1', code.toUpperCase(), `${code}a`, code.slice(1)]) expect(codeToCount(bad)).toBeNull();
  });

  it('makes random 32-hex browser ids and refuses anything else', () => {
    const a = newBrowserId(), b = newBrowserId();
    expect(validBrowserId(a)).toBe(true);
    expect(a).not.toBe(b);
    for (const bad of [null, undefined, '', 'z'.repeat(32), 'a'.repeat(31), 'a'.repeat(33)]) expect(validBrowserId(bad)).toBe(false);
  });

  it('keeps the browser id away from page scripts and other pages', () => {
    expect(browserCookieOptions(true)).toEqual({ httpOnly: true, sameSite: 'strict', path: '/invite', maxAge: 31_536_000, secure: true });
    expect(browserCookieOptions(false).secure).toBe(false);
  });
});
