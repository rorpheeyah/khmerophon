/**
 * The media panel (docs/KEYBOARD.md §8): what the on-screen keyboard shows in place of its keys when a panel key is
 * pressed. Its content comes from providers, one tab each: emoji now; stickers and GIFs later, each a provider with
 * the same interface. The panel owns the frame (the providers' tabs, ABC back to the keys, backspace); a provider
 * owns its tab's content and loads its data when first shown.
 *
 * Rules for every provider: no request to another origin unless it declares `network` (hard rule 1), nothing stored
 * beyond the page session unless the owner decides it, DOM built with nodes (text through textContent, never
 * innerHTML with data), the focus left in the text field (nothing here takes it).
 *
 * Network providers (owner, 2026-12-02: offline sticker packs first; an online GIF provider may come later, opt-in):
 * a provider that needs the network says so (`network: true`) and the panel leaves it out unless the person has
 * turned it on with an explicit switch (`allowNetwork`, default: nothing allowed). None exists yet; no network code here.
 *
 *   .kb-media > .kb-media-body > .kb-media-tab[data-provider]   (one per provider, the open one shown)
 *             > .kb-media-bar  > ABC · [role=tablist] provider tabs · backspace
 */
import { glyphNode } from '../dom/glyphs';
import './media.css';

/** What a provider can do with the page. */
export interface MediaHost {
  /** put text into the text, as typed (an emoji) */
  insertText(text: string): void;
  /** delete back one character from the text */
  backspace(): void;
  /** back to the keys */
  close(): void;
}

export interface MediaProvider {
  /** what a panel key's `to` names ("emoji") */
  readonly id: string;
  /** the tab's name */
  readonly label: string;
  /** build the tab's content into `body`, the first time it is shown (may load data lazily; show a line meanwhile) */
  mount(body: HTMLElement, host: MediaHost): void | Promise<void>;
  /** shown again later */
  shown?(): void;
  /**
   * The provider needs the network (an online GIF search). Off by default: the panel leaves it out until the person
   * turns it on with an explicit switch that shows its privacy notice first (`MediaPanelOptions.allowNetwork`).
   */
  readonly network?: boolean;
}

export interface MediaPanelOptions {
  /** the person switched this network provider on (default: none is) */
  allowNetwork?: (providerId: string) => boolean;
}

/** The providers a panel may show: every offline one, a network one only when the person switched it on. */
export function allowedProviders(providers: readonly MediaProvider[], options: MediaPanelOptions = {}): MediaProvider[] {
  return providers.filter((p) => p.network !== true || options.allowNetwork?.(p.id) === true);
}

export class MediaPanel {
  readonly root: HTMLElement;
  private readonly host: MediaHost;
  private readonly providers: readonly MediaProvider[];
  private readonly tabs = new Map<string, { tab: HTMLButtonElement; body: HTMLElement; mounted: boolean }>();
  private current: string | null = null;
  private repeat: ReturnType<typeof setTimeout> | undefined;

  constructor(host: MediaHost, all: readonly MediaProvider[], options: MediaPanelOptions = {}) {
    this.host = host;
    const providers = allowedProviders(all, options);
    this.providers = providers;
    const root = document.createElement('div');
    root.className = 'kb-media';
    root.hidden = true;
    const body = document.createElement('div');
    body.className = 'kb-media-body';
    const bar = document.createElement('div');
    bar.className = 'kb-media-bar';

    const abc = document.createElement('button');
    abc.type = 'button';
    abc.className = 'kb-media-btn kb-media-abc';
    abc.tabIndex = -1;
    abc.textContent = 'ABC';
    abc.setAttribute('aria-label', 'Back to the keys');
    abc.addEventListener('click', () => host.close());

    const list = document.createElement('div');
    list.className = 'kb-media-tabs';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', 'Panels');
    for (const p of providers) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'kb-media-btn kb-media-tab-btn';
      tab.tabIndex = -1;
      tab.id = `kb-media-tab-${p.id}`;
      tab.dataset['provider'] = p.id;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', 'false');
      tab.setAttribute('aria-controls', `kb-media-${p.id}`);
      tab.textContent = p.label;
      tab.addEventListener('click', () => this.open(p.id));
      const pane = document.createElement('div');
      pane.className = 'kb-media-tab';
      pane.id = `kb-media-${p.id}`;
      pane.dataset['provider'] = p.id;
      pane.setAttribute('role', 'tabpanel');
      pane.setAttribute('aria-labelledby', tab.id);
      pane.hidden = true;
      list.append(tab);
      body.append(pane);
      this.tabs.set(p.id, { tab, body: pane, mounted: false });
    }

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'kb-media-btn kb-media-backspace';
    back.tabIndex = -1;
    back.setAttribute('aria-label', 'Backspace');
    back.append(glyphNode('backspace'));
    // held: deletes again and again, like the key (400 ms, then every 60 ms)
    const stop = (): void => { clearTimeout(this.repeat); this.repeat = undefined; };
    back.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stop();
      host.backspace();
      const again = (): void => { host.backspace(); this.repeat = setTimeout(again, 60); };
      this.repeat = setTimeout(again, 400);
      // let go anywhere (the button may be gone from under the finger: the panel hidden, the view changed)
      for (const t of ['pointerup', 'pointercancel'] as const) window.addEventListener(t, stop, { once: true, capture: true });
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) back.addEventListener(t, stop);
    back.addEventListener('click', (e) => { if (e.detail === 0) host.backspace(); }); // screen reader, no pointer

    const spacer = document.createElement('span');
    spacer.className = 'kb-media-spacer';
    bar.append(abc, list, spacer, back);
    root.append(body, bar);
    // the focus stays in the text field (the grid still scrolls: wheel and touch are not mousedown)
    root.addEventListener('mousedown', (e) => e.preventDefault());
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root = root;
  }

  /** the provider shown now (null: the panel is hidden) */
  get active(): string | null {
    return this.current;
  }

  /** Show provider `id`'s tab (mounted the first time). Unknown ids open the first provider. */
  open(id: string): void {
    const pid = this.tabs.has(id) ? id : this.providers[0]?.id;
    if (pid === undefined) return;
    this.root.hidden = false;
    this.root.dataset['provider'] = pid;
    for (const [k, t] of this.tabs) {
      const on = k === pid;
      t.body.hidden = !on;
      t.tab.setAttribute('aria-selected', String(on));
    }
    const t = this.tabs.get(pid)!;
    const p = this.providers.find((x) => x.id === pid)!;
    if (!t.mounted) {
      t.mounted = true;
      void Promise.resolve(p.mount(t.body, this.host)).catch((e: unknown) => {
        const line = document.createElement('p');
        line.className = 'kb-media-note';
        line.textContent = `${p.label} could not load: ${e instanceof Error ? e.message : String(e)}`;
        t.body.replaceChildren(line);
      });
    } else if (this.current !== pid) p.shown?.();
    this.current = pid;
  }

  hide(): void {
    this.release();
    this.root.hidden = true;
    this.current = null;
  }

  /** Let go of a held backspace (the page went to another view). */
  release(): void {
    clearTimeout(this.repeat);
    this.repeat = undefined;
  }
}
