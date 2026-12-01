/**
 * In-Memory Job Store
 * -------------------
 * Tracks the lifecycle of each asynchronous code analysis request so clients
 * can poll `GET /api/analyze/:jobId` after receiving `202 Accepted`.
 *
 * NOTE FOR PRODUCTION:
 * An in-memory Map resets when the Node.js process restarts and does not
 * share state across multiple server instances. In production, swap this
 * module for PostgreSQL, Redis, or DynamoDB without changing the rest of the app.
 */

export class JobStore {
  constructor() {
    this.jobs = new Map();
  }

  /**
   * Creates a new job record in the QUEUED state right before an event is emitted.
   */
  create({ jobId, filename, language }) {
    const now = new Date().toISOString();
    const record = {
      jobId,
      status: "QUEUED",
      filename,
      language,
      createdAt: now,
      updatedAt: now,
      result: null,
      error: null,
    };
    this.jobs.set(jobId, record);
    return record;
  }

  /**
   * Marks a job as PROCESSING when the background worker picks it up.
   */
  markProcessing(jobId) {
    return this.#update(jobId, { status: "PROCESSING", error: null });
  }

  /**
   * Saves the validated AI security report and marks the job COMPLETED.
   */
  markCompleted(jobId, result) {
    return this.#update(jobId, { status: "COMPLETED", result, error: null });
  }

  /**
   * Records a permanent failure message if the workflow exhausts all retries
   * or encounters a non-retriable configuration/validation error.
   */
  markFailed(jobId, errorMessage) {
    return this.#update(jobId, { status: "FAILED", error: errorMessage });
  }

  /**
   * Retrieves a single job by ID, or `null` if it does not exist.
   */
  get(jobId) {
    return this.jobs.get(jobId) ?? null;
  }

  /**
   * Returns all jobs ordered from newest to oldest.
   */
  list() {
    return Array.from(this.jobs.values()).reverse();
  }

  #update(jobId, patch) {
    const existing = this.jobs.get(jobId);
    if (!existing) {
      return null;
    }
    const updated = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(jobId, updated);
    return updated;
  }
}

export const jobStore = new JobStore();
