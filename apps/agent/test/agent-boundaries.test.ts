import { relative } from "node:path";

import {
  declaredPackages,
  importsIn,
  listFiles,
  loadPackages,
  matchesPackage,
  readText,
  repoRoot,
  SOURCE_EXTENSIONS,
} from "@v2/config/workspace";
import { describe, expect, it } from "vitest";

const MODEL_PROVIDERS = [
  "openai",
  "groq-sdk",
  "@anthropic-ai/sdk",
  "@google/generative-ai",
  "cohere-ai",
  "@langchain/core",
  "@langchain/openai",
  "@langchain/groq",
  "@langchain/anthropic",
  "@langchain/google-genai",
  "@langchain/langgraph",
];

const CHECKPOINTER = "@langchain/langgraph-checkpoint-postgres";
const CHECKPOINTER_POOL_MODULE = "apps/agent/src/agent/checkpoint.ts";

const RETIRED_AGENT_STORES = [
  "agent_checkpoint",
  "agent_conversation",
  "agent_prompt",
  "agent_message",
];

describe("the agent boundary", () => {
  it("keeps every model provider inside the agent service", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      if (pkg.name === "@v2/agent") continue;

      expect(
        declaredPackages(pkg.manifest).filter((name) => matchesPackage(name, MODEL_PROVIDERS)),
        pkg.name,
      ).toEqual([]);

      for (const file of await listFiles(pkg.directory)) {
        if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
        const source = await readText(file);

        for (const specifier of importsIn(source)) {
          expect(
            matchesPackage(specifier, MODEL_PROVIDERS),
            `${relative(repoRoot, file)} imports the model provider ${specifier}`,
          ).toBe(false);
        }
      }
    }
  });

  it("lets exactly one agent module construct the checkpointer's pool", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      if (pkg.name === "@v2/db") continue;

      for (const file of await listFiles(pkg.directory)) {
        if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
        const source = await readText(file);

        if (!importsIn(source).some((specifier) => matchesPackage(specifier, [CHECKPOINTER]))) {
          continue;
        }

        expect(relative(repoRoot, file)).toBe(CHECKPOINTER_POOL_MODULE);
      }
    }
  });

  it("has no second agent message store", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      for (const file of await listFiles(pkg.directory)) {
        if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
        if (file.endsWith("agent-boundaries.test.ts")) continue;
        const source = await readText(file);

        for (const retired of RETIRED_AGENT_STORES) {
          expect(
            source.includes(retired),
            `${relative(repoRoot, file)} still names ${retired}`,
          ).toBe(false);
        }
      }
    }
  });
});
