import { describe, expect, it } from 'vitest';
import { safeJsonLd } from '../safeJsonLd';

describe('safeJsonLd', () => {
  it('escapes closing script tags and opening angle brackets', () => {
    const payload = {
      '@context': 'https://schema.org',
      name: 'Acme </script><script>alert(1)</script>',
      note: '<!-- comment -->',
    };

    const output = safeJsonLd(payload);
    expect(output).not.toContain('<');
    expect(output).not.toContain('</script>');
    expect(output).toContain('\\u003c/script>');
    expect(output).toContain('\\u003c!-- comment -->');
    expect(JSON.parse(output)).toEqual(payload);
  });

  it('preserves normal JSON-LD values intact', () => {
    const payload = {
      '@type': 'Organization',
      name: 'Free Invoice',
      url: 'https://www.freeinvoice.live',
    };

    expect(JSON.parse(safeJsonLd(payload))).toEqual(payload);
  });
});
