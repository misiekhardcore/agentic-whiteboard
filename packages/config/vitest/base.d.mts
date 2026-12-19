import type { UserConfig } from "vitest/config";

export type CoverageThresholds = {
  lines: number;
  functions: number;
  branches: number;
  statements: number;
};

export declare function createVitestConfig(options?: {
  include?: string[];
  coverage?: { thresholds: CoverageThresholds };
}): UserConfig;
