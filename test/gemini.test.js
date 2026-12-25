import test from "node:test";
import assert from "node:assert/strict";
import { POST, overLimit } from "../api/gemini.js";

const ask = () => new Request("http://x/api/gemini", { method: "POST", body: JSON.stringify({ prompt: "hi" }), headers: { "content-type": "application/json", "x-gemini-key": "k" } });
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
  const res = await POST(new Request("http://x/api/gemini", { method: "POST", body: "null", headers: { "content-type": "application/json" } }));
  assert.equal(res.status, 400);
});

test("another website can't use the endpoint: plain text is refused before Gemini is called", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  const res = await POST(new Request("http://x/api/gemini", { method: "POST", body: '{"prompt":"hi"}' }));
  assert.equal(res.status, 415);
  assert.equal(fetch.mock.callCount(), 0);
});

test("the shared key is limited per visitor, an own key is not", async (t) => {
  process.env.GEMINI_API_KEY = "shared";
  t.after(() => delete process.env.GEMINI_API_KEY);
  t.mock.method(globalThis, "fetch", async () => reply(200, { candidates: [{ content: { parts: [{ text: "{}" }] } }] }));
  const send = (headers) =>
    POST(new Request("http://x/api/gemini", { method: "POST", body: '{"prompt":"hi"}', headers: { "content-type": "application/json", ...headers } }));
  for (let i = 0; i < 30; i++) assert.equal((await send({ "x-real-ip": "1.1.1.1" })).status, 200);
  assert.equal((await send({ "x-real-ip": "1.1.1.1" })).status, 429);
  assert.equal((await send({ "x-real-ip": "2.2.2.2" })).status, 200);
  assert.equal((await send({ "x-real-ip": "1.1.1.1", "x-gemini-key": "k" })).status, 200);
});

test("the limit lifts after an hour", () => {
  for (let i = 0; i < 31; i++) overLimit("3.3.3.3", 0);
  assert.equal(overLimit("3.3.3.3", 1000), true);
  assert.equal(overLimit("3.3.3.3", 60 * 60 * 1000), false);
});

test("errors on the shared key don't show Gemini's own message", async (t) => {
  process.env.GEMINI_API_KEY = "shared";
  t.after(() => delete process.env.GEMINI_API_KEY);
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async () => reply(403, { error: { message: "project 12345 denied" } }));
  const res = await POST(new Request("http://x/api/gemini", { method: "POST", body: '{"prompt":"hi"}', headers: { "content-type": "application/json" } }));
  assert.equal(res.status, 403);
  assert.doesNotMatch((await res.json()).error, /12345/);
});

test("visitors from the EU, UK and Switzerland are refused, even with their own key", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => reply(200, { candidates: [{ content: { parts: [{ text: "{}" }] } }] }));
  const from = (country) =>
    POST(new Request("http://x/api/gemini", { method: "POST", body: '{"prompt":"hi"}', headers: { "content-type": "application/json", "x-gemini-key": "k", "x-vercel-ip-country": country } }));
  for (const c of ["DE", "GB", "CH", "NO"]) assert.equal((await from(c)).status, 451);
  assert.equal(fetch.mock.callCount(), 0);
  for (const c of ["TH", "IN", "US"]) assert.equal((await from(c)).status, 200);
});
