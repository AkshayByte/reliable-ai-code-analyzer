# DataCouch Technical Intern Assessment

**Module Title:** Building Reliable AI Workflows with Node.js  
**Lab Project:** AI-Powered Code Security Analyzer (Node.js + Express 5 + Inngest v4 + Google Gemini + Zod v4)

---

## Deliverables Index

| Deliverable | File / Directory | Description |
| :--- | :--- | :--- |
| **1. Technical Presentation** | [presentation.md](presentation.md) | 9-slide instructor deck covering synchronous LLM timeout limits, event-driven `202 Accepted` decoupling, Inngest step memoization, structured Gemini JSON output, and lab architecture diagrams. |
| **2. Hands-On Lab Manual** | [lab_doc.md](lab_doc.md) | Step-by-step student lab guide with prerequisites, conceptual "why" explanations, `[SCREENSHOT: ...]` checkpoints, `curl`/PowerShell verification, and troubleshooting. |
| **3. Reference Source Code** | [solution/](solution/) | Complete, modular, heavily commented Node.js ESM reference solution with automated `node --test` coverage. |

---

## Quick Start (Reference Solution)

```bash
cd solution
npm install
cp .env.example .env   # Add your Google AI Studio GEMINI_API_KEY
npm test               # Run the 9 unit & HTTP integration tests
```

To run the full local workflow (requires two terminals):

```bash
# Terminal 1: Start Express API on http://localhost:3000
npm run dev

# Terminal 2: Start pinned Inngest Dev Server (inngest-cli@1.53.0) on http://localhost:8288
npm run inngest
```
