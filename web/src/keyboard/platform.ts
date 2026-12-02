/**
 * Which keyboard the person has: Apple (⌘ ⌥ ⇧, Return, Delete) or the rest (Ctrl, Alt, Shift, Enter, Backspace).
 * It decides both how shortcuts are shown and which modifier they listen to (⌘ on a Mac, Ctrl elsewhere).
 * No DOM: it reads a navigator-like object, so tests can pass their own.
 */

export type Platform = 'mac' | 'pc';

export interface NavigatorLike {
  readonly platform?: string;
  readonly userAgent?: string;
  readonly userAgentData?: { readonly platform?: string } | null;
}

const APPLE = /mac|iphone|ipad|ipod|^ios$/i;

/** userAgentData.platform (Chromium: "macOS", "Windows", ...), else navigator.platform, else the user agent. */
export function detectPlatform(nav: NavigatorLike | undefined = globalThis.navigator): Platform {
  if (!nav) return 'pc';
  const hint = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return APPLE.test(hint) ? 'mac' : 'pc';
}

/**
 * A key in a shortcut: "mod" (⌘ / Ctrl), "alt", "altgr" (the third level: ⌥ / AltGr), "shift", "Enter", "Backspace",
 * "Escape", "Space", or the character.
 */
export type KeyToken = string;

export interface KeyLabel {
  /** what the key cap shows */
  readonly text: string;
  /** what a screen reader says, when the text is a symbol */
  readonly name: string;
}

const LABELS: Record<Platform, Record<string, KeyLabel>> = {
  mac: {
    mod: { text: '⌘', name: 'Command' },
    alt: { text: '⌥', name: 'Option' },
    altgr: { text: '⌥', name: 'Option' },
    shift: { text: '⇧', name: 'Shift' },
    Enter: { text: 'Return', name: 'Return' },
    Backspace: { text: 'Delete', name: 'Delete' },
    Escape: { text: 'Esc', name: 'Escape' },
    Space: { text: 'Space', name: 'Space' },
  },
  pc: {
    mod: { text: 'Ctrl', name: 'Control' },
    alt: { text: 'Alt', name: 'Alt' },
    altgr: { text: 'AltGr', name: 'AltGr' },
    shift: { text: 'Shift', name: 'Shift' },
    Enter: { text: 'Enter', name: 'Enter' },
    Backspace: { text: 'Backspace', name: 'Backspace' },
    Escape: { text: 'Esc', name: 'Escape' },
    Space: { text: 'Space', name: 'Space' },
  },
};

const NAMED_CHARS: Record<string, string> = { ',': 'comma', '.': 'full stop', '?': 'question mark', '"': 'quote', '!': 'exclamation mark', '[': 'left bracket', '/': 'slash', '←': 'left arrow', '→': 'right arrow' };

export function keyLabel(token: KeyToken, platform: Platform): KeyLabel {
  const known = LABELS[platform][token];
  if (known) return known;
  const text = token.length === 1 ? token.toUpperCase() : token;
  return { text, name: NAMED_CHARS[token] ?? text };
}

/** Mac writes a combination as ⌘K; the rest as Ctrl+K. */
export function joinsWithPlus(platform: Platform): boolean {
  return platform === 'pc';
}

/** The combination's own modifier: ⌘ on a Mac, Ctrl elsewhere; the other one must be up. */
export function isMod(e: { readonly ctrlKey: boolean; readonly metaKey: boolean }, platform: Platform): boolean {
  return platform === 'mac' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/**
 * Whether a shortcut's key was pressed (`char` lower case, `code` its key on a US keyboard). By the character the
 * layout gives (e.key), so Ctrl / ⌘ + "-" on a German, Spanish or Nordic keyboard (the US slash key) stays zoom out
 * and Dvorak's K is K; by the physical key (e.code) only when the layout gives no ASCII character there (Khmer,
 * Cyrillic, an accented letter, a dead key ...), so the shortcut still exists on those keyboards.
 */
export function isShortcutKey(e: { readonly key: string; readonly code: string }, char: string, code: string): boolean {
  if (e.key.length === 1 && e.key.charCodeAt(0) < 0x80) return e.key.toLowerCase() === char;
  return e.code === code;
}

/** aria-keyshortcuts value ("Meta+K" / "Control+K"). */
export function ariaShortcut(tokens: readonly KeyToken[], platform: Platform): string {
  const aria: Record<string, string> = { mod: platform === 'mac' ? 'Meta' : 'Control', alt: 'Alt', altgr: platform === 'mac' ? 'Alt' : 'AltGraph', shift: 'Shift' };
  return tokens.map((t) => aria[t] ?? (t.length === 1 ? t.toUpperCase() : t)).join('+');
}

/** Plain text for a tooltip or title ("⌘K" / "Ctrl+K"). */
export function shortcutText(tokens: readonly KeyToken[], platform: Platform): string {
  return tokens.map((t) => keyLabel(t, platform).text).join(joinsWithPlus(platform) ? '+' : '');
}
