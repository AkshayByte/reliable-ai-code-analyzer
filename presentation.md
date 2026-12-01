# Technical Presentation: Building Reliable AI Workflows with Node.js

**Module:** DataCouch Junior Developer Training, Hands-On Lab Introduction
**Project:** AI-Powered Code Security Analyzer
**Stack:** Node.js 22+, Express 5, Inngest v4, Google Gemini (`@google/genai`), Zod v4
**Format:** 10-slide instructor deck (about 20 minutes), followed directly by [lab_doc.md](lab_doc.md)
**Also provided as:** [presentation.pptx](presentation.pptx) (same content, with speaker notes)

| Slides | Topic | Time |
| :--- | :--- | :--- |
| 1 | Hook and what we build | 1 min |
| 2 | The limits of synchronous LLM calls | 3 min |
| 3 | Event-driven processing and `202 Accepted` | 3 min |
| 4 | How background steps get around serverless timeouts | 3 min |
| 5 | Durable execution with Inngest | 3 min |
| 6 | Lab architecture | 2 min |
| 7 | Inside the workflow: errors and retries | 2 min |
| 8 | Reliable structured output from an LLM | 2 min |
| 9 | Local workflow and lab roadmap | 1 min |
| 10 | From lab to production | 1 min |

---

## Slide 1: Building Reliable AI Workflows with Node.js

### Key Points
- **The shift:** from a fragile `request -> wait for LLM -> response` endpoint to an event-driven background workflow that survives slow models, rate limits, and platform timeouts.
- **What you build today:** an **AI-Powered Code Security Analyzer**. A client submits a code snippet, Gemini reviews it, and the service returns a **validated JSON risk report**.
- **Stack:** **Express 5** accepts requests, **Inngest** runs durable background steps, **Gemini** does the analysis, **Zod** validates every boundary.
- **You will leave able to:** return `202 Accepted`, build a retry-safe 3-step workflow, prompt an LLM for reliable JSON, and tell retriable errors from permanent ones.

### Visual / Diagram
- **Split hero graphic.** Left half in red: a browser waiting on an hourglass, then a `504 Gateway Timeout` stamp. Right half in green: `POST /api/analyze` returns `202 Accepted` almost instantly while a background pipeline processes the scan. Footer strip with the Node.js, Express, Inngest, Gemini, and Zod logos.

> **Instructor note:** Open with a question: "Who has waited on a loading spinner that never finished?" Then: calling an LLM is easy; making it survive real-world latency and failure is the engineering.

---

## Slide 2: The Limits of Synchronous LLM Calls

### Key Points
- **Latency mismatch:** a typical CRUD endpoint answers in tens of milliseconds. An LLM call on a long prompt commonly takes **several seconds to 45+ seconds**. Many platforms cap a request far sooner. Limits are **plan- and platform-dependent**. For example, AWS API Gateway's default integration timeout is 29 s, and many serverless hosts default to 10 to 60 s.
- **Resources held hostage:** every waiting request keeps a socket and a worker busy. Under concurrent load, slow LLM calls starve fast endpoints.
- **One failure fails everything:** `429 Too Many Requests` and `503` are normal for LLM APIs. With a synchronous call, one blip is a failed user request with no recovery path.
- **Paid work thrown away:** if the client times out or disconnects, the server may still finish (and pay for) a response nobody receives.

### Visual / Diagram
- **Timeline comparison (numbers are illustrative):**
  - Top track, "Standard DB endpoint": `0 ms request -> 25 ms response (200 OK)` in a short green bar.
  - Bottom track, "Naive sync LLM endpoint": a long bar to a brick wall at the gateway limit, labelled `504 Gateway Timeout`. Past the wall, a faded bar shows the LLM finishing later with the label "answer ready, nobody listening".

```text
Client --POST /analyze--> Gateway (limit) --> Node.js --> Gemini (takes longer than limit)
  ^                          |
  +---- 504 Gateway Timeout -+   (client gets an error, the LLM call is still billed)
```

> **Instructor note:** Your laptop's `localhost` has no gateway, so it may never time out. Production infrastructure (CDNs, load balancers, serverless runtimes) will. A demo that works locally proves nothing about production.

---

## Slide 3: Event-Driven Processing and `202 Accepted`

### Key Points
- **Acknowledge fast, work later:** the HTTP handler validates the input, saves a `QUEUED` job record, publishes an event, and returns `202 Accepted` with a `jobId`. It does not wait for the AI.
- **Status codes carry meaning:** `200 OK` means "here is your finished result". `202 Accepted` means "I received your request and queued it".
- **A buffer between producer and worker:** events wait in a queue, so traffic spikes are absorbed instead of hitting the LLM's rate limits all at once. API and workers scale **independently**, and a concurrency cap keeps you inside provider quotas.
- **Getting the result back:** the client polls `GET /api/analyze/:jobId`. Alternatives are Server-Sent Events or a webhook callback.

### Visual / Diagram
- **Three-phase sequence diagram:**
  1. *Fast path:* `Client -> Express -> JobStore (QUEUED) -> event bus -> 202 { jobId }`
  2. *Background path:* `Event bus -> Worker -> Gemini -> JobStore (COMPLETED)`
  3. *Retrieval:* `Client -> GET /api/analyze/:jobId -> 200 { status, result }`

> **Instructor note:** Point at the status codes. Many students have only ever seen `200`. `202` is how an API honestly says "not done yet, but I have it."

---

## Slide 4: How Background Steps Get Around Serverless Timeouts

### Key Points
- **Two timeouts, two fixes.** (1) The *user-facing* request now returns in milliseconds, so it cannot time out. (2) The *work* runs in the background, where no client is waiting.
- **Steps are short invocations.** Inngest runs your function as a series of short HTTP calls to your `/api/inngest` endpoint, conceptually one per `step.run`. After each step it stores the result and calls back for the next one.
- **The limit moves from workflow to step.** Your host's time limit applies to **one step**, not the whole workflow. A workflow that takes minutes overall is fine if every step is short.
- **The honest caveat:** one step (our Gemini call) must still finish inside a single invocation's limit. Background processing removes the user-facing timeout. It does not make one slow step unlimited, so size your host's function duration for the slowest step.

### Visual / Diagram
- **Before and after comparison:**
  - *Before:* one very long bar, `[ validate ---- Gemini (slow) ---- save ]`, cut off by a gateway wall.
  - *After:* the same work as three short invocations `[ step 1 ] [ step 2: Gemini ] [ step 3 ]` with small gaps between them, each labelled "fits the limit", all behind an instant `202`.

```mermaid
flowchart LR
    R["HTTP request<br/>returns 202 in ms"] --> E["Event queued"]
    E --> S1["Invocation 1<br/>step: mark-job-processing"]
    S1 --> S2["Invocation 2<br/>step: run-ai-security-scan"]
    S2 --> S3["Invocation 3<br/>step: save-analysis-result"]
```

> **Instructor note:** This is the answer to "how does event-driven processing solve serverless timeouts". Say it in one sentence: *nobody waits on the request, and no single invocation has to run the whole workflow.* Then state the caveat out loud. It builds trust.

---

## Slide 5: Durable Execution with Inngest

### Key Points
- **No queue infrastructure to run:** with Redis plus BullMQ you operate Redis and long-lived worker processes. Inngest calls your existing HTTP endpoint (`/api/inngest`), so there is no worker fleet to manage.
- **Step memoization:** each `step.run` return value is stored. If a later step fails and the function retries, completed steps **replay from the stored result** instead of running again. The expensive Gemini call is not repeated or billed twice.
- **Retries built in:** transient failures retry with backoff (`retries: 3`). No `setTimeout` loops and no hand-built dead-letter queue.
- **Observability:** the local Dev Server (`http://localhost:8288`) shows every event, step duration, retry, and error.

### Visual / Diagram
- **Retry table (the key graphic):**

| Attempt | Step 1: mark processing | Step 2: call Gemini | Step 3: save result |
| :--- | :--- | :--- | :--- |
| 1 | ran | ran (billed) | **failed** (temporary) |
| 2 (retry) | replayed | **replayed, no new API call** | ran, succeeded |

- **Side panel:** "DIY queue" checklist (run Redis, run workers, write retry logic, build a dashboard) against "Inngest" (one endpoint, steps, retries, Dev UI).

> **Instructor note:** If students remember one idea from today, make it step memoization. It is why durable workflows save both money and debugging time in AI pipelines.

---

## Slide 6: Lab Architecture

### Key Points
- **Four clean layers:** HTTP routing (`app.js`), durable orchestration (`inngest/functions/analyzeCode.js`), LLM integration (`services/analyzerService.js`), and state (`store/jobStore.js`). Each can change without touching the others.
- **Event contract:** `POST /api/analyze` validates `{ code, language, filename }` with Zod, then sends the event `app/code.analyze.requested` carrying a generated `jobId`.
- **Handshake:** the Inngest Dev Server discovers your function with `GET /api/inngest` and runs steps by calling `POST /api/inngest`. Express therefore plays two roles: the public API and the worker endpoint.
- **Job lifecycle:** `QUEUED -> PROCESSING -> COMPLETED`, or `FAILED` through `onFailure`.

### Visual / Diagram
```mermaid
flowchart LR
    Client["Client (curl / app)"] -->|"1. POST /api/analyze"| API["Express API :3000"]
    API -->|"2. create QUEUED job"| Store[("JobStore")]
    API -->|"3. send event"| Bus["Inngest Dev Server :8288"]
    API -->|"4. 202 Accepted + jobId"| Client
    Bus -->|"5. call /api/inngest"| Worker["Workflow: analyze-code-snippet"]
    Worker -->|"6. step.run: ask Gemini"| Gemini["Gemini API"]
    Gemini -->|"7. structured JSON"| Worker
    Worker -->|"8. save COMPLETED"| Store
    Client -->|"9. GET /api/analyze/:jobId"| API
```

> **Instructor note:** Walk arrows 1 to 9 slowly, once. Stress that arrows 1 to 4 finish in milliseconds and arrows 5 to 8 happen later, without the client waiting.

---

## Slide 7: Inside the Workflow: Errors and Retries

### Key Points
- **Three checkpoints:** `mark-job-processing` sets the status, `run-ai-security-scan` calls Gemini and validates the result, and `save-analysis-result` stores the report and marks the job `COMPLETED`.
- **Retriable errors:** a `429`, a `503`, or a network drop is re-thrown as a normal error. Inngest retries that step with backoff, up to 3 times.
- **Permanent errors:** a missing API key is wrapped in `NonRetriableError`. Inngest stops at once, because no number of retries can fix a configuration mistake.
- **Terminal handler:** `onFailure` runs when retries are exhausted (or a non-retriable error fires) and marks the job `FAILED` with a readable message. Without it, a dead job would sit in `PROCESSING` forever.

### Visual / Diagram
- **Decision tree for `step.run("run-ai-security-scan")`:**

```mermaid
flowchart TD
    A["Error thrown in step 2?"] -->|"ConfigurationError (bad or missing key)"| B["Wrap in NonRetriableError"]
    B --> C["onFailure: job = FAILED (immediately)"]
    A -->|"429 / 503 / network timeout"| D["Re-throw: Inngest retries with backoff"]
    D -->|"succeeds"| E["Continue to step 3"]
    D -->|"still failing after 3 retries"| C
```

> **Instructor note:** Ask: "If your `.env` has no API key, will retrying in 10 seconds fix it?" Students answer "no", and `NonRetriableError` stops being abstract.

---

## Slide 8: Reliable Structured Output from an LLM

### Key Points
- **The problem:** an unconstrained model may answer with prose, wrap JSON in markdown fences, or rename a field. Any of these crash `JSON.parse` or downstream code.
- **Layer 1, the prompt:** a system instruction with a *role* (senior AppSec engineer), a *narrow task*, a *severity rubric* (so CRITICAL vs HIGH is consistent), and an *output contract* (JSON only, and `NONE` plus an empty list for safe code). The snippet is wrapped in `BEGIN/END UNTRUSTED CODE SNIPPET` markers and labelled as data.
- **Layer 2, constrained decoding:** `responseMimeType: "application/json"` plus a `responseSchema` make Gemini produce our shape: `{ riskLevel, summary, findings[] }`.
- **Layer 3, runtime validation:** `JSON.parse`, then a **Zod** check of enums and required fields. Failures raise `StructuredOutputError`. No single layer is treated as sufficient, and delimiters alone are **not** a complete defense against prompt injection.

### Visual / Diagram
- **Three-layer funnel:**
  - *Top:* Prompt (role, task, rubric, contract, untrusted-data markers).
  - *Middle:* Model decoding constraint (`responseSchema`).
  - *Bottom:* Runtime guard (`JSON.parse` then `safeParse`) leading to either **typed JSON** or **`StructuredOutputError`**.
- **Output card on the right:** a sample `{ "riskLevel": "CRITICAL", "summary": "...", "findings": [ { "title", "severity", "category", "lineHint", "description", "remediation" } ] }`.

> **Instructor note:** The schema makes bad output rare. Zod makes bad output *harmless*. The first is a request to a system you do not control, and the second runs in your process.

---

## Slide 9: Local Workflow and Lab Roadmap

### Key Points
- **Two terminals, always:** Terminal 1 runs `npm run dev` (your API on `:3000`). Terminal 2 runs `npm run inngest` (the Inngest Dev Server and UI on `:8288`). Forgetting Terminal 2 is the most common mistake in this lab, and it shows up as a `503`.
- **What you build, in order:** (1) project and environment, (2) schemas and job store, (3) Gemini analyzer service, (4) the 3-step Inngest workflow, (5) Express routes, then run both servers and verify end to end. An optional bonus adds fast tests with a fake AI client.
- **How you know it worked:** submit a deliberately insecure sample (hardcoded secret, SQL injection, `eval()`). You should see an instant `202`, three green steps in the Dev UI, and a `CRITICAL` JSON report from `GET /api/analyze/:jobId`.
- **You can inspect everything:** event payloads, step timings, retries, and errors, all in the Dev UI.

### Visual / Diagram
- **Annotated three-window mockup:** top-left terminal with the `:3000` startup banner, bottom-left terminal with the Inngest Dev Server running, right browser showing the Dev UI run with three green steps and the output drawer open.
- **Horizontal 6-step progress bar** from "Setup" to "Live security scan".

> **Instructor note:** Hand over to the lab: "Open two terminals, grab your Google AI Studio key, and start at Step 1 of `lab_doc.md`."

---

## Slide 10: From Lab to Production

### Key Points
- **Replace the in-memory store.** A `Map` lives in one process. On serverless, separate instances do not share it, so use PostgreSQL, Redis, or DynamoDB. Only `jobStore.js` changes.
- **Use real Inngest credentials.** Drop `INNGEST_DEV` and set `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` so only Inngest can call your `/api/inngest` endpoint.
- **Protect the API and the budget.** Add authentication and rate limiting to `POST /api/analyze`, cap function concurrency to respect LLM quotas, and size your host's maximum duration for the slowest step.
- **Remember the principles, not the tools:** return fast, work in short durable steps, retry only what can succeed, and never trust model output without validating it.

### Visual / Diagram
- **Lab to production map:** two columns. *Lab:* in-memory `Map`, `INNGEST_DEV=1`, no auth. *Production:* managed database, signing keys, auth plus rate limits. Arrows connect each pair, with a callout on the middle row: "same code, different config".

> **Instructor note:** Close with the four principles in the last bullet. Tools change, and these do not.
