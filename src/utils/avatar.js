// Local initials avatar — a data-URI SVG, zero network dependencies.
// Replaces ui-avatars.com fallbacks, which fail on many Indian
// ISPs/adblockers (same class of problem as unsplash.com hotlinks).

const PALETTES = [
  ['0D1117', 'D4A017'], // obsidian + gold (platform default)
  ['FAD4C0', '9F1239'], // blush + rose
  ['DBEAFE', '1D4ED8'], // blue
  ['D1FAE5', '065F46'], // green
  ['F3E8FF', '6B21A8'], // violet
];

export const initialsAvatar = (name = 'User', paletteIndex = 0) => {
  const [bg, fg] = PALETTES[Math.abs(paletteIndex) % PALETTES.length];
  const initials =
    String(name || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => (w[0] || '').toUpperCase())
      .join('') || 'U';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">` +
    `<rect width="200" height="200" fill="#${bg}"/>` +
    `<text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" ` +
    `font-family="Arial,Helvetica,sans-serif" font-size="84" font-weight="700" fill="#${fg}">${initials}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

// Stable palette index from a string, so the same name always gets the same colors.
export const paletteFor = (key = '') => {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h % PALETTES.length;
};
