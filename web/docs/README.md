# Docs pages

The site's docs: the hub (`index.html`, served at `docs/`) and two books, one page per chapter.

| Book | Folder | Served at | Written | Limits |
|---|---|---|---|---|
| Project report | `report/` | `docs/report/` | 2026-12-05, from the repo's docs and git history at `41d6c1d` | no v2 results (pending when written); a snapshot, not kept up to date |
| Learning guide | `learn/` | `docs/learn/` | 2026-12-05 | no v2 results; the notebooks stay in `docs/book/learn/notebooks/` |

Design: `docs/DESIGN.md` §9. Licences: `docs/ATTRIBUTION.md` (rows for `web/docs/**`) and the Licences view.

## A page

A page holds its text only:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>…</title>
</head>
<body>
<article class="prose">
<p class="label">Chapter 7</p>
<h1>…</h1>
…
</article>
</body>
</html>
```

The build (`web/src/docs/build.ts`, a Vite plugin) keeps the `<article>` and writes everything else: the head
(CSP, theme before the first paint, favicon), the playground's shell (rail with the book's chapters, top bar,
status bar), the panel (On this page, and each part's sources and code paths), next / previous links and the book's
footer. `web/src/docs/books.ts` is the list of pages: the build takes the inputs, titles, chapter numbers and order
from it, and `npm run e2e` crawls what it lists. The page's own `<title>` is not used.

- Parts: every `<h2>` starts one ("On this page"); it gets an id from its words unless it has one.
- Sources of a part: `<p class="src">Sources: …</p>` (or a `span`); repository paths in its text and in `<code>`
  in the part become its code paths.
- Classes: the books' own (`.box`, `.callout`, `.ex`, `figure .fig`, `.gloss`, `.unsure`, …), styled in
  `web/src/docs/docs.css` under `.prose`, and the site's (`.label`, `.pill ok|warn|bad|info`, `.table-wrap`).
- Rules: no scripts in a page (the CSP blocks inline ones; the build adds the only script); `style=` only to set a
  custom property a class reads (`style="--w:25.8"` on the report's bars); nothing loaded from another site (papers
  are cited, not linked); Khmer text in `lang="km"` elements; `href`s relative (`../../playground/`).

## Add or rename a page

1. Write `web/docs/<book>/<file>.html` as above.
2. Add it to the book's `pages` in `web/src/docs/books.ts` (order = next / previous).
3. `npm run build`, then `node scripts/e2e-docs.mjs --no-build` (every page loads, every link and `#anchor`
   resolves, theme, panel, phone, pager, ticks, shots in `web/out/e2e/`). CI checks each page's CSP, script and
   stylesheet (`.github/workflows/pages.yml`).

The guide's glossary entries live in `learn/glossary.py`: edit them there, then
`python3 web/docs/learn/glossary.py web/docs/learn/glossary.html`.

## Privacy

The pages load only the site's own files. The guide's "done" ticks stay in the browser (`localStorage`
`khmerophon.learn.done`, chapter numbers only); the panel's open / closed choice is `khmerophon.docs.panel`
(docs/SECURITY.md W5). The docs are not in the offline copy: a visited page is cached by the browser as usual.
