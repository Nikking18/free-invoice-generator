const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const PAYMENT_DIVERSION_RULES: ReadonlyArray<{ code: string; pattern: RegExp }> = [
  {
    code: 'url_in_draft',
    pattern: /(?:https?:\/\/|ftp:\/\/|mailto:|www\.)\S+/i,
  },
  {
    code: 'url_in_draft',
    pattern:
      /\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|net|org|io|co|me|ly|app|pay|link|xyz|info|biz|ca|uk|de)\/\S+/i,
  },
  {
    code: 'payment_redirect_terms',
    pattern:
      /\b(?:wire\s+(?:transfer|funds|payment|instructions|details)|wire\s+to\s+(?:our|my|this|new|bank|account)|routing\s*(?:number\b|#|no\.?(?=[\s:\d]|$))|iban\b|swift\s*(?:code\b|bic\b|#|:)|bic\s*code\b|ach\b|zelle\b|venmo\b|cash\s*app\b|paypal\b|(?:updated|new|changed)\s+(?:bank|banking|payment|wire)\s+(?:account|details|info|instructions)|bank\s+account\b|send\s+payment\s+to\b|bitcoin\b|btc\b|usdt\b|usdc\b|eth\b|ethereum\b|wallet\s+address\b|crypto\s*(?:wallet|address|payment)\b)/i,
  },
];

/**
 * Shared client/server linter flagging URLs or payment-redirect phrasing inside
 * AI-extracted invoice drafts so nothing can silently divert a client payment.
 */
export function lintPaymentDiversion(text: string): string[] {
  const cleaned = text.replace(INVISIBLE_CHARS_RE, '');
  if (!cleaned.trim()) return [];
  const flags = new Set<string>();
  for (const rule of PAYMENT_DIVERSION_RULES) {
    if (rule.pattern.test(cleaned)) {
      flags.add(rule.code);
    }
  }
  return Array.from(flags);
}
