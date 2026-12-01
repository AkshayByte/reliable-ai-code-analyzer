import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Inngest, NonRetriableError } from "inngest";
import { createApp } from "../src/app.js";
import { inngest } from "../src/inngest/client.js";
import {
  ANALYZE_EVENT_NAME,
  analyzeCodeFunction,
  createAnalyzeHandler,
  createFailureHandler,
} from "../src/inngest/functions/analyzeCode.js";
import {
  analyzeCodeSnippet,
  ConfigurationError,
  StructuredOutputError,
} from "../src/services/analyzerService.js";
import { JobStore } from "../src/store/jobStore.js";

/**
 * Helper to start an ephemeral Express HTTP server on port 0 for integration tests.
 */
async function withTestServer(app, fn) {
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("analyzerService", () => {
  it("parses and validates structured JSON returned by Gemini", async () => {
    const fakeReport = {
      riskLevel: "HIGH",
      summary: "Detected SQL injection vulnerability in query builder.",
      findings: [
        {
          title: "SQL Injection via String Concatenation",
          severity: "HIGH",
          category: "CWE-89: SQL Injection",
          lineHint: "Line 2: const query = ...",
          description: "User input is concatenated directly into SQL.",
          remediation: "Use parameterized queries instead of string concatenation.",
        },
      ],
    };

    const mockAiClient = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify(fakeReport),
        }),
      },
    };

    const result = await analyzeCodeSnippet(
      { code: "const q = 'SELECT * FROM users WHERE id=' + id;" },
      { aiClient: mockAiClient, model: "gemini-3.5-flash-lite" }
    );

    assert.equal(result.riskLevel, "HIGH");
    assert.equal(result.findings.length, 1);
    assert.equal(result.findings[0].category, "CWE-89: SQL Injection");
  });

  it("throws ConfigurationError when API key is missing", async () => {
    await assert.rejects(
      () => analyzeCodeSnippet({ code: "console.log(1);" }, { apiKey: "" }),
      ConfigurationError
    );
  });

  it("throws StructuredOutputError when Gemini returns non-JSON", async () => {
    const mockAiClient = {
      models: {
        generateContent: async () => ({ text: "Not valid JSON at all" }),
      },
    };

    await assert.rejects(
      () =>
        analyzeCodeSnippet(
          { code: "console.log(1);" },
          { aiClient: mockAiClient }
        ),
      StructuredOutputError
    );
  });

  it("throws StructuredOutputError when JSON violates Zod schema", async () => {
    const mockAiClient = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({ riskLevel: "EXTREME", summary: "Bad enum" }),
        }),
      },
    };

    await assert.rejects(
      () =>
        analyzeCodeSnippet(
          { code: "console.log(1);" },
          { aiClient: mockAiClient }
        ),
      StructuredOutputError
    );
  });
});

describe("analyzeCode Inngest workflow", () => {
  const silentLogger = {
    info: () => {},
    warn: () => {},
    error: () => {},
  };

  it("runs all 3 steps and transitions job from QUEUED to COMPLETED", async () => {
    const store = new JobStore();
    store.create({ jobId: "job-1", filename: "auth.js", language: "javascript" });

    const executedSteps = [];
    const mockStep = {
      run: async (stepId, fn) => {
        executedSteps.push(stepId);
        return fn();
      },
    };

    const expectedReport = {
      riskLevel: "CRITICAL",
      summary: "Hardcoded secret and eval() execution detected.",
      findings: [
        {
          title: "Arbitrary Code Execution via eval()",
          severity: "CRITICAL",
          category: "CWE-95: Eval Injection",
          lineHint: "Line 1: eval(input)",
          description: "Executing untrusted strings allows remote code execution.",
          remediation: "Remove eval() and parse structured data with JSON.parse().",
        },
      ],
    };

    const handler = createAnalyzeHandler({
      store,
      analyzeFn: async () => expectedReport,
    });

    const output = await handler({
      event: {
        data: {
          jobId: "job-1",
          code: "eval(userInput);",
          language: "javascript",
          filename: "auth.js",
        },
      },
      step: mockStep,
      logger: silentLogger,
    });

    assert.deepEqual(executedSteps, [
      "mark-job-processing",
      "run-ai-security-scan",
      "save-analysis-result",
    ]);
    assert.equal(output.riskLevel, "CRITICAL");
    assert.equal(output.findingsCount, 1);

    const saved = store.get("job-1");
    assert.equal(saved.status, "COMPLETED");
    assert.deepEqual(saved.result, expectedReport);
  });

  it("wraps ConfigurationError in NonRetriableError", async () => {
    const store = new JobStore();
    store.create({ jobId: "job-2", filename: "app.js", language: "javascript" });

    const mockStep = {
      run: async (_id, fn) => fn(),
    };

    const handler = createAnalyzeHandler({
      store,
      analyzeFn: async () => {
        throw new ConfigurationError("Missing GEMINI_API_KEY");
      },
    });

    await assert.rejects(
      () =>
        handler({
          event: {
            data: { jobId: "job-2", code: "x = 1", language: "javascript", filename: "app.js" },
          },
          step: mockStep,
          logger: silentLogger,
        }),
      NonRetriableError
    );
  });

  it("marks job as FAILED when onFailure handler executes", async () => {
    const store = new JobStore();
    store.create({ jobId: "job-3", filename: "app.js", language: "javascript" });

    const onFailure = createFailureHandler({ store });
    await onFailure({
      event: { data: { event: { data: { jobId: "job-3" } } } },
      error: new Error("API quota exceeded after retries"),
      logger: silentLogger,
    });

    const failedJob = store.get("job-3");
    assert.equal(failedJob.status, "FAILED");
    assert.equal(failedJob.error, "API quota exceeded after retries");
  });
});

describe("Express HTTP API", () => {
  it("supports healthcheck, 202 async queueing, validation, and job lookup", async () => {
    const store = new JobStore();
    const sentEvents = [];
    const testInngest = new Inngest({ id: "test-code-analyzer", isDev: true });
    testInngest.send = async (payload) => {
      sentEvents.push(payload);
      return { ids: ["evt-mock-1"] };
    };

    const app = createApp({
      inngestClient: testInngest,
      functions: [analyzeCodeFunction],
      store,
    });

    await withTestServer(app, async (baseUrl) => {
      // 1. Health check
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      const healthBody = await healthRes.json();
      assert.equal(healthBody.status, "ok");

      // 2. Reject empty code with 400
      const badRes = await fetch(`${baseUrl}/api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "   " }),
      });
      assert.equal(badRes.status, 400);

      // 3. Accept valid snippet with 202 Accepted
      const postRes = await fetch(`${baseUrl}/api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "eval(req.query.cmd);",
          language: "javascript",
          filename: "danger.js",
        }),
      });
      assert.equal(postRes.status, 202);
      const postBody = await postRes.json();
      assert.equal(postBody.status, "QUEUED");
      assert.ok(postBody.jobId);
      assert.equal(sentEvents.length, 1);
      assert.equal(sentEvents[0].name, ANALYZE_EVENT_NAME);
      assert.equal(sentEvents[0].data.jobId, postBody.jobId);

      // 4. Poll job status
      const getRes = await fetch(`${baseUrl}/api/analyze/${postBody.jobId}`);
      assert.equal(getRes.status, 200);
      const getBody = await getRes.json();
      assert.equal(getBody.jobId, postBody.jobId);
      assert.equal(getBody.status, "QUEUED");

      // 5. Unknown job returns 404
      const notFoundRes = await fetch(`${baseUrl}/api/analyze/does-not-exist`);
      assert.equal(notFoundRes.status, 404);
    });
  });

  it("mounts the Inngest /api/inngest handler cleanly", async () => {
    const app = createApp({
      inngestClient: inngest,
      functions: [analyzeCodeFunction],
      store: new JobStore(),
    });

    await withTestServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/inngest`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.mode, "dev");
      // Inngest registers the main function plus its paired onFailure handler (2 total).
      assert.equal(body.function_count, 2);
    });
  });
});
