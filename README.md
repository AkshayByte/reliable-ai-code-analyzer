# DataCouch Technical Intern Assessment

**Module:** Building Reliable AI Workflows with Node.js
**Lab project:** AI-Powered Code Security Analyzer (Node.js + Express 5 + Inngest v4 + Google Gemini + Zod v4)

A student-facing mini-lab, an instructor deck, and a working reference solution. A client submits a code snippet and immediately gets `202 Accepted`. A durable Inngest workflow asks Gemini for a security review in the background and stores a validated JSON risk report that the client can fetch.

---

## Deliverables

| # | Deliverable | File | What it is |
| :-- | :--- | :--- | :--- |
| 1 | **Technical presentation** | [presentation.pptx](presentation.pptx) (with speaker notes) and [presentation.md](presentation.md) (full slide-by-slide outline) | 10 slides: limits of synchronous LLM calls, event-driven `202` processing, how per-step execution gets around serverless timeouts, durable execution with Inngest, lab architecture, error handling, structured output, lab roadmap, production notes. |
| 2 | **Hands-on lab guide** | [lab_doc.md](lab_doc.md) | Prerequisites, 7 build steps with "why" explanations, checkpoints with expected output, `[SCREENSHOT: ...]` placeholders, end-to-end verification, an optional tests bonus, and 6 troubleshooting entries. |
| 3 | **Reference source code** | [solution/](solution/) | Modular, commented Node.js (ES modules) solution with automated tests. |

---

## Quick start (reference solution)

```bash
cd solution
npm install
cp .env.example .env     # then add your Google AI Studio GEMINI_API_KEY
npm test                 # 12 tests, no API key or network needed
```

Run the full local workflow (two terminals):

```bash
# Terminal 1: Express API on http://localhost:3000
npm run dev

# Terminal 2: Inngest Dev Server on http://localhost:8288 (pinned inngest-cli@1.53.0)
npm run inngest
```

Then submit the sample from the lab:

```bash
curl -i -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d @payload.json
```

(`payload.json` is created in Section 3.1 of the lab.)

---

## Project layout

```text
solution/
├── src/
│   ├── config/env.js                 # reads environment variables in one place
│   ├── schemas/analysisSchema.js     # Zod schemas + Gemini responseSchema
│   ├── store/jobStore.js             # in-memory job status (swap for a DB in production)
│   ├── services/analyzerService.js   # Gemini call, prompt, JSON validation
│   ├── inngest/
│   │   ├── client.js                 # shared Inngest client
│   │   └── functions/analyzeCode.js  # 3-step durable workflow + onFailure
│   ├── app.js                        # Express routes (202 + polling + Inngest endpoint)
│   └── server.js                     # starts the server
├── tests/
│   ├── quickcheck.test.js            # 3 short tests used in the lab's bonus step
│   └── analyzer.test.js              # 9 fuller unit + HTTP integration tests
└── samples/vulnerable-snippet.js     # deliberately insecure input for the demo
```

## Design highlights

- **Return fast, work later:** `POST /api/analyze` validates, saves a `QUEUED` job, sends an event, and answers `202` in milliseconds.
- **Durable steps:** three `step.run` checkpoints, so a retry never repeats a paid Gemini call.
- **Retry only what can succeed:** `ConfigurationError` becomes `NonRetriableError`; other errors retry with backoff; `onFailure` always records `FAILED`.
- **Reliable structured output:** a role/task/rubric/contract system prompt, Gemini `responseSchema`, then a Zod check of the parsed result.
