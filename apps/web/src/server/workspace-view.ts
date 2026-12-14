import { invoke, readWorkspace } from "@v2/capabilities";
import type {
  BillingGateway,
  ChatThreadReader,
  MediaRowStore,
  OrganizationGateway,
  PersonGateway,
  WorkspaceReader,
} from "@v2/capabilities";
import type {
  Actor,
  AuditRecorder,
  MediaStoragePort,
  RefusalCode,
  RoomOwnerPort,
} from "@v2/contracts";

export type AppDependencies = {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  organizations: OrganizationGateway;
  people: PersonGateway;
  billing: BillingGateway;
  threads: ChatThreadReader;
  media: MediaStoragePort;
  mediaRows: MediaRowStore;
  audit?: AuditRecorder;
};

export type WorkspaceView =
  | { state: "ready"; title: string; revision: string | null; readOnly: boolean }
  | { state: "refused"; code: RefusalCode; message: string };

export async function loadWorkspaceView(
  workspaceId: string,
  actor: Actor,
  dependencies: AppDependencies,
): Promise<WorkspaceView> {
  const result = await invoke(readWorkspace, { actor, ...dependencies }, { workspaceId });

  if (!result.ok) {
    return { state: "refused", code: result.code, message: result.error };
  }

  return {
    state: "ready",
    title: result.title,
    revision: result.revision,
    readOnly: result.readOnly,
  };
}
