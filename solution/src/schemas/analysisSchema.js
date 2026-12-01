/**
 * Input & Output Schemas (Validation + Structured AI Output)
 * ----------------------------------------------------------
 * We define two complementary schemas here:
 * 1. Zod schemas (`analyzeRequestSchema`, `analysisResultSchema`) to validate
 *    incoming HTTP payloads and outgoing LLM JSON at runtime.
 * 2. A Gemini `responseSchema` using `@google/genai`'s `Type` enum so the LLM
 *    is constrained at token-generation time to emit valid, predictable JSON.
 */
import { Type } from "@google/genai";
import { z } from "zod";

/**
 * Validated shape for incoming POST /api/analyze requests.
 */
export const analyzeRequestSchema = z.object({
  code: z
    .string({ error: "'code' must be a string." })
    .trim()
    .min(1, "'code' snippet cannot be empty.")
    .max(20000, "'code' snippet exceeds the 20,000-character lab limit."),
  language: z.string().trim().min(1).max(40).default("javascript"),
  filename: z.string().trim().min(1).max(120).default("snippet.js"),
});

/**
 * Individual vulnerability finding returned inside the AI security report.
 */
export const findingSchema = z.object({
  title: z.string().min(1),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  category: z.string().min(1),
  lineHint: z.string().min(1),
  description: z.string().min(1),
  remediation: z.string().min(1),
});

/**
 * Complete structured security analysis report expected from Gemini.
 */
export const analysisResultSchema = z.object({
  riskLevel: z.enum(["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  summary: z.string().min(1),
  findings: z.array(findingSchema),
});

/**
 * Native Gemini responseSchema matching `analysisResultSchema`.
 * Passing this alongside `responseMimeType: "application/json"` prevents the
 * model from wrapping JSON in markdown fences or inventing unexpected keys.
 */
export const geminiResponseSchema = {
  type: Type.OBJECT,
  properties: {
    riskLevel: {
      type: Type.STRING,
      enum: ["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"],
      description: "Overall security risk rating across all detected findings.",
    },
    summary: {
      type: Type.STRING,
      description: "Concise 1-2 sentence executive summary of the security posture.",
    },
    findings: {
      type: Type.ARRAY,
      description: "List of security vulnerabilities found in the snippet (empty if safe).",
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "Short vulnerability title (e.g., 'SQL Injection via String Interpolation').",
          },
          severity: {
            type: Type.STRING,
            enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
          },
          category: {
            type: Type.STRING,
            description: "OWASP or CWE category (e.g., 'CWE-89: SQL Injection').",
          },
          lineHint: {
            type: Type.STRING,
            description: "Approximate line number or offending symbol/expression.",
          },
          description: {
            type: Type.STRING,
            description: "Why this code pattern is dangerous and how it could be exploited.",
          },
          remediation: {
            type: Type.STRING,
            description: "Actionable fix or secure coding pattern to resolve the issue.",
          },
        },
        required: [
          "title",
          "severity",
          "category",
          "lineHint",
          "description",
          "remediation",
        ],
      },
    },
  },
  required: ["riskLevel", "summary", "findings"],
};
