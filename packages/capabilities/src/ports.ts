import type { Capability } from "@v2/contracts";

import type { CapabilityContext } from "./context";

export const PORT_NAMES = [
  "workspaces",
  "rooms",
  "organizations",
  "people",
  "billing",
  "threads",
  "media",
  "mediaRows",
  "audit",
] as const;

export type PortName = (typeof PORT_NAMES)[number];

export type AllPorts = readonly PortName[];

export type PortContext<Ports extends AllPorts> = Omit<CapabilityContext, PortName> &
  Required<Pick<CapabilityContext, Extract<Ports[number], PortName>>>;

export type PortedCapability<
  Input,
  Output extends object,
  Resource,
  Ports extends AllPorts = AllPorts,
> = Capability<PortContext<Ports>, Input, Output, Resource> & { ports: Ports };

export function narrowedContext(ports: AllPorts, context: CapabilityContext): CapabilityContext {
  const narrowed: Record<string, unknown> = {
    actor: context.actor,
    approvedByUserId: context.approvedByUserId,
    proposalId: context.proposalId,
    publishChanges: context.publishChanges,
  };

  for (const port of ports) narrowed[port] = context[port];

  return narrowed as CapabilityContext;
}
