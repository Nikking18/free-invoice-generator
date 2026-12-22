/**
 * Serializes JSON-LD safely for inline `<script type="application/ld+json">` tags
 * by escaping `<` so embedded strings cannot break out with `</script>`.
 */
export function safeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
