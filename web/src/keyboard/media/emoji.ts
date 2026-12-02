/**
 * The emoji provider of the media panel: Unicode's emoji by category (emoji-data.json, made by
 * web/scripts/gen-emoji.mjs from emoji-test.txt at a pinned version), drawn with the system's emoji font (no image
 * set, no request), loaded the first time the tab opens so the page's first paint does not grow.
 *
 * Recents: the emoji inserted in this page session, newest first, kept in memory only (a reload forgets them;
 * keeping them across visits would store what the person typed, an owner decision under Security-by-Default).
 * Not here yet: skin tones (the data keeps only the default tone), search.
 */
import type { MediaHost, MediaProvider } from './panel';

interface EmojiGroup {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly emoji: readonly string[];
  readonly names: readonly string[];
}

interface EmojiData {
  readonly unicode: string;
  readonly groups: readonly EmojiGroup[];
}

const RECENT_MAX = 32;
/** this page session only: never stored, never sent */
const recents: { emoji: string; name: string }[] = [];

function remember(emoji: string, name: string): void {
  const i = recents.findIndex((r) => r.emoji === emoji);
  if (i >= 0) recents.splice(i, 1);
  recents.unshift({ emoji, name });
  recents.length = Math.min(recents.length, RECENT_MAX);
}

const RECENT = { id: 'recent', name: 'Recent', icon: '🕘' };

class EmojiTab {
  private readonly data: EmojiData;
  private readonly cats: HTMLElement;
  private readonly grid: HTMLElement;
  private current = '';

  constructor(body: HTMLElement, host: MediaHost, data: EmojiData) {
    this.data = data;
    const wrap = document.createElement('div');
    wrap.className = 'emoji';
    this.cats = document.createElement('div');
    this.cats.className = 'emoji-cats';
    this.cats.setAttribute('role', 'tablist');
    this.cats.setAttribute('aria-label', `Emoji categories (Unicode ${data.unicode})`);
    this.grid = document.createElement('div');
    this.grid.className = 'emoji-grid';
    this.grid.id = 'emoji-grid';
    this.grid.setAttribute('role', 'tabpanel');
    for (const g of [RECENT, ...data.groups]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emoji-cat';
      b.tabIndex = -1;
      b.dataset['cat'] = g.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', 'false');
      b.setAttribute('aria-controls', this.grid.id);
      b.setAttribute('aria-label', g.name);
      b.title = g.name;
      b.textContent = g.icon;
      b.addEventListener('click', () => this.show(g.id));
      this.cats.append(b);
    }
    this.grid.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.emoji-key') : null;
      if (!b || !this.grid.contains(b)) return;
      const text = b.textContent ?? '';
      if (!text) return;
      host.insertText(text);
      remember(text, b.getAttribute('aria-label') ?? text);
    });
    wrap.append(this.cats, this.grid);
    body.replaceChildren(wrap);
    this.shown();
  }

  /** Opened (again): recents first when there are any. Recents are redrawn only here, never under the finger. */
  shown(): void {
    this.show(recents.length > 0 ? RECENT.id : this.data.groups[0]!.id, true);
  }

  private show(id: string, force = false): void {
    if (id === this.current && !force) return;
    this.current = id;
    for (const c of this.cats.querySelectorAll<HTMLElement>('.emoji-cat')) {
      const on = c.dataset['cat'] === id;
      c.setAttribute('aria-selected', String(on));
      if (!on) continue;
      this.grid.setAttribute('aria-label', c.getAttribute('aria-label') ?? '');
      // keep the chosen tab in the strip's view (the strip only: the page does not scroll)
      const s = this.cats;
      if (c.offsetLeft < s.scrollLeft) s.scrollLeft = c.offsetLeft;
      else if (c.offsetLeft + c.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollLeft = c.offsetLeft + c.offsetWidth - s.clientWidth;
    }
    const g = this.data.groups.find((x) => x.id === id);
    const items = g ? g.emoji.map((e, i) => ({ emoji: e, name: g.names[i] ?? e })) : recents.slice();
    if (items.length === 0) {
      const p = document.createElement('p');
      p.className = 'kb-media-note';
      p.textContent = 'Emoji you insert show here, for this visit only (not saved).';
      this.grid.replaceChildren(p);
    } else {
      this.grid.replaceChildren(...items.map((x) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'emoji-key';
        b.tabIndex = -1;
        b.setAttribute('aria-label', x.name);
        b.title = x.name;
        b.textContent = x.emoji;
        return b;
      }));
    }
    this.grid.scrollTop = 0;
  }
}

/** The emoji tab. Its data is a separate chunk, fetched from this site the first time the tab opens. */
export function emojiProvider(): MediaProvider {
  let tab: EmojiTab | null = null;
  return {
    id: 'emoji',
    label: 'Emoji',
    async mount(body, host) {
      const wait = document.createElement('p');
      wait.className = 'kb-media-note';
      wait.textContent = 'Loading emoji…';
      body.replaceChildren(wait);
      const data = (await import('./emoji-data.json')).default as unknown as EmojiData;
      tab = new EmojiTab(body, host, data);
    },
    shown() {
      tab?.shown();
    },
  };
}
