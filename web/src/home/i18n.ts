/**
 * The landing page's two languages (EN, ខ្មែរ). The page's own text is in index.html in both languages (`.l-en` /
 * `.l-km`, CSS shows one: no flash, no script needed); this file holds only what scripts write: attributes (labels,
 * placeholder, alt), the title, and the demo's and the hero card's words.
 *
 * The choice is a UI preference kept in this browser (localStorage `khmerophon.lang`), set before the first paint by
 * the inline script in index.html's <head> (stored choice, else the browser's language). Khmer strings: written for
 * this page, to be checked by the owner (list in the lane's report).
 */
export type Lang = 'en' | 'km';

const KEY = 'khmerophon.lang';

const TEXT = {
  en: {
    title: 'Khmerophon: type Khmer the way you chat',
    langGroup: 'Language',
    sections: 'Sections',
    close: 'Close',
    demoFailed: 'The demo could not load.',
    reload: 'Reload',
    themeDark: 'Switch to dark theme',
    themeLight: 'Switch to light theme',
    examples: 'Examples',
    chatLog: 'Messages',
    suggestions: 'Suggestions',
    placeholder: 'Type Sing Khmer, e.g. nh tv psar',
    input: 'Message in Sing Khmer',
    send: 'Send the #1',
    diagramAlt: 'Diagram, how a key becomes Khmer: you type Sing Khmer; the text is cut into chunks of 6 words and '
      + 'tokenized; the encoder reads it; the decoder writes one Khmer letter per step; the search keeps '
      + 'the #1 and the top 5 for the suggestion bar. In the browser, the page, the engine worker, the model check, the '
      + 'service worker and the model files all run on your device; nothing typed leaves it. The diagram is drawn for the '
      + 'KV-cache export of the model, which is not on the site yet: the site runs the original export, without the caches.',
    pause: 'Pause',
    play: 'Play',
    keys: (n: number, of: number) => `${n} / ${of} keys`,
    everyKey: 'on every key',
    afterPause: '+ top 5 after a pause',
    idle: 'Tap the box or a “Try” example to start.',
    starting: 'Starting the model…',
    download: 'Downloading the model…',
    offline: 'Loading from the offline copy…',
    build: 'Preparing the model…',
    warmup: 'Warming up…',
    ready: (t: string) => `Ready in ${t}, on this device`,
    failed: 'The model failed to load.',
    retry: 'Retry',
    stillLoading: 'One moment: the model is still loading.',
    time: (q: string, t: string) => `#1 ${q}${t ? ` · top 5 ${t}` : ''}`,
    empty: 'Suggestions appear here',
    rank: (n: number) => `Suggestion ${n}`,
    you: 'You typed',
  },
  km: {
    title: 'Khmerophon៖ វាយខ្មែរ ដូចអ្នកឆាតរាល់ថ្ងៃ',
    langGroup: 'ភាសា',
    sections: 'ផ្នែក',
    close: 'បិទ',
    demoFailed: 'ការសាកល្បងផ្ទុកមិនបាន។',
    reload: 'ផ្ទុកឡើងវិញ',
    themeDark: 'ប្តូរទៅផ្ទៃងងឹត',
    themeLight: 'ប្តូរទៅផ្ទៃភ្លឺ',
    examples: 'ឧទាហរណ៍',
    chatLog: 'សារ',
    suggestions: 'ជម្រើស',
    placeholder: 'វាយជាអក្សរឡាតាំង ឧ. nh tv psar',
    input: 'សារជាអក្សរឡាតាំង',
    send: 'ផ្ញើជម្រើសទី១',
    diagramAlt: 'ដ្យាក្រាម របៀបដែលគ្រាប់ចុចមួយក្លាយជាអក្សរខ្មែរ៖ អ្នកវាយជាអក្សរឡាតាំង អត្ថបទត្រូវកាត់ជាផ្នែក ៦ ពាក្យ '
      + 'ហើយបំប្លែងជាលេខ។ encoder អានវា។ decoder សរសេរអក្សរខ្មែរមួយ ក្នុងមួយជំហាន។ ការស្វែងរក រក្សាជម្រើសទី១ និងជម្រើស ៥ '
      + 'សម្រាប់របារជម្រើស។ ក្នុងកម្មវិធីរុករក ទំព័រ ម៉ាស៊ីន ការពិនិត្យម៉ូដែល service worker និងឯកសារម៉ូដែល '
      + 'ដំណើរការលើឧបករណ៍របស់អ្នកទាំងអស់ ហើយអ្វីដែលវាយ មិនចេញពីវាទេ។ ដ្យាក្រាមនេះគូរសម្រាប់ការនាំចេញជាមួយ KV cache '
      + 'ដែលមិនទាន់នៅលើគេហទំព័រ៖ គេហទំព័រប្រើការនាំចេញដើម ដោយគ្មាន cache។',
    pause: 'ផ្អាក',
    play: 'លេង',
    keys: (n: number, of: number) => `${n} / ${of} គ្រាប់ចុច`,
    everyKey: 'រាល់គ្រាប់ចុច',
    afterPause: '+ ជម្រើស ៥ ក្រោយការឈប់',
    idle: 'ប៉ះប្រអប់ ឬឧទាហរណ៍ «សាកល្បង» ដើម្បីចាប់ផ្តើម។',
    starting: 'កំពុងចាប់ផ្តើមម៉ូដែល…',
    download: 'កំពុងទាញយកម៉ូដែល…',
    offline: 'កំពុងបើកពីច្បាប់ចម្លងក្រៅបណ្តាញ…',
    build: 'កំពុងរៀបចំម៉ូដែល…',
    warmup: 'ជិតរួចរាល់…',
    ready: (t: string) => `រួចរាល់ក្នុង ${t} លើឧបករណ៍នេះ`,
    failed: 'ម៉ូដែលទាញយកមិនបាន។',
    retry: 'ព្យាយាមម្តងទៀត',
    stillLoading: 'សូមរង់ចាំបន្តិច៖ ម៉ូដែលកំពុងផ្ទុក។',
    time: (q: string, t: string) => `ទី១ ${q}${t ? ` · ៥ ជម្រើស ${t}` : ''}`,
    empty: 'ជម្រើសនឹងបង្ហាញនៅទីនេះ',
    rank: (n: number) => `ជម្រើសទី${n}`,
    you: 'អ្នកបានវាយ',
  },
} as const;

export type Words = (typeof TEXT)[Lang];

export function lang(): Lang {
  return document.documentElement.dataset['lang'] === 'km' ? 'km' : 'en';
}

export function words(l: Lang = lang()): Words {
  return TEXT[l];
}

/** Attributes and the title in the page's language (elements marked `data-i18n-label|placeholder|alt="key"`). */
export function applyAttributes(): void {
  const w = words() as unknown as Record<string, unknown>;
  const text = (k: string | undefined): string | null => (k && typeof w[k] === 'string' ? (w[k] as string) : null);
  document.title = words().title;
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    const v = text(el.dataset['i18nLabel']);
    if (v !== null) el.setAttribute('aria-label', v);
  }
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) {
    const v = text(el.dataset['i18nPlaceholder']);
    if (v !== null) el.placeholder = v;
  }
  for (const el of document.querySelectorAll<HTMLImageElement>('[data-i18n-alt]')) {
    const v = text(el.dataset['i18nAlt']);
    if (v !== null) el.alt = v;
  }
}

/** Switch the page's language; `remember` keeps it in this browser (the toggle), a UI preference only. */
export function setLang(l: Lang, remember: boolean): void {
  const root = document.documentElement;
  root.dataset['lang'] = l;
  root.lang = l;
  if (remember) {
    try { localStorage.setItem(KEY, l); } catch { /* storage blocked: the choice lasts for this page */ }
  }
  applyAttributes();
  document.dispatchEvent(new CustomEvent('khmerophon:lang', { detail: l }));
}
