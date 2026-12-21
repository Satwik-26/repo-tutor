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
