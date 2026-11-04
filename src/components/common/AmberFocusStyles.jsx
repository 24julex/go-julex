import React from 'react';

// Visible keyboard-focus ring for every interactive element inside the
// customer-facing platform pages (cart, checkout, catalog, product, …).
// Rendered once per page so links/buttons that are not individually classed
// still show where focus is. Uses :focus-visible so mouse clicks stay clean.
const CSS = `
.jx-a11y a:focus-visible,
.jx-a11y button:focus-visible,
.jx-a11y [role="button"]:focus-visible,
.jx-a11y summary:focus-visible {
  outline: 2px solid #D88914;
  outline-offset: 2px;
}
.jx-a11y input:focus-visible,
.jx-a11y select:focus-visible,
.jx-a11y textarea:focus-visible {
  outline: 2px solid #D88914;
  outline-offset: 1px;
}
`;

export const AmberFocusStyles = () => <style>{CSS}</style>;
