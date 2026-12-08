/**
 * The docs (docs/DESIGN.md §9): the hub at docs/ and its two books, one page per chapter. The single list of what
 * exists: the build (src/docs/build.ts) takes the page inputs, the rail's chapter list, the top bar, the page titles,
 * the next / previous links and each book's footer from here; e2e-docs.mjs crawls what it links.
 *
 * Plain data, no DOM and no Node: vite.config.ts imports it (and hands it to build.ts), and so does e2e-docs.mjs.
 * A page's file is web/docs/<book>/<file>; its text is the book's own (moved from docs/book/, reviewed there).
 */
export interface DocsPage {
  /** file name in web/docs/<book>/ (and in dist/docs/<book>/) */
  file: string;
  /** the number shown in the rail and the top bar ("4", "07", "G"); none for a book's cover */
  num?: string;
  /** the name in the rail, the top bar, the title and the next / previous links */
  title: string;
}

export interface DocsBook {
  id: 'report' | 'learn';
  title: string;
  /** one line: the hub card and the page description */
  summary: string;
  /** Lucide glyph name (src/ui/icons.ts or src/docs/icons.ts) */
  icon: string;
  /** what "n of m" counts in the top bar */
  unit: string;
  /** the status bar's left cell: when the book was written, from what */
  snapshot: string;
  /** the footer under every page of the book (HTML: the book's own words) */
  foot: string;
  /** in reading order; the first is the book's index.html */
  pages: DocsPage[];
}

export const BOOKS: readonly DocsBook[] = [
  {
    id: 'report',
    title: 'Project report',
    summary: 'What Khmerophon has built so far: what is live, the numbers before and after, the timeline, the decisions and the credits. Every number names its file or commit.',
    icon: 'file-text',
    unit: 'page',
    snapshot: 'Snapshot 2026-12-05 · 41d6c1d',
    foot: '<p>Written 2026-12-05 from the docs and git history at <code>41d6c1d</code>.</p>\n'
      + '<p>Every number, date and decision names its file or commit in small print. v2 results are not in this report: they were pending when it was written.</p>',
    pages: [
      { file: 'index.html', num: '1', title: 'Overview' },
      { file: 'v1-v2.html', num: '2', title: 'v1 & v2' },
      { file: 'features.html', num: '3', title: 'Features' },
      { file: 'numbers.html', num: '4', title: 'Numbers' },
      { file: 'timeline.html', num: '5', title: 'Timeline' },
      { file: 'decisions.html', num: '6', title: 'Decisions' },
      { file: 'credits.html', num: '7', title: 'Credits' },
      { file: 'glossary.html', num: '8', title: 'Glossary' },
    ],
  },
  {
    id: 'learn',
    title: 'Learning guide',
    summary: 'A course in natural language processing taught through this repository’s code: transliteration, Transformers, training, data, decoding, speed, evaluation and research, with exercises.',
    icon: 'graduation-cap',
    unit: 'chapter',
    snapshot: 'Written 2026-12-05 · no v2 results',
    foot: '<p>Khmerophon learning guide. The model in the app is akkhara-mini by Ing Muyleang (Apache-2.0); Khmerophon is a hard fork of Akkhara Keyboard by Ing Muyleang.</p>',
    pages: [
      { file: 'index.html', title: 'Contents' },
      { file: '00-start.html', num: '00', title: 'Start here: the map' },
      { file: '01-task.html', num: '01', title: 'The task' },
      { file: '02-text-as-numbers.html', num: '02', title: 'Text as numbers' },
      { file: '03-neural-networks.html', num: '03', title: 'Neural networks' },
      { file: '04-transformers.html', num: '04', title: 'Transformers' },
      { file: '05-training.html', num: '05', title: 'Training seq2seq' },
      { file: '06-data.html', num: '06', title: 'Data and licences' },
      { file: '07-decoding.html', num: '07', title: 'Decoding' },
      { file: '08-fast-and-small.html', num: '08', title: 'Fast and small' },
      { file: '09-evaluation.html', num: '09', title: 'Evaluation' },
      { file: '10-input-methods.html', num: '10', title: 'Input methods and HCI' },
      { file: '11-ethics.html', num: '11', title: 'Ethics, privacy, licences' },
      { file: '12-research.html', num: '12', title: 'From project to research' },
      { file: 'glossary.html', num: 'G', title: 'Glossary' },
    ],
  },
];

/** The hub: web/docs/index.html. */
export const HUB = {
  title: 'Docs',
  summary: 'Khmerophon’s docs: a project report and a learning guide, written from the repository’s own docs and code.',
} as const;

/** Every docs page as a path under web/docs/ ("index.html", "report/numbers.html", ...): the build's inputs. */
export function docsPaths(): string[] {
  return ['index.html', ...BOOKS.flatMap((b) => b.pages.map((p) => `${b.id}/${p.file}`))];
}
