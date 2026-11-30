/** Icons as DOM nodes, for the few places that change an icon at run time (theme, Copy, offline badge, rail). */
import { iconSvg, type IconName } from './icons';

export function iconNode(name: IconName, extraClass = ''): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = iconSvg(name, extraClass); // a constant from icons.ts, never typed text
  return t.content.firstElementChild as SVGSVGElement;
}

/** Replace the first icon in `host` (or put one in front). */
export function swapIcon(host: Element, name: IconName): void {
  const next = iconNode(name);
  const old = host.querySelector('svg.icon');
  if (old) old.replaceWith(next);
  else host.prepend(next);
}
