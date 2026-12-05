import {
  absoluteAsset,
  emailOrNull,
  externalLinkProps,
  hasAnyStore,
  httpUrlOrNull,
  mailtoUrl,
  privacyUrl,
  salesMailto,
  storeLinks,
  supportMailto,
} from '../links';

describe('httpUrlOrNull', () => {
  it('accepts http and https and trims', () => {
    expect(httpUrlOrNull('https://play.google.com/store/apps/details?id=com.clockyn.app')).toBe('https://play.google.com/store/apps/details?id=com.clockyn.app');
    expect(httpUrlOrNull('  http://example.com/x  ')).toBe('http://example.com/x');
  });
  it('rejects empty, whitespace, null and undefined', () => {
    expect(httpUrlOrNull('')).toBeNull();
    expect(httpUrlOrNull('   ')).toBeNull();
    expect(httpUrlOrNull(null)).toBeNull();
    expect(httpUrlOrNull(undefined)).toBeNull();
  });
  it('rejects dangerous or non-web schemes', () => {
    expect(httpUrlOrNull('javascript:alert(1)')).toBeNull();
    expect(httpUrlOrNull('JaVaScRiPt:alert(1)')).toBeNull();
    expect(httpUrlOrNull('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(httpUrlOrNull('ftp://example.com/file')).toBeNull();
    expect(httpUrlOrNull('mailto:a@b.co')).toBeNull();
    expect(httpUrlOrNull('//example.com')).toBeNull();
    expect(httpUrlOrNull('/relative/path')).toBeNull();
  });
  it('rejects URLs with inner whitespace and bare schemes', () => {
    expect(httpUrlOrNull('https://exa mple.com')).toBeNull();
    expect(httpUrlOrNull('https://')).toBeNull();
    expect(httpUrlOrNull('https:// javascript:alert(1)')).toBeNull();
  });
});

describe('storeLinks', () => {
  it('returns both when configured', () => {
    const l = storeLinks({ androidStoreUrl: 'https://play.google.com/x', iosStoreUrl: 'https://apps.apple.com/y' });
    expect(l).toEqual({ android: 'https://play.google.com/x', ios: 'https://apps.apple.com/y' });
    expect(hasAnyStore(l)).toBe(true);
  });
  it('maps missing or unsafe values to null independently', () => {
    expect(storeLinks({ androidStoreUrl: '', iosStoreUrl: 'https://apps.apple.com/y' })).toEqual({ android: null, ios: 'https://apps.apple.com/y' });
    expect(storeLinks({ androidStoreUrl: 'javascript:alert(1)', iosStoreUrl: '   ' })).toEqual({ android: null, ios: null });
    expect(hasAnyStore({ android: null, ios: null })).toBe(false);
  });
});

describe('privacyUrl', () => {
  it('uses the configured http(s) URL', () => {
    expect(privacyUrl({ privacyPolicyUrl: 'https://clockyn.example/privacy' })).toBe('https://clockyn.example/privacy');
  });
  it('falls back to the static page for empty or unsafe values', () => {
    expect(privacyUrl({ privacyPolicyUrl: '' })).toBe('/privacy_policy.html');
    expect(privacyUrl({ privacyPolicyUrl: 'javascript:alert(1)' })).toBe('/privacy_policy.html');
  });
});

describe('emailOrNull / mailtoUrl', () => {
  it('validates addresses', () => {
    expect(emailOrNull(' help@clockyn.example ')).toBe('help@clockyn.example');
    expect(emailOrNull('')).toBeNull();
    expect(emailOrNull('not-an-email')).toBeNull();
    expect(emailOrNull('a b@c.com')).toBeNull();
    expect(emailOrNull('a@b')).toBeNull();
    expect(emailOrNull('x@y.co?cc=evil@z.co')).toBeNull(); // would inject a mailto header
    expect(emailOrNull('x@y.co&bcc=evil@z.co')).toBeNull();
    expect(emailOrNull(undefined)).toBeNull();
  });
  it('builds a plain mailto', () => {
    expect(mailtoUrl('help@clockyn.example')).toBe('mailto:help@clockyn.example');
  });
  it('encodes subject and body', () => {
    expect(mailtoUrl('help@clockyn.example', 'Plans & pricing', 'Hi there\nteam of 20')).toBe(
      'mailto:help@clockyn.example?subject=Plans%20%26%20pricing&body=Hi%20there%0Ateam%20of%2020',
    );
  });
  it('returns null for an invalid address', () => {
    expect(mailtoUrl('nope', 'x')).toBeNull();
    expect(mailtoUrl('', 'x')).toBeNull();
  });
  it('support and sales helpers hide themselves when unconfigured', () => {
    expect(supportMailto('Help', { supportEmail: '' })).toBeNull();
    expect(salesMailto('Plans', { salesEmail: '   ' })).toBeNull();
    expect(supportMailto('Help me', { supportEmail: 'support@clockyn.example' })).toBe('mailto:support@clockyn.example?subject=Help%20me');
    expect(salesMailto('Plans', { salesEmail: 'sales@clockyn.example' })).toBe('mailto:sales@clockyn.example?subject=Plans');
  });
});

describe('externalLinkProps / absoluteAsset', () => {
  it('opens in a new tab without leaking the opener', () => {
    expect(externalLinkProps()).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
  });
  it('absolutizes assets only for a valid configured origin', () => {
    expect(absoluteAsset('/landing/og-image.png', 'https://clockyn.example/')).toBe('https://clockyn.example/landing/og-image.png');
    expect(absoluteAsset('landing/og-image.png', 'https://clockyn.example')).toBe('https://clockyn.example/landing/og-image.png');
    expect(absoluteAsset('/landing/og-image.png', '')).toBe('/landing/og-image.png');
    expect(absoluteAsset('/landing/og-image.png', 'javascript:alert(1)')).toBe('/landing/og-image.png');
  });
});
