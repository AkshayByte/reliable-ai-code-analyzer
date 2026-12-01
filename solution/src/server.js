/**
 * Server Entrypoint
 * -----------------
 * Boots the Express HTTP server and prints helpful local URLs for students.
 */
import { config } from "./config/env.js";
import { createApp } from "./app.js";

const app = createApp();

app.listen(config.port, () => {
  console.log("==========================================================");
  console.log(" DataCouch AI Code Analyzer API is running!");
  console.log(` -> Health check:    http://localhost:${config.port}/health`);
  console.log(` -> Analyze API:     POST http://localhost:${config.port}/api/analyze`);
  console.log(` -> Inngest handler: http://localhost:${config.port}/api/inngest`);
  console.log("----------------------------------------------------------");
  console.log(" Next: In a second terminal, start the Inngest Dev Server:");
  console.log("   npm run inngest");
  console.log("==========================================================");

  if (!config.geminiApiKey || config.geminiApiKey === "your_gemini_api_key_here") {
    console.warn(
      "[WARN] GEMINI_API_KEY is not configured in .env yet. Background jobs will fail until it is set."
    );
  }
});
