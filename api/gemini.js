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

// Requests on the shared key, per visitor. A full lesson takes about 15 calls.
// shortcut: counts live in this server's memory, so they reset when Vercel starts a new copy. The hard
// limit is the Vercel Firewall rule (see README). Use a shared store like Redis if billing is ever on.
const LIMIT = 30;
const WINDOW_MS = 60 * 60 * 1000;
const seen = new Map(); // ip -> { count, resetAt }

export function overLimit(ip, now = Date.now()) {
  for (const [k, v] of seen) if (v.resetAt <= now) seen.delete(k); // don't keep old visitors around
  const visitor = seen.get(ip) ?? { count: 0, resetAt: now + WINDOW_MS };
  seen.set(ip, visitor);
  return ++visitor.count > LIMIT;
}

// Google only allows apps on the free Gemini tier outside the EEA, Switzerland and the UK:
// https://ai.google.dev/gemini-api/terms (Use Restrictions). Delete this check if the key moves to the paid tier.
const BLOCKED = new Set((
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " + // EU
  "AX GF GP MF MQ RE YT " + // parts of the EU with their own country code
  "IS LI NO CH GB"
).split(" "));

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
  // Browsers only let another website send JSON here if we allow it, and we don't. Plain text would get through.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Send JSON." }, { status: 415 });
  }
  // Vercel works the country out from the IP address and sets this header itself.
  if (BLOCKED.has(request.headers.get("x-vercel-ip-country"))) {
    return Response.json({ error: "Sorry, Repo Tutor isn't available in the EU, UK or Switzerland, because Google doesn't allow its free Gemini there." }, { status: 451 });
  }
  const body = await request.json().catch(() => ({}));
  const prompt = body?.prompt; // the body can be the JSON value null
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
    return Response.json({ error: "Prompt is missing or too long." }, { status: 400 });
  }

  const ownKey = request.headers.get("x-gemini-key");
  const key = ownKey || process.env.GEMINI_API_KEY;
  if (!key) return Response.json({ error: "No Gemini key on the server. Add your own key in Settings." }, { status: 500 });
  // Vercel sets x-real-ip itself, so a visitor can't fake it.
  if (!ownKey && overLimit(request.headers.get("x-real-ip") ?? "unknown")) {
    return Response.json({ error: "Too many requests. Add your own free key in Settings." }, { status: 429 });
  }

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
  // Gemini's own message can name the project behind the key, so only show it to the key's owner.
  const reason = ownKey && last.error;
  return Response.json({ error: reason || "Gemini couldn't answer. Try again in a minute." }, { status });
}
