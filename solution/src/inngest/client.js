/**
 * Inngest Client Initialization
 * -----------------------------
 * Creates a single shared Inngest client for the application.
 * Both the Express API routes (which call `inngest.send`) and our background
 * workflow definitions (which call `inngest.createFunction`) import this client.
 */
import { Inngest } from "inngest";
import { config } from "../config/env.js";

export const inngest = new Inngest({
  id: config.inngestAppId,
  isDev: config.inngestDev,
});
