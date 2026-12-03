/**
 * The real keyboard and the on-screen one: keys pressed while typing in `field` light their on-screen key, Shift and
 * Caps Lock show the shift layer (mirrorPhysicalKeys); in a layout with its own physical map (Khmer) the keys type
 * that layout on any system keyboard (typePhysicalKeys). Only state goes to the core (which key is down), nothing is
 * kept or logged; a key held while the page loses focus is let go.
 */
import type { KeyboardCore, PhysicalKey } from '../core';
import { detectPlatform } from '../platform';

const mac = detectPlatform() === 'mac';

/**
 * Right Alt held. A system layout without a third level (US on Windows or Linux) reports Right Alt as a plain Alt, not
 * AltGr: in a layout with a physical map (Khmer NiDA) it is still the third level, as on a NiDA keyboard. Tracked by
 * its own keydown / keyup (code AltRight) and dropped when the page loses focus; nothing else is kept.
 */
let rightAlt = false;
if (typeof window !== 'undefined') {
  const track = (e: KeyboardEvent): void => {
    if (e.code === 'AltRight') rightAlt = e.type === 'keydown';
    // a lost keyup (released while another window had the focus): any key without Alt, or Left Alt pressed, ends it
    else if (!e.altKey || (e.code === 'AltLeft' && e.type === 'keydown')) rightAlt = false;
  };
  window.addEventListener('keydown', track, true);
  window.addEventListener('keyup', track, true);
  window.addEventListener('blur', () => { rightAlt = false; });
}

/**
 * The parts of a KeyboardEvent the core reads. The third level: AltGr (Windows sends Ctrl + Alt; Linux reports
 * AltGraph), Right Alt, Ctrl + Alt on Windows and Linux, Option on a Mac.
 */
export function physicalKey(e: KeyboardEvent): PhysicalKey {
  const altGraph = e.getModifierState?.('AltGraph') === true
    || (mac ? e.altKey && !e.ctrlKey && !e.metaKey : (e.ctrlKey && e.altKey && !e.metaKey) || (rightAlt && e.altKey && !e.metaKey));
  return {
    code: e.code, key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
    capsLock: e.getModifierState?.('CapsLock'), altGraph,
  };
}

/** Returns a function that stops mirroring. `active()` false (keyboard hidden): presses are ignored. */
export function mirrorPhysicalKeys(field: HTMLElement, core: KeyboardCore, active: () => boolean): () => void {
  const down = (e: KeyboardEvent): void => {
    if (e.isComposing || !active()) return; // a phone keyboard's composition is not a key
    core.physicalDown(physicalKey(e));
  };
  const up = (e: KeyboardEvent): void => {
    if (e.isComposing) return;
    core.physicalUp(physicalKey(e)); // wherever the focus went meanwhile
  };
  const release = (): void => core.releaseAll();
  field.addEventListener('keydown', down);
  document.addEventListener('keyup', up, true);
  field.addEventListener('blur', release);
  window.addEventListener('blur', release);
  return () => {
    field.removeEventListener('keydown', down);
    document.removeEventListener('keyup', up, true);
    field.removeEventListener('blur', release);
    window.removeEventListener('blur', release);
  };
}

/**
 * Real keys in `field` type the core's layout where it has a physical map (Khmer NiDA on a US keyboard): the key is
 * taken (preventDefault) and its text goes to `type`. Keys the map does not take (shortcuts, Enter, Backspace, a
 * system Khmer layout's own characters) go on as usual. Returns a function that stops it.
 */
export function typePhysicalKeys(field: HTMLElement, core: KeyboardCore, type: (text: string) => void): () => void {
  const down = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
    const text = core.physicalText(physicalKey(e));
    if (text === null) return;
    e.preventDefault();
    if (text) type(text); // "": the layout has nothing on that level, the key types nothing
  };
  field.addEventListener('keydown', down);
  return () => field.removeEventListener('keydown', down);
}
