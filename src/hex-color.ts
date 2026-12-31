// Hex colour text helpers shared by the colour fields (Parts options, Settings).

/** #rgb / #rrggbb / #aarrggbb (with or without #, 0x, or inside copied text) → #rrggbb. */
export function parseHexColor(text: string): string | undefined {
  const clean = text.trim().toLowerCase();
  let s = clean.replace(/^0x/, '').replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split('').map((c) => c + c).join('');
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^[0-9a-f]{8}$/.test(s)) return `#${s.slice(2)}`; // Dust3D stores #AARRGGBB
  const match = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/.exec(clean);
  if (!match) return undefined;
  let h = match[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(2);
  return `#${h}`;
}

/** '#rrggbb' → Dust3D's '#aarrggbb' component colour (opaque). */
export function toArgbColor(hex: string): string {
  return `#ff${hex.slice(1)}`;
}
