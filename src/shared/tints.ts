/**
 * Pastel coats a user can give a spider in the Terrarium. Any other tint (the species'
 * own accent colour, or colours saved by older versions) means the natural look.
 */
export const CUTE_TINTS = [
  { hex: '#f9a8d4', key: 'pink' },
  { hex: '#c4b5fd', key: 'lilac' },
  { hex: '#86efac', key: 'mint' },
  { hex: '#93c5fd', key: 'sky' },
  { hex: '#fde68a', key: 'butter' },
  { hex: '#fdba74', key: 'peach' },
] as const;

export type CuteTintKey = (typeof CUTE_TINTS)[number]['key'];

export function isCuteTint(hex: string | undefined): boolean {
  const h = (hex ?? '').toLowerCase();
  return CUTE_TINTS.some((t) => t.hex === h);
}

/** How strongly a pastel coat replaces the model's own colours (the rest keeps its detail). */
export const CUTE_TINT_STRENGTH = 0.78;
