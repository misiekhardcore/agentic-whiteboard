import { CHANGE_KEYS } from "@v2/contracts";

export const VIEW_CHANGE_KEYS = {
  "app layout": [CHANGE_KEYS.credits, CHANGE_KEYS.profile, CHANGE_KEYS.organization],
  "workspaces index": [CHANGE_KEYS.workspaces],
  "workspaces archive": [CHANGE_KEYS.workspaces],
  dashboard: [CHANGE_KEYS.workspaces],
  "dashboard billing": [CHANGE_KEYS.workspaces],
  settings: [CHANGE_KEYS.profile],
  "organization settings": [CHANGE_KEYS.organization],
  "workspace page": ["workspace:*"],
  "chat panel": [CHANGE_KEYS.credits],
  "chat threads": [CHANGE_KEYS.threads],
  "prompt queue": [CHANGE_KEYS.queue],
} as const;
