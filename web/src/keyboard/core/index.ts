/** The headless keyboard: layouts as data + key state and behaviour. No DOM (docs/KEYBOARD.md). */
export {
  KeyboardCore, type Clock, type KeyAction, type KeyboardOptions, type KeyboardState, type PhysicalKey, type Popup,
  type PopupItem, type ShiftState,
} from './keyboard';
export {
  inSystemRange, LAYOUT_FORMAT, LayoutError, parseLayout, type Alt, type AltSpec, type AltsSpec, type Key, type KeyKind,
  type KeySpec, type Layout, type LayoutSpec, type Page, type PageSpec, type PerLayer, type PhysicalLevel,
  type PhysicalMap, type PhysicalSpec,
} from './layout';
