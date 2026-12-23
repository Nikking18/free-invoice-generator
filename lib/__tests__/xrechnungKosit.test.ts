import { describe, expect, it } from 'vitest';
import {
  buildCanonicalFixtures,
  parseXmlSafe,
  validateXRechnungXml,
  EXPECTED_CUSTOMIZATION_ID,
} from '../../scripts/validate-xrechnung.mjs';

describe('scripts/validate-xrechnung.mjs — offline EN 16931 / XRechnung 3.0 validator', () => {
  const fixtures = buildCanonicalFixtures();

  it('produces all 7 canonical fixtures from lib/xrechnung.ts', () => {
    expect(fixtures).toHaveLength(7);
    expect(fixtures.map((f) => f.id)).toEqual([
      '01-standard-de-19-sepa',
      '02-kleinunternehmer-19-ustg',
      '03-reverse-charge-13b-ustg',
      '04-discount-and-shipping',
      '05-mixed-taxable-and-zero-rated',
      '06-secondary-tax-canada-qst',
      '07-xml-escaping-injection-safety',
    ]);
  });

  it('passes strict EN 16931 + XRechnung 3.0 validation for fixtures 01..05 and 07', () => {
    const strictFixtures = fixtures.filter((f) => f.id !== '06-secondary-tax-canada-qst');
    for (const f of strictFixtures) {
      const res = validateXRechnungXml(f.xml);
      expect(res.findings, `${f.id} failed: ${JSON.stringify(res.findings)}`).toEqual([]);
      expect(res.ok).toBe(true);
    }
  });

  it('verifies EN 16931 arithmetic on fixture 06 (Canada QST dual tax) and reports BR-S-08 limitation honestly', () => {
    const f = fixtures.find((x) => x.id === '06-secondary-tax-canada-qst')!;
    const res = validateXRechnungXml(f.xml, { allowExpectedMultiTaxDiagnostic: true });
    expect(res.findings, `Unexpected hard errors: ${JSON.stringify(res.findings)}`).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.warnings.some((w) => w.rule === 'BR-S-08')).toBe(true);
    // Without the explicit dual-tax diagnostic flag, strict mode MUST fail BR-S-08
    const strictRes = validateXRechnungXml(f.xml);
    expect(strictRes.ok).toBe(false);
    expect(strictRes.findings.some((e) => e.rule === 'BR-S-08')).toBe(true);
  });

  it('rejects DOCTYPE / ENTITY / XXE payloads and control characters safely', () => {
    const xxe = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE Invoice [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Invoice>&xxe;</Invoice>`;
    expect(() => parseXmlSafe(xxe)).toThrow(/XML-SEC-01/);
    const res = validateXRechnungXml(xxe);
    expect(res.ok).toBe(false);
    expect(res.findings[0].rule).toBe('XML-SEC-01');

    const ctrl = `<?xml version="1.0" encoding="UTF-8"?><Invoice>\u0007</Invoice>`;
    expect(() => parseXmlSafe(ctrl)).toThrow(/XML-SEC-03/);

    const pi = `<?xml version="1.0" encoding="UTF-8"?><?xml-stylesheet href="http://evil.example/x.xsl"?><Invoice/>`;
    expect(() => parseXmlSafe(pi)).toThrow(/XML-SEC-02/);
  });

  it('ensures fixture 07 escapes injection strings and never emits <!DOCTYPE or <!ENTITY markup', () => {
    const f = fixtures.find((x) => x.id === '07-xml-escaping-injection-safety')!;
    expect(f.xml).not.toMatch(/<!\s*(DOCTYPE|ENTITY)\b/i);
    expect(f.xml).toContain('&lt;!DOCTYPE xxe');
    expect(f.xml).toContain('&lt;!ENTITY secret');
    expect(f.xml).toContain('&amp;');
    expect(f.xml).toContain('&quot;Q4&quot;');
    expect(f.xml).toContain('&apos;Special&apos;');
    expect(f.xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
  });

  it('flags broken totals, missing Seller Contact/Address fields, and bad CustomizationID', () => {
    const good = fixtures[0].xml;
    expect(validateXRechnungXml(good.replace(EXPECTED_CUSTOMIZATION_ID, 'urn:wrong')).findings.some((e) => e.rule === 'BR-DE-21')).toBe(true);
    expect(validateXRechnungXml(good.replace('<cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount>', '<cbc:TaxAmount currencyID="EUR">191.00</cbc:TaxAmount>')).findings.some((e) => e.rule === 'BR-CO-14')).toBe(true);
    expect(validateXRechnungXml(good.replace('<cbc:PayableAmount currencyID="EUR">1190.00</cbc:PayableAmount>', '<cbc:PayableAmount currencyID="EUR">1200.00</cbc:PayableAmount>')).findings.some((e) => e.rule === 'BR-CO-16')).toBe(true);
    expect(validateXRechnungXml(good.replace(/<cbc:Name>Max Mustermann<\/cbc:Name>/, '')).findings.some((e) => e.rule === 'BR-DE-5')).toBe(true);
  });
});
