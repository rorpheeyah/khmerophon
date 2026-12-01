/**
 * Mirror the real keyboard on the on-screen one: keys pressed while typing in `field` light up, Shift and Caps Lock
 * show the shift layer. Only state goes to the core (which key is down), nothing is kept or logged; a key held while
 * the page loses focus is let go.
 */
import type { KeyboardCore, PhysicalKey } from '../core';

function physical(e: KeyboardEvent): PhysicalKey {
  return {
    code: e.code, key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
    capsLock: e.getModifierState?.('CapsLock'),
  };
}

/** Returns a function that stops mirroring. `active()` false (keyboard hidden): presses are ignored. */
export function mirrorPhysicalKeys(field: HTMLElement, core: KeyboardCore, active: () => boolean): () => void {
  const down = (e: KeyboardEvent): void => {
    if (e.isComposing || !active()) return; // a phone keyboard's composition is not a key
    core.physicalDown(physical(e));
  };
  const up = (e: KeyboardEvent): void => {
    if (e.isComposing) return;
    core.physicalUp(physical(e)); // wherever the focus went meanwhile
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
