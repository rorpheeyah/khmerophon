/**
 * Icons only the docs pages use, in the same form as src/ui/icons.ts (Lucide outline glyphs, 24-unit grid,
 * stroke 2, currentColor, path data copied from lucide-react 1.61.0, the copy Kalofon Studio bundles).
 *
 * Build time only: src/docs/build.ts turns `<i data-icon="book-open"></i>` (optionally with class="...") in any page
 * into the inline SVG before the khmerophon-icons plugin sees the page, so these glyphs live in the HTML and never in
 * a script. That is why they are not in src/ui/icons.ts: its GLYPHS map is bundled into the playground's JavaScript,
 * which these pages must not grow (the playground's rail uses book-open for its Docs link, as static HTML).
 *
 * ---------------------------------------------------------------------------------------------------------
 * ISC License
 *
 * Copyright (c) 2026 Lucide Icons and Contributors
 *
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 * ---------------------------------------------------------------------------------------------------------
 * arrow-left and arrow-right are among the Lucide icons derived from the Feather project (MIT, Copyright (c)
 * 2013-present Cole Bemis); its full notice is in src/ui/icons.ts and public/licences/lucide-LICENSE.txt.
 */

const GLYPHS = {
  'book-open': '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"/>',
  'file-text': '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/>'
    + '<path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  'graduation-cap': '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/>'
    + '<path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  list: '<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>',
  'file-code': '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/>'
    + '<path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 12.5 8 15l2 2.5"/><path d="m14 12.5 2 2.5-2 2.5"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
} as const;

export type DocsIconName = keyof typeof GLYPHS;

export function isDocsIcon(name: string): name is DocsIconName {
  return Object.hasOwn(GLYPHS, name);
}

/** The same markup as iconSvg() in src/ui/icons.ts: decorative, sized by CSS (.icon). */
export function docsIconSvg(name: DocsIconName, extraClass = ''): string {
  const cls = extraClass ? `icon ${extraClass}` : 'icon';
  return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" `
    + `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" `
    + `focusable="false">${GLYPHS[name]}</svg>`;
}
