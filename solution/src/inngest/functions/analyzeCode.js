/**
 * Durable Background Workflow: Analyze Code Snippet
 * -------------------------------------------------
 * Runs asynchronously whenever an `"app/code.analyze.requested"` event arrives.
 *
 * Why use `step.run(...)`?
 * Each `step.run` block is checkpointed (memoized) by Inngest. If Step 3 fails
 * due to a transient error and Inngest retries the function, Step 2 (the slow,
 * paid LLM call) is NOT executed again — Inngest replays its cached output!
 */
import { NonRetriableError } from "inngest";
import { inngest } from "../client.js";
import {
  analyzeCodeSnippet,
  ConfigurationError,
} from "../../services/analyzerService.js";
import { jobStore } from "../../store/jobStore.js";

export const ANALYZE_EVENT_NAME = "app/code.analyze.requested";

/**
 * Pure workflow handler factory so unit tests can invoke the step logic directly
 * with mocked `analyzeFn` and `store` instances.
 */
export function createAnalyzeHandler({
  analyzeFn = analyzeCodeSnippet,
  store = jobStore,
} = {}) {
  return async ({ event, step, logger }) => {
    const { jobId, code, language, filename } = event.data;

    // Step 1: Record that a background worker has started processing this job.
    await step.run("mark-job-processing", async () => {
      logger.info(`Starting security analysis for job ${jobId} (${filename})`);
      store.markProcessing(jobId);
      return { jobId, status: "PROCESSING" };
    });

    // Step 2: Execute the slow LLM call inside a durable, retriable step.
    const report = await step.run("run-ai-security-scan", async () => {
      try {
        return await analyzeFn({ code, language, filename });
      } catch (error) {
        // Configuration errors (like a missing API key) cannot fix themselves
        // via retries, so we wrap them in NonRetriableError to fail immediately.
        if (error instanceof ConfigurationError) {
          throw new NonRetriableError(error.message);
        }
        // Any other error (e.g., 429 rate limit or temporary network drop)
        // is re-thrown as a normal error so Inngest retries with backoff.
        throw error;
      }
    });

    // Step 3: Persist the structured JSON report so GET /api/analyze/:jobId can serve it.
    const completedRecord = await step.run("save-analysis-result", async () => {
      const updated = store.markCompleted(jobId, report);
      logger.info(
        `Completed job ${jobId}: riskLevel=${report.riskLevel}, findings=${report.findings.length}`
      );
      return updated ?? { jobId, status: "COMPLETED", result: report };
    });

    return {
      jobId,
      riskLevel: report.riskLevel,
      findingsCount: report.findings.length,
      completedAt: completedRecord.updatedAt ?? new Date().toISOString(),
    };
  };
}

/**
 * Failure handler factory called ONLY after all automatic retries are exhausted
 * (or immediately when a NonRetriableError is thrown).
 */
export function createFailureHandler({ store = jobStore } = {}) {
  return async ({ event, error, logger }) => {
    // In Inngest's `onFailure`, the original triggering event lives at `event.data.event`.
    const originalJobId = event?.data?.event?.data?.jobId;
    const message = error?.message || "Background analysis failed.";

    logger.error(`Job ${originalJobId ?? "unknown"} failed permanently: ${message}`);

    if (originalJobId) {
      store.markFailed(originalJobId, message);
    }
  };
}

/**
 * Registered Inngest v4 durable function.
 * Note: Inngest v4 uses `triggers: [{ event: ... }]` inside the options object.
 */
export function createAnalyzeCodeFunction(deps = {}) {
  const client = deps.client ?? inngest;
  return client.createFunction(
    {
      id: "analyze-code-snippet",
      name: "AI Code Security Analyzer",
      retries: 3,
      triggers: [{ event: ANALYZE_EVENT_NAME }],
      onFailure: createFailureHandler(deps),
    },
    createAnalyzeHandler(deps)
  );
}

export const analyzeCodeFunction = createAnalyzeCodeFunction();
