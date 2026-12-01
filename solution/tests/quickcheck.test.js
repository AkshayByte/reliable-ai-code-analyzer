/**
 * Quick-Check Tests (the short version used in the lab's optional Bonus step)
 * ---------------------------------------------------------------------------
 * Three small tests that prove the three most important behaviours of the app
 * WITHOUT calling the real Gemini API (so they are free, fast, and offline):
 *
 *   1. A well-formed AI answer is parsed and returned.
 *   2. A badly-formed AI answer is rejected with a StructuredOutputError.
 *   3. The Inngest workflow runs its three steps in the right order.
 *
 * The trick that makes this possible is "dependency injection": our functions
 * accept an optional `deps` object, so tests can hand in a fake AI client.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeCodeSnippet, StructuredOutputError } from "../src/services/analyzerService.js";
import { createAnalyzeHandler } from "../src/inngest/functions/analyzeCode.js";
import { JobStore } from "../src/store/jobStore.js";

// A fake report shaped exactly like the JSON we ask Gemini to return.
const fakeReport = {
  riskLevel: "CRITICAL",
  summary: "eval() on user input allows remote code execution.",
  findings: [
    {
      title: "Eval Injection",
      severity: "CRITICAL",
      category: "CWE-95: Eval Injection",
      lineHint: "eval(userInput)",
      description: "Untrusted input is executed as code.",
      remediation: "Remove eval() and parse data with JSON.parse().",
    },
  ],
};

// Builds a fake Gemini client whose generateContent() returns `text`.
const fakeClient = (text) => ({ models: { generateContent: async () => ({ text }) } });

describe("quick checks", () => {
  it("returns a validated report when the AI answers with good JSON", async () => {
    const result = await analyzeCodeSnippet(
      { code: "eval(userInput);" },
      { aiClient: fakeClient(JSON.stringify(fakeReport)) }
    );
    assert.equal(result.riskLevel, "CRITICAL");
    assert.equal(result.findings.length, 1);
  });

  it("throws StructuredOutputError when the AI answers with something that is not JSON", async () => {
    await assert.rejects(
      () => analyzeCodeSnippet({ code: "x = 1" }, { aiClient: fakeClient("Sure! Here is my analysis...") }),
      StructuredOutputError
    );
  });

  it("runs the three workflow steps in order and ends COMPLETED", async () => {
    const store = new JobStore();
    store.create({ jobId: "job-1", filename: "a.js", language: "javascript" });

    // A fake `step` object: it just records each step name, then runs the callback.
    const stepsSeen = [];
    const step = { run: async (name, fn) => (stepsSeen.push(name), fn()) };
    const logger = { info() {}, warn() {}, error() {} };

    const handler = createAnalyzeHandler({ store, analyzeFn: async () => fakeReport });
    await handler({
      event: { data: { jobId: "job-1", code: "eval(x)", language: "javascript", filename: "a.js" } },
      step,
      logger,
    });

    assert.deepEqual(stepsSeen, ["mark-job-processing", "run-ai-security-scan", "save-analysis-result"]);
    assert.equal(store.get("job-1").status, "COMPLETED");
  });
});
