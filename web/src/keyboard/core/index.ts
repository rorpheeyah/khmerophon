/** The headless keyboard: layouts as data + key state and behaviour. No DOM (docs/KEYBOARD.md). */
export { KeyboardCore, type Clock, type KeyAction, type KeyboardOptions, type KeyboardState, type PhysicalKey, type ShiftState } from './keyboard';
export { LAYOUT_FORMAT, LayoutError, parseLayout, type Key, type KeyKind, type KeySpec, type Layout, type LayoutSpec, type PerLayer } from './layout';
