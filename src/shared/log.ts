/**
 * Minimal structured logger for the WebView side (DevTools console only, nothing is written to disk).
 * Never pass user content beyond ids: see the privacy rules in AGENTS.md §3.
 */
export function logWarn(event: string, fields: Record<string, string | number | boolean | null> = {}): void {
  console.warn(JSON.stringify({ level: 'warn', event, ...fields }));
}
