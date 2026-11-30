import type { ExperimentConfig } from "@vercel/agent-eval";
import { installNext, isNextApp } from "../lib/setup.js";
import { releaseEvalRuns } from "../lib/release-runs.js";

const config: ExperimentConfig = {
  agent: "vercel-ai-gateway/opencode",
  evals: process.env.EVAL_FILTER ?? "*",
  model: "vercel/google/gemini-4-hydrogen",
  agentOptions: {
    "binaryUrl": "https://ymdea60kblwwhidh.public.blob.vercel-storage.com/opencode-linux-x64-RCtfS54uaTwa5i9C3bpzguLy3jEBP6",
    "extraProviders": {
      "vercel": {
        "models": {
          "google/gemini-4-hydrogen": {
            "name": "Gemini 4 Hydrogen",
            "reasoning": true,
            "tool_call": true,
            "temperature": true,
            "attachment": true,
            "modalities": {
              "input": [
                "text",
                "image",
                "pdf",
                "video"
              ],
              "output": [
                "text"
              ]
            },
            "limit": {
              "context": 1000000,
              "output": 1000000
            },
            "cost": {
              "input": 0,
              "output": 0,
              "cache_read": 0
            }
          }
        }
      }
    }
  },
  scripts: ["build"],
  runs: releaseEvalRuns(),
  earlyExit: true,
  timeout: 2400,
  sandbox: "vercel",
  setup: async (sandbox) => {
    // Framework-choice fixtures start empty; hand them nothing.
    if (!(await isNextApp(sandbox))) return;
    await installNext(sandbox);
  },
};

export default config;
