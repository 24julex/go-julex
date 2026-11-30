// Shared Luminous Amber style tokens for the customer-facing platform UI.
// Everything resolves through the theme CSS variables, so light + dark both work.

// Visible keyboard focus ring in the amber accent.
export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D88914] focus-visible:ring-offset-1 focus-visible:ring-offset-transparent';

// Glass card surface (light: frosted white, dark: charcoal surface).
export const GLASS_CARD = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border-card)',
  boxShadow: 'var(--shadow-card)',
  backdropFilter: 'blur(18px)',
  WebkitBackdropFilter: 'blur(18px)'
};

// Heading font used by the landing page.
export const DISPLAY_FONT = { fontFamily: "'Outfit', 'Plus Jakarta Sans', sans-serif" };
