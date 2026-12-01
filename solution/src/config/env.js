/**
 * Environment Configuration Loader
 * --------------------------------
 * Centralizes all environment variable reads so no other module touches
 * `process.env` directly. This makes configuration predictable and easy to test.
 */
import "dotenv/config";

const hasSigningKey = Boolean(process.env.INNGEST_SIGNING_KEY?.trim());

/**
 * Application configuration object built from environment variables.
 * Safe defaults are provided for local lab development.
 */
export const config = {
  port: Number(process.env.PORT) || 3000,
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  inngestAppId: "datacouch-code-analyzer",
  // Default to local Dev Server mode unless a production signing key is configured
  // or INNGEST_DEV is explicitly disabled ("0" / "false").
  inngestDev:
    process.env.INNGEST_DEV === "0" || process.env.INNGEST_DEV === "false"
      ? false
      : !hasSigningKey,
};
