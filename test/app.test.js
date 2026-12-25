import test from "node:test";
import assert from "node:assert/strict";
import { parseRepo, pickFiles, notebookToText } from "../app.js";

test("parseRepo accepts the common ways people paste a repo", () => {
  const want = { owner: "Satwik-26", name: "thai-review-analyzer" };
  assert.deepEqual(parseRepo("Satwik-26/thai-review-analyzer"), want);
  assert.deepEqual(parseRepo("https://github.com/Satwik-26/thai-review-analyzer"), want);
  assert.deepEqual(parseRepo("github.com/Satwik-26/thai-review-analyzer.git"), want);
  assert.deepEqual(parseRepo("https://github.com/Satwik-26/thai-review-analyzer/tree/main/src"), want);
  assert.equal(parseRepo("not a repo"), null);
});

test("pickFiles keeps code, drops data, puts README first", () => {
  const tree = [
    { type: "blob", path: "src/baseline.py", size: 1800 },
    { type: "blob", path: "data/w_review_train.csv", size: 57_000_000 },
    { type: "blob", path: "data/notes.md", size: 100 },
    { type: "blob", path: "README.md", size: 1600 },
    { type: "blob", path: "package-lock.json", size: 500 },
    { type: "tree", path: "src", size: 0 },
  ];
  assert.deepEqual(pickFiles(tree).map((f) => f.path), ["README.md", "src/baseline.py"]);
});

test("notebookToText keeps cell sources and drops outputs", () => {
  const nb = JSON.stringify({ cells: [{ cell_type: "code", source: ["x = 1\n", "print(x)"], outputs: [{ text: "1" }] }] });
  assert.equal(notebookToText(nb), "# --- code cell ---\nx = 1\nprint(x)");
});

import { checkCourse, checkLesson, shuffleOptions, renderMarkdown, loadRepo } from "../app.js";

test("shuffleOptions moves the options but keeps the answer pointing at the same text", () => {
  const mcq = { question: "q", options: ["right", "b", "c", "d"], answer: 0 };
  const out = shuffleOptions(mcq, () => 0); // always swap with index 0, a fixed reorder
  assert.equal(out.options[out.answer], "right");
  assert.notEqual(out.answer, 0);
  assert.deepEqual([...out.options].sort(), ["b", "c", "d", "right"]);
});

test("checkCourse and checkLesson reject incomplete answers and tidy files", () => {
  assert.throws(() => checkCourse({ title: "t", sections: [] }), /incomplete/);
  assert.deepEqual(checkCourse({ title: "t", sections: [{ title: "s", files: "README.md" }] }).sections[0].files, ["README.md"]);
  const L = { what: "w", why: "y", concepts: "c", open: { question: "q" }, mcq: { options: ["a", "b"], answer: "1" } };
  assert.equal(checkLesson(L), L);
  assert.throws(() => checkLesson({ ...L, mcq: { options: ["a", "b"], answer: 5 } }), /incomplete/);
  assert.throws(() => checkLesson({ ...L, mcq: { options: ["a", "b"], answer: null } }), /incomplete/);
});

test("renderMarkdown renders math but leaves code and prices alone", () => {
  globalThis.katex = { renderToString: (t, o) => `<M${o.displayMode ? "d" : ""}>${t}</M>` };
  globalThis.marked = { parse: (s) => s };
  globalThis.DOMPurify = { sanitize: (s) => s };
  assert.equal(renderMarkdown("F1 is $\\frac{2PR}{P+R}$"), "F1 is <M>\\frac{2PR}{P+R}</M>");
  assert.equal(renderMarkdown("$$x_c$$"), "<Md>x_c</M>");
  assert.equal(renderMarkdown("run `echo $HOME $USER` now"), "run `echo $HOME $USER` now");
  assert.equal(renderMarkdown("```sh\ncd $DIR && ls $DIR\n```"), "```sh\ncd $DIR && ls $DIR\n```");
  assert.equal(renderMarkdown("costs $5 and $10"), "costs $5 and $10");
  assert.equal(renderMarkdown("literal %%MATH7%%"), "literal %%MATH7%%");
});

// Fake GitHub: `files` maps path to content, every other file is 1,000 characters.
function mockGitHub(t, tree, files = {}) {
  const downloads = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("/git/trees/")) return Response.json({ tree });
    if (url.includes("api.github.com")) return Response.json({ default_branch: "main" });
    const path = url.split("/main/")[1];
    downloads.push(path);
    return new Response(files[path] ?? "x".repeat(1000));
  });
  return downloads;
}
const blob = (path, size = 1000) => ({ type: "blob", path, size });

test("loadRepo skips a broken notebook instead of failing the whole repo", async (t) => {
  mockGitHub(t, [blob("README.md"), blob("a.ipynb")], { "a.ipynb": "version https://git-lfs.github.com/spec/v1" });
  const repo = await loadRepo({ owner: "a", name: "b" }, () => {});
  assert.deepEqual(repo.files.map((f) => f.path), ["README.md"]);
});

test("loadRepo stops downloading once the size budget is full", async (t) => {
  const downloads = mockGitHub(t, Array.from({ length: 3000 }, (_, i) => blob(`src/f${i}.py`)));
  await loadRepo({ owner: "a", name: "b" }, () => {});
  assert.ok(downloads.length <= 200, `${downloads.length} downloads`);
});
