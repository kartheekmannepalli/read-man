import { describe, expect, it } from 'vitest';
import { frameableFromHeaders, isPublicHttpUrl } from '../src/lib/frame';

const app = ['https://read-man.web.app'];
const h = (o: Record<string, string>) => new Headers(o);

describe('frameableFromHeaders', () => {
  it('allows pages with no framing rules', () => expect(frameableFromHeaders(h({}), app)).toBe(true));
  it('refuses X-Frame-Options DENY / SAMEORIGIN', () => {
    expect(frameableFromHeaders(h({ 'x-frame-options': 'DENY' }), app)).toBe(false);
    expect(frameableFromHeaders(h({ 'x-frame-options': 'SAMEORIGIN' }), app)).toBe(false);
  });
  it('reads CSP frame-ancestors', () => {
    expect(frameableFromHeaders(h({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" }), app)).toBe(false);
    expect(frameableFromHeaders(h({ 'content-security-policy': 'frame-ancestors *' }), app)).toBe(true);
    expect(frameableFromHeaders(h({ 'content-security-policy': 'frame-ancestors https://read-man.web.app' }), app)).toBe(true);
    expect(frameableFromHeaders(h({ 'content-security-policy': "upgrade-insecure-requests; script-src 'self'" }), app)).toBe(true);
  });
});

describe('isPublicHttpUrl', () => {
  it('refuses internal targets', () => {
    expect(isPublicHttpUrl('http://localhost/x')).toBeNull();
    expect(isPublicHttpUrl('http://169.254.169.254/')).toBeNull();
    expect(isPublicHttpUrl('http://[::1]/')).toBeNull();
    expect(isPublicHttpUrl('ftp://a.com')).toBeNull();
    expect(isPublicHttpUrl('https://www.theguardian.com/a')?.hostname).toBe('www.theguardian.com');
  });
});
