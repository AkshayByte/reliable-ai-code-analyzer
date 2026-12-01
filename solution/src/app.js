/**
 * Express Application Setup
 * -------------------------
 * Wires together:
 * 1. JSON body parsing middleware
 * 2. Producer API routes (`POST /api/analyze`, `GET /api/analyze/:jobId`)
 * 3. Inngest webhook/execution handler (`ALL /api/inngest`)
 * 4. Centralized error handling middleware
 */
import crypto from "node:crypto";
import express from "express";
import { serve } from "inngest/express";
import { analyzeRequestSchema } from "./schemas/analysisSchema.js";
import { inngest } from "./inngest/client.js";
import {
  ANALYZE_EVENT_NAME,
  analyzeCodeFunction,
} from "./inngest/functions/analyzeCode.js";
import { jobStore } from "./store/jobStore.js";

/**
 * Factory function to create the Express app with optional dependency injection.
 * This allows our automated tests to swap in mock Inngest clients cleanly.
 */
export function createApp({
  inngestClient = inngest,
  functions = [analyzeCodeFunction],
  store = jobStore,
} = {}) {
  const app = express();

  // Parse incoming JSON payloads; reject payloads larger than 100 KB.
  app.use(express.json({ limit: "100kb" }));

  /**
   * Health Check Endpoint
   * Used by developers, Docker, or load balancers to confirm the API is alive.
   */
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "datacouch-code-analyzer" });
  });

  /**
   * Producer Endpoint: Submit a code snippet for asynchronous AI analysis.
   * Notice we do NOT await the LLM here! Instead, we validate the input,
   * enqueue an event with Inngest, and immediately return `202 Accepted`.
   */
  app.post("/api/analyze", async (req, res, next) => {
    try {
      const parsed = analyzeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: "Invalid request payload",
          details: parsed.error.issues.map((issue) => ({
            field: issue.path.join(".") || "body",
            message: issue.message,
          })),
        });
      }

      const { code, language, filename } = parsed.data;
      const jobId = crypto.randomUUID();

      // Step A: Save initial QUEUED status so polling works immediately.
      store.create({ jobId, filename, language });

      // Step B: Emit event to Inngest so the background worker runs asynchronously.
      try {
        await inngestClient.send({
          name: ANALYZE_EVENT_NAME,
          data: { jobId, code, language, filename },
        });
      } catch (dispatchError) {
        // Roll back job state to FAILED if the event bus itself is unreachable.
        store.markFailed(
          jobId,
          `Failed to dispatch background job: ${dispatchError.message}`
        );
        return res.status(503).json({
          error: "Background workflow dispatcher unavailable",
          hint: "Ensure the Inngest Dev Server is running (npm run inngest).",
          details: dispatchError.message,
        });
      }

      // Step C: Return HTTP 202 Accepted right away (typically < 20ms).
      return res.status(202).json({
        jobId,
        status: "QUEUED",
        message: "Code snippet queued for AI security analysis.",
        statusUrl: `/api/analyze/${jobId}`,
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * Status & Result Endpoint: Poll for the completed AI security JSON report.
   */
  app.get("/api/analyze/:jobId", (req, res) => {
    const job = store.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({
        error: "Analysis job not found",
        jobId: req.params.jobId,
      });
    }
    return res.json(job);
  });

  /**
   * List recent analysis jobs (useful during lab verification).
   */
  app.get("/api/analyze", (_req, res) => {
    res.json({ jobs: store.list() });
  });

  /**
   * Inngest Serve Endpoint
   * Exposes our registered background functions so the Inngest Dev Server (or
   * Inngest Cloud) can discover and invoke steps over HTTP.
   */
  app.use(
    "/api/inngest",
    serve({
      client: inngestClient,
      functions,
    })
  );

  /**
   * Global Error Middleware (handles malformed JSON bodies and unexpected errors).
   */
  app.use((err, _req, res, _next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({
        error: "Malformed JSON in request body",
        details: err.message,
      });
    }
    console.error("[Express Error]", err);
    return res.status(500).json({
      error: "Internal Server Error",
      details: err.message,
    });
  });

  return app;
}
