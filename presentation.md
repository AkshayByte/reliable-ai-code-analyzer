# Technical Presentation: Building Reliable AI Workflows with Node.js

**Module:** DataCouch Junior Developer Training — Hands-On Lab Introduction  
**Project:** AI-Powered Code Security Analyzer  
**Stack:** Node.js (v22+), Express 5, Inngest v4, Google Gemini (`@google/genai`), Zod v4  
**Format:** 9-Slide Instructor Deck (Estimated Lecture Time: 15–20 Minutes)

---

## Slide 1: Building Reliable AI Workflows with Node.js

### High-Density Technical Takeaways
- **The Core Engineering Shift:** Transitioning from fragile, blocking `request -> LLM -> response` endpoints to resilient, event-driven background workflows.
- **Today's Build:** An **AI-Powered Code Analyzer** that accepts source code snippets via REST, runs security vulnerability analysis with Google Gemini, and emits a validated JSON risk report.
- **Production Stack:** **Node.js + Express 5** for HTTP ingestion, **Inngest** for durable background orchestration, and **Google Gemini (`@google/genai`)** + **Zod** for schema-enforced AI output.
- **Learning Outcome:** Students will implement `202 Accepted` asynchronous patterns, durable step memoization, structured LLM outputs, and transient-vs-permanent error handling.

### Visual / Diagram Description
- **Split-panel hero diagram:** On the left, a red, overloaded hourglass icon connecting a browser to an LLM API with a `504 Gateway Timeout` stamp. On the right, a green pipeline showing `POST /api/analyze` returning `202 Accepted` in 15ms while an Inngest conveyor belt processes the Gemini security scan asynchronously.
- **Footer badge bar:** Logos for Node.js, Express, Inngest, and Google Gemini.

> **Instructor Note:** Frame this upfront: calling an LLM is easy; making it survive real-world latency, rate limits, and serverless timeouts is where backend engineering begins.

---

## Slide 2: The Synchronous Trap — Why Standard APIs Break with LLMs

### High-Density Technical Takeaways
- **Latency Mismatch:** Traditional CRUD endpoints complete in 10–100ms, whereas LLM inference on large prompts routinely takes **5 to 45+ seconds**—exceeding hard serverless/proxy limits (Vercel 10–60s, AWS API Gateway 29s, Nginx 60s).
- **Resource & Socket Starvation:** Holding HTTP connections open while awaiting LLM tokens ties up client sockets, load balancer worker pools, and reverse-proxy file descriptors under concurrent load.
- **Brittle Failure Modes:** LLMs frequently emit transient `429 Too Many Requests` or `503 Service Unavailable` errors; in a synchronous call, a single blip fails the entire user request with no recovery path.
- **Lost Work on Disconnect:** If the user closes their browser tab or a mobile network switches cells mid-generation, the backend may finish paying for LLM tokens whose output can never be delivered.

### Visual / Diagram Description
- **Horizontal timeline comparison chart (Synchronous Failure):**
  - Top track (`Standard DB API`): `0ms Request -> 18ms DB Query -> 25ms HTTP 200 OK` (green bar).
  - Bottom track (`Naive Sync LLM API`): `0ms Request -> 10s... 25s... 29s API Gateway Hard Cutoff -> HTTP 504 Timeout` (red bar colliding with a brick wall at 29s, while the LLM finishes too late at 34s).

```
Client ──POST /analyze──▶ API Gateway (29s limit) ──▶ Node.js ──▶ Gemini (34s)
  ▲                              │
  └──── 504 Gateway Timeout ─────┘  (at 29s: client fails, LLM cost still incurred!)
```

> **Instructor Note:** Emphasize that even if your local `localhost` Express server doesn't time out after 30 seconds, production infrastructure (CDNs, load balancers, serverless runtimes) *will* kill the connection.

---

## Slide 3: The Event-Driven Solution — Decoupling Ingestion from Execution

### High-Density Technical Takeaways
- **Fast Acknowledgment (`202 Accepted`):** The HTTP handler validates the payload, creates a tracking record (`QUEUED`), publishes an event, and returns `202 Accepted` with a `jobId` in **< 20ms**—eliminating HTTP timeouts completely.
- **Queue & Event Bus Buffering:** Events persist safely in an intermediate buffer; traffic spikes are absorbed smoothly instead of overwhelming downstream LLM rate limits.
- **Independent Scaling & Concurrency Control:** Producers (HTTP API) and consumers (AI workers) scale independently, allowing concurrency caps so you never exceed Gemini tokens-per-minute (TPM) quotas.
- **Client Retrieval Patterns:** Clients retrieve completed results via lightweight polling (`GET /api/analyze/:jobId`), Server-Sent Events (SSE), or webhooks.

### Visual / Diagram Description
- **Two-phase sequence diagram contrasting "Fast Path" vs. "Background Path":**
  - **Phase 1 (Fast HTTP Path, < 20ms):** `Client -> Express -> JobStore (QUEUED) -> Inngest Event Bus -> 202 Accepted { jobId }`
  - **Phase 2 (Async Worker Path, 3–15s):** `Inngest -> Worker (/api/inngest) -> Gemini AI -> JobStore (COMPLETED)`
  - **Phase 3 (Retrieval):** `Client -> GET /api/analyze/:jobId -> 200 OK { status: "COMPLETED", result }`

> **Instructor Note:** Point out the HTTP status code specifically: `200 OK` means "here is your finished data"; `202 Accepted` means "I received your request and queued it for processing."

---

## Slide 4: Why Inngest? Durable Execution Without Queue Boilerplate

### High-Density Technical Takeaways
- **Zero-Infra Local & Serverless Architecture:** Unlike Redis + BullMQ (which requires managing Redis instances and long-lived worker processes), Inngest communicates with your existing `/api/inngest` HTTP endpoint.
- **Step Memoization (`step.run`):** Each step's return value is checkpointed; if a downstream step fails and retries, previously completed steps (such as an expensive Gemini API call) **replay from cache** rather than re-executing.
- **Built-In Exponential Backoff:** Transient failures automatically trigger configurable retries (`retries: 3`) with backoff, without writing `setTimeout` loops or dead-letter queue plumbing.
- **Full Execution Observability:** The Inngest Dev Server (`http://localhost:8288`) provides a live timeline of every event payload, step duration, retry attempt, and error stack trace.

### Visual / Diagram Description
- **Comparison table + Step Checkpoint graphic:**
  - Left side: Checklist comparing **DIY Queue (Redis + BullMQ)** (manage Redis, manage worker pods, manual retry state, no built-in step cache) vs. **Inngest Durable Workflow** (single Express endpoint, `step.run` memoization, built-in Dev UI).
  - Right side: 3 linked boxes (`Step 1: Mark Processing [✓ Cached]` -> `Step 2: Call Gemini [✓ Cached]` -> `Step 3: Save Result [✗ Failed -> Retry resumes here!]`).

> **Instructor Note:** Make sure students grasp **step memoization**—it is the #1 reason durable workflow engines save both money and debugging time in AI pipelines.

---

## Slide 5: Lab System Architecture — AI-Powered Code Analyzer

### High-Density Technical Takeaways
- **Modular 4-Layer Design:** Clean separation between HTTP routing (`src/app.js`), durable orchestration (`src/inngest/functions/analyzeCode.js`), LLM integration (`src/services/analyzerService.js`), and state persistence (`src/store/jobStore.js`).
- **Event Contract:** `POST /api/analyze` validates `{ code, language, filename }` with Zod and emits `"app/code.analyze.requested"` carrying a generated UUID `jobId`.
- **Execution Handshake:** The Inngest Dev Server discovers registered functions at `GET /api/inngest` and invokes individual steps via signed/dev-mode `POST /api/inngest` requests.
- **State Lifecycle:** Every `jobId` transitions deterministically through `QUEUED -> PROCESSING -> COMPLETED` (or `FAILED` via `onFailure` after retries exhaust).

### Visual / Diagram Description
- **Full architecture flowchart with labeled arrows and port numbers (`:3000` and `:8288`):**

```mermaid
flowchart LR
    Client["Client (curl / App)"] -->|"1. POST /api/analyze"| API["Express API (:3000)"]
    API -->|"2. Create QUEUED job"| Store[("JobStore (Map)")]
    API -->|"3. inngest.send()"| Bus["Inngest Dev Server (:8288)"]
    API -->|"4. 202 Accepted { jobId }"| Client
    Bus -->|"5. Invoke /api/inngest"| Worker["Inngest Function (analyze-code-snippet)"]
    Worker -->|"6. step.run -> Gemini SDK"| Gemini["Google Gemini API"]
    Gemini -->|"7. Structured JSON"| Worker
    Worker -->|"8. Save COMPLETED"| Store
    Client -->|"9. GET /api/analyze/:jobId"| API
```

> **Instructor Note:** Walk through arrows 1 through 9 slowly. Highlight that Express serves *two* roles locally: our public REST API (`/api/analyze`) and the Inngest worker callback endpoint (`/api/inngest`).

---

## Slide 6: Inside the Durable Workflow — Steps & Error Taxonomy

### High-Density Technical Takeaways
- **Three Atomic Checkpoints:**
  1. `mark-job-processing`: Updates `JobStore` status to `PROCESSING` and logs job metadata.
  2. `run-ai-security-scan`: Invokes Gemini via `analyzerService.js` and validates the returned JSON.
  3. `save-analysis-result`: Stores the final report and flips status to `COMPLETED`.
- **Transient vs. Permanent Errors:** Network timeouts or `429` rate limits bubble up so Inngest retries automatically (`retries: 3`).
- **Fail-Fast with `NonRetriableError`:** Missing `GEMINI_API_KEY` throws a `ConfigurationError`, which the workflow wraps in `NonRetriableError` so Inngest stops immediately instead of wasting 3 doomed retries.
- **Terminal `onFailure` Hook:** If all retries fail (or a `NonRetriableError` fires), `onFailure` guarantees the job is marked `FAILED` with an actionable error message rather than staying stuck in `PROCESSING` forever.

### Visual / Diagram Description
- **Decision tree diagram for error handling inside `step.run("run-ai-security-scan")`:**
  - Diamond node: `Error Thrown?`
  - Branch A (`ConfigurationError` / Bad Key) -> `Wrap in NonRetriableError` -> `Immediate onFailure()` -> `JobStore = FAILED`.
  - Branch B (`429 / 503 / Network Timeout`) -> `Rethrow Error` -> `Inngest Retry Backoff (up to 3x)` -> `If exhausted -> onFailure()`.

> **Instructor Note:** Ask students: "If your `.env` file is missing an API key, will retrying 3 times 10 seconds later magically fix it?" This makes `NonRetriableError` intuitive.

---

## Slide 7: Reliable Structured Output — Prompting & Schema Defense

### High-Density Technical Takeaways
- **The LLM Formatting Problem:** Unconstrained prompts often return conversational prose or markdown fences (` ```json ... ``` `) that crash `JSON.parse()` in automated pipelines.
- **Schema-Constrained Generation:** We pass `responseMimeType: "application/json"` and an explicit `responseSchema` (using `@google/genai`'s `Type` enum) so Gemini emits valid JSON matching `{ riskLevel, summary, findings[] }`.
- **Defense-in-Depth Validation:** After `JSON.parse()`, `analyzerService.js` validates the object against a **Zod** schema (`analysisResultSchema`), guaranteeing strict enum values (`NONE`..`CRITICAL`) and required finding fields (`title`, `severity`, `category`, `lineHint`, `description`, `remediation`).
- **Prompt-Injection Awareness:** The `systemInstruction` and explicit boundary markers (`--- BEGIN UNTRUSTED CODE SNIPPET ---`) provide basic prompt hygiene to separate untrusted code from instructions, though delimiters alone are not a complete security defense against adversarial prompt injection.

### Visual / Diagram Description
- **Three-layer funnel diagram ("Structured Output Pipeline"):**
  - **Layer 1 (Prompt + System Instruction):** AppSec persona + untrusted-data delimiters (best-effort separation).
  - **Layer 2 (Model Decoding Constraint):** `responseMimeType: "application/json"` + `geminiResponseSchema`.
  - **Layer 3 (Runtime Type Guard):** `JSON.parse()` -> `analysisResultSchema.safeParse()` -> Typed JSON output or `StructuredOutputError`.

> **Instructor Note:** Show why Layer 2 + Layer 3 together are best practice: schema constraints prevent syntax errors 99% of the time, and Zod guarantees type safety for the remaining 1% edge cases.

---

## Slide 8: Local Developer Workflow — Two Terminals, One Trace

### High-Density Technical Takeaways
- **Terminal 1 (Your Node.js App):** Runs `npm run dev` (`node --watch src/server.js`) on `http://localhost:3000`, serving both `/api/analyze` and `/api/inngest`.
- **Terminal 2 (Inngest Dev Server):** Runs `npm run inngest` (`npx --yes inngest-cli@1.53.0 dev -u http://localhost:3000/api/inngest`), launching the local event bus & web UI on `http://localhost:8288`.
- **Dev Mode Handshake (`INNGEST_DEV=1`):** Inngest v4 defaults to cloud signing-key verification unless `INNGEST_DEV=1` (or `isDev: true`) is active for local testing.
- **Live Debugging Advantage:** Students can inspect event payloads, step timings, and even click **Replay** in the Inngest UI without re-sending `curl` commands.

### Visual / Diagram Description
- **Annotated 3-window layout mockup:**
  - Window 1 (Top-Left Terminal): Express startup banner showing `:3000` routes.
  - Window 2 (Bottom-Left Terminal): Inngest Dev Server CLI showing `Synced app datacouch-code-analyzer (2 functions)` and `:8288` dashboard URL.
  - Window 3 (Right Browser): Inngest Dev UI timeline displaying `app/code.analyze.requested` with green checkmarks on all 3 `step.run` blocks and the JSON output drawer open.

> **Instructor Note:** Warn students ahead of time about needing **two terminals open simultaneously**—forgetting to start the Inngest Dev Server is the #1 beginner mistake in this lab.

---

## Slide 9: Lab Roadmap & Production Takeaways

### High-Density Technical Takeaways
- **What You Will Build Today (5 Guided Steps):**
  1. Project setup, dependencies, and environment configuration (`.env`).
  2. Input/output Zod & Gemini schemas (`analysisSchema.js`) + `JobStore`.
  3. Gemini security analyzer service (`analyzerService.js`).
  4. Durable 3-step Inngest workflow (`analyzeCode.js`).
  5. Express API + Inngest serve endpoint (`app.js` & `server.js`) + end-to-end verification.
- **Verification Target:** Submit `samples/vulnerable-snippet.js` (SQL injection, hardcoded secret, `eval()`), observe `202 Accepted`, watch the 3 steps execute in `:8288`, and retrieve a `CRITICAL` JSON report from `GET /api/analyze/:jobId`.
- **From Lab to Production:** Swap the in-memory `JobStore` `Map` for PostgreSQL/Redis, add API authentication/rate-limiting, and replace `INNGEST_DEV=1` with `INNGEST_EVENT_KEY` + `INNGEST_SIGNING_KEY`.

### Visual / Diagram Description
- **5-step horizontal progress stepper** leading from `Step 1: Env & Schemas` -> `Step 5: Live Security Scan`, paired with a sample JSON output card on the right highlighting `"riskLevel": "CRITICAL"` and 3 detected findings.

> **Instructor Note:** Transition directly into `lab_doc.md`: "Open two terminal windows, grab your Google AI Studio API key, and let's start Step 1."
