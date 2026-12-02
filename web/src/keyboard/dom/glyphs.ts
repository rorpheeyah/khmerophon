/**
 * Glyphs of the special keys, drawn for Khmerophon (project licence, no third-party source): plain arrows, a
 * backspace outline, a globe (an ellipse meridian and two parallels) and a face, on the 24-unit grid the page's icons
 * use, stroke from --icon-stroke, currentColor. Constants only, never typed text.
 */
const GLYPHS = {
  shift: '<path d="M12 4 4 12h4.5v7h7v-7H20z"/>',
  'shift-lock': '<path d="M12 3 4 11h4.5v5h7v-5H20z"/><path d="M8.5 20h7"/>',
  backspace: '<path d="M8 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-6-7z"/><path d="m11 9 6 6"/><path d="m17 9-6 6"/>',
  enter: '<path d="M20 5v6a3 3 0 0 1-3 3H5"/><path d="m9 10-4 4 4 4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3.6 8.5h16.8"/><path d="M3.6 15.5h16.8"/>',
  emoji: '<circle cx="12" cy="12" r="9"/><path d="M8.2 14.2a4.6 4.6 0 0 0 7.6 0"/><path d="M9 9.6v.8"/><path d="M15 9.6v.8"/>',
} as const;

export type GlyphName = keyof typeof GLYPHS;

export function glyphNode(name: GlyphName): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="kb-glyph" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
    + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${GLYPHS[name]}</svg>`;
  return t.content.firstElementChild as SVGSVGElement;
}
