import { describe, expect, it } from 'vitest';
import { isAllowed } from '../src/lib/robots';

describe('isAllowed', () => {
  const txt = `
User-agent: *
Disallow: /private/
Allow: /private/ok
Disallow: /*.pdf$

User-agent: GPTBot
Disallow: /
`;
  it('applies * rules with longest match', () => {
    expect(isAllowed(txt, '/news/story')).toBe(true);
    expect(isAllowed(txt, '/private/thing')).toBe(false);
    expect(isAllowed(txt, '/private/ok/page')).toBe(true);
    expect(isAllowed(txt, '/files/a.pdf')).toBe(false);
    expect(isAllowed(txt, '/files/a.pdf?x=1')).toBe(true);
  });
  it('uses a group naming our agent instead of *', () => {
    expect(isAllowed('User-agent: MorningRead\nDisallow: /\n\nUser-agent: *\nDisallow:', '/a')).toBe(false);
  });
  it('allows everything with empty or missing rules', () => {
    expect(isAllowed('', '/a')).toBe(true);
    expect(isAllowed('User-agent: *\nDisallow:', '/a')).toBe(true);
  });
});
