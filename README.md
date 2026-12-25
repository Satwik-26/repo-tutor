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

## Safety

- **Rate limit**: 30 requests an hour per visitor on the shared key (`overLimit`), plus a Vercel Firewall rule on `/api/gemini` that counts across server copies. The key is on the free tier with no billing, so the worst case is a used-up daily quota, not a bill.
- **Not available in the EEA, UK and Switzerland**: Google's terms require the paid tier there, so the endpoint answers 451.
- **Other websites can't use the endpoint**: it only takes JSON, which browsers block across sites unless the server opts in.
- **Prompt injection**: repo files and quiz answers are marked as untrusted in the prompts, `"""` is stripped from answers so they can't break out of their quotes, and lesson HTML is sanitized. The model has no tools and no secrets in its prompts, so a hostile repo can at worst produce a bad lesson.
- **Browser rules** (`vercel.json`): a Content-Security-Policy only allows this site's own scripts and connections to GitHub, which also protects a visitor's saved key.
- **Monitoring**: `.github/workflows/health.yml` checks the live site and one real Gemini answer every day. GitHub emails when it fails.

No build step and no framework: `index.html`, `style.css`, `app.js` and one function. Libraries (marked, DOMPurify, KaTeX) are vendored in `vendor/`.
