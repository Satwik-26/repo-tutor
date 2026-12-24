# Repo Tutor

[![CI](https://github.com/Satwik-26/repo-tutor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Satwik-26/repo-tutor/actions/workflows/ci.yml)

Paste a public GitHub repo and learn it one section at a time. For each section you get:

1. **What this part does**, walking through the code
2. **Why it was done that way**
3. **The concepts behind it**, with rendered math and tables
4. Two questions: a multiple choice (checked in the browser) and a written answer (graded by Gemini with feedback)

The next section unlocks once you've answered both.

## How it works

```
browser (app.js)                                   server (api/gemini.js)
  1. GitHub API: list files, download code ─┐
  2. "split this repo into sections"  ──────┼────▶  adds the API key, calls Gemini, returns JSON
  3. "teach section N + write a quiz" ──────┤
  4. "grade this answer"              ──────┘
```

- **Picking files** (`pickFiles`): README first, then shallow files before deep ones, skipping data folders, builds and lock files, up to ~200k characters. Notebooks are cut down to their cell sources.
- **Structured output**: every prompt asks Gemini for a fixed JSON shape, and the server sets `responseMimeType: "application/json"`, so the browser can `JSON.parse` the answer and drop each field into its card.
- **Math rendering** (`renderMarkdown`): LaTeX is pulled out *before* markdown parsing, because the markdown parser would turn `TP_c` into italics. It's rendered with KaTeX and put back afterwards. Gemini's text is sanitized with DOMPurify since it's based on someone else's code.
- **Prefetch**: while you read section N, section N+1 is already being written.
- **Key safety**: the Gemini key is a Vercel environment variable and never reaches the browser. Visitors can paste their own free key in Settings (kept in their browser's localStorage).

## Run it

```
npm test                      # unit tests for the repo parsing helpers
vercel dev                    # local server with the /api function
```

Environment variables on Vercel: `GEMINI_API_KEY` (from aistudio.google.com/apikey), optional `GEMINI_MODEL` (default `gemini-3.5-flash`).

No build step and no framework: `index.html`, `style.css`, `app.js` and one function. Libraries (marked, DOMPurify, KaTeX) are vendored in `vendor/`.
