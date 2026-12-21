// Vercel serverless function: POST /api/gemini  { prompt: "..." }  ->  { text: "..." }
// It exists so the Gemini API key lives on the server (an env var) and never reaches the browser.
// A visitor can still send their own key in the x-gemini-key header (set in the app's settings).

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
const MAX_PROMPT_CHARS = 400_000; // roughly 100k tokens, plenty for a small repo

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  const prompt = req.body?.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
    return res.status(400).json({ error: "Prompt is missing or too long." });
  }

  // shortcut: anyone can call this endpoint with any prompt. With a free-tier key that only burns the daily quota, never money. Add rate limiting if billing is ever turned on.
  const key = req.headers["x-gemini-key"] || process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "No Gemini key on the server. Add your own key in Settings." });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const gemini = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      // Ask for raw JSON back, so the browser can JSON.parse it without stripping ``` fences.
      generationConfig: { responseMimeType: "application/json" },
    }),
  });

  const data = await gemini.json().catch(() => ({}));
  if (!gemini.ok) {
    const msg = data.error?.message || `Gemini returned ${gemini.status}`;
    return res.status(gemini.status).json({ error: msg });
  }

  // A response holds candidates -> content -> parts; join the text parts of the first candidate.
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  if (!text) return res.status(502).json({ error: "Gemini sent back an empty answer. Try again." });
  res.status(200).json({ text });
}
