/**
 * Learning guide: "chapter done" ticks (ported from the guide's learn.js). Kept in this browser only
 * (localStorage khmerophon.learn.done, a list of chapter numbers such as "07"; docs/SECURITY.md W5): nothing leaves
 * the device, and the pages read the same without it.
 *
 * Shown on every element with data-ch (the rail's chapters, the phone card's list, the cover's list): class is-done,
 * the rail's check mark, and the cover's status word; the cover's progress bar counts the numbered chapters done.
 */
const KEY = 'khmerophon.learn.done';

function read(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return []; // storage blocked or a bad value: no ticks
  }
}

function write(list: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: the tick is not remembered */
  }
}

function paint(): void {
  const done = read();
  for (const el of document.querySelectorAll<HTMLElement>('[data-ch]')) {
    const on = done.includes(el.dataset['ch'] ?? '');
    el.classList.toggle('is-done', on);
    const mark = el.querySelector<HTMLElement>('.rail-done');
    if (mark) mark.hidden = !on;
    const st = el.querySelector('.st');
    if (st) st.textContent = on ? 'Done' : '';
  }
  const bar = document.getElementById('progress-bar');
  const txt = document.getElementById('progress-text');
  if (bar && txt) {
    const total = Number(bar.dataset['total']) || 1;
    const n = done.filter((x) => /^\d\d$/.test(x)).length;
    bar.style.width = `${Math.min(100, Math.round((100 * n) / total))}%`;
    txt.textContent = `${n} of ${total} chapters done`;
  }
}

export function initProgress(): void {
  if (document.body.dataset['docs'] !== 'learn') return;
  const box = document.getElementById('done');
  if (box instanceof HTMLInputElement) {
    const ch = box.dataset['ch'] ?? '';
    box.checked = read().includes(ch);
    box.addEventListener('change', () => {
      const list = read().filter((x) => x !== ch);
      if (box.checked) list.push(ch);
      write(list);
      paint();
    });
  }
  addEventListener('storage', (e) => { // ticked in another tab of the guide
    if (e.key !== KEY) return;
    if (box instanceof HTMLInputElement) box.checked = read().includes(box.dataset['ch'] ?? '');
    paint();
  });
  paint();
}
