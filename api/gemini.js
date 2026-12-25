// Vercel serverless function: POST /api/gemini  { prompt: "..." }  ->  { text: "..." }
// It exists so the Gemini API key lives on the server (an env var) and never reaches the browser.
// A visitor can still send their own key in the x-gemini-key header (set in the app's settings).
// Written with the web-standard Request/Response API, so it reads like browser fetch code.

// Tried in order. The free tier often answers 503 "high demand" or 429 "quota", so we retry the
// main model once, then fall back to a lighter model that has its own separate quota.
const PRIMARY = process.env.GEMINI_MODEL || "gemini-3.5-flash";
const FALLBACK = "gemini-3.1-flash-lite";
const ATTEMPTS = [PRIMARY, PRIMARY, FALLBACK, FALLBACK];
const RETRYABLE = new Set([429, 500, 503, 504]);
const MAX_PROMPT_CHARS = 400_000; // roughly 100k tokens, plenty for a small repo

export const config = { maxDuration: 300 }; // big repos plus retries can take a few minutes
const BUDGET_MS = 280_000; // stop retrying before Vercel cuts us off at 300s

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callGemini(model, key, prompt, timeoutMs) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        // Ask for raw JSON back, so the browser can JSON.parse it without stripping ``` fences.
        generationConfig: { responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({}));
    // A response holds candidates -> content -> parts; join the text parts of the first candidate.
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    return { status: res.status, text, error: data.error?.message };
  } catch (err) {
    return { status: 504, error: `${model} took too long (${err.name})` };
  }
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const prompt = body?.prompt; // the body can be the JSON value null
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
    return Response.json({ error: "Prompt is missing or too long." }, { status: 400 });
  }

  // shortcut: anyone can call this endpoint with any prompt. With a free-tier key that only burns the daily quota, never money. Add rate limiting if billing is ever turned on.
  const key = request.headers.get("x-gemini-key") || process.env.GEMINI_API_KEY;
  if (!key) return Response.json({ error: "No Gemini key on the server. Add your own key in Settings." }, { status: 500 });

  const deadline = Date.now() + BUDGET_MS;
  let last;
  for (const [i, model] of ATTEMPTS.entries()) {
    if (i > 0) await sleep(1000 * 2 ** (i - 1)); // back off 1s, 2s, 4s
    const left = deadline - Date.now();
    if (left < 5_000) break; // not enough time for another real try
    last = await callGemini(model, key, prompt, Math.min(90_000, left));
    if (last.status === 200 && last.text) return Response.json({ text: last.text, model });
    console.error(`attempt ${i + 1} (${model}) failed:`, last.status, last.error);
    if (last.status !== 200 && !RETRYABLE.has(last.status)) break; // e.g. 400 bad key: retrying won't help
  }
  const status = last.status === 200 ? 502 : last.status;
  return Response.json({ error: last.error || "Gemini sent back an empty answer. Try again." }, { status });
}
