const PAYMENT_DIVERSION_RULES: ReadonlyArray<{ code: string; pattern: RegExp }> = [
  {
    code: 'url_in_draft',
    pattern: /\b(?:https?:\/\/|www\.)\S+/i,
  },
  {
    code: 'payment_redirect_terms',
    pattern:
      /\b(?:wire\s+transfer|wire\s+to|routing\s+number|iban|swift|zelle|venmo|cash\s+app|paypal\.me|crypto|btc|usdt|wallet\s+address|new\s+bank\s+account|send\s+payment\s+to)\b/i,
  },
];

/**
 * Shared client/server linter flagging URLs or payment-redirect phrasing inside
 * AI-extracted invoice drafts so nothing can silently divert a client payment.
 */
export function lintPaymentDiversion(text: string): string[] {
  if (!text.trim()) return [];
  const flags: string[] = [];
  for (const rule of PAYMENT_DIVERSION_RULES) {
    if (rule.pattern.test(text)) {
      flags.push(rule.code);
    }
  }
  return flags;
}
