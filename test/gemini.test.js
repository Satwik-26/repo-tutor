import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../api/gemini.js";

const ask = () => new Request("http://x/api/gemini", { method: "POST", body: JSON.stringify({ prompt: "hi" }), headers: { "x-gemini-key": "k" } });
const reply = (status, body) => new Response(JSON.stringify(body), { status });

test("retries on 'high demand' and falls back to the lighter model", { timeout: 20_000 }, async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    seen.push(url.split("/models/")[1].split(":")[0]);
    return seen.length < 3
      ? reply(503, { error: { message: "This model is currently experiencing high demand" } })
      : reply(200, { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] });
  });
  const res = await POST(ask());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { text: '{"ok":true}', model: "gemini-3.1-flash-lite" });
  assert.deepEqual(seen, ["gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.1-flash-lite"]);
});

test("does not retry a bad key", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => reply(400, { error: { message: "API key not valid" } }));
  const res = await POST(ask());
  assert.equal(res.status, 400);
  assert.equal(fetch.mock.callCount(), 1);
});

test("a null body is a 400, not a crash", async () => {
  const res = await POST(new Request("http://x/api/gemini", { method: "POST", body: "null" }));
  assert.equal(res.status, 400);
});
