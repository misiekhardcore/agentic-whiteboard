import type { CapabilityContext } from "./context";

type GatewayName = Exclude<
  keyof CapabilityContext,
  "actor" | "audit" | "approvedByUserId" | "proposalId" | "publishChanges"
>;

export type ReadyContext = CapabilityContext & Required<Pick<CapabilityContext, GatewayName>>;

function absent(...args: unknown[]): never {
  void args;
  throw new Error("A port this caller did not provide was touched.");
}

export function callContext(context: CapabilityContext): ReadyContext {
  return {
    actor: context.actor,
    workspaces: context.workspaces ?? absentPorts.workspaces,
    rooms: context.rooms ?? absentPorts.rooms,
    organizations: context.organizations ?? absentPorts.organizations,
    people: context.people ?? absentPorts.people,
    billing: context.billing ?? absentPorts.billing,
    threads: context.threads ?? absentPorts.threads,
    queues: context.queues ?? absentPorts.queues,
    media: context.media ?? absentPorts.media,
    mediaRows: context.mediaRows ?? absentPorts.mediaRows,
    exporter: context.exporter ?? absentPorts.exporter,
    activity: context.activity ?? absentPorts.activity,
    shares: context.shares ?? absentPorts.shares,
    help: context.help ?? absentPorts.help,
    commentThreads: context.commentThreads ?? absentPorts.commentThreads,
    audit: context.audit,
    approvedByUserId: context.approvedByUserId,
    proposalId: context.proposalId,
    publishChanges: context.publishChanges,
  };
}

export const absentPorts = {
  workspaces: {
    findById: absent,
    list: absent,
    countActive: absent,
    createWithinLimit: absent,
    restoreWithinLimit: absent,
    remove: absent,
    setArchived: absent,
    move: absent,
    update: absent,
  },
  rooms: {
    snapshot: absent,
    apply: absent,
    save: absent,
    revoke: absent,
    presence: absent,
    ack: absent,
  },
  organizations: {
    facts: absent,
    view: absent,
    membership: absent,
    member: absent,
    create: absent,
    invite: absent,
    remove: absent,
    changeRole: absent,
    rename: absent,
    setLogo: absent,
    secrets: absent,
    saveSecret: absent,
  },
  people: {
    profile: absent,
    updateProfile: absent,
    updatePreferences: absent,
    changePassword: absent,
    revokeSessions: absent,
    organizations: absent,
  },
  billing: {
    context: absent,
    records: absent,
    checkout: absent,
    portal: absent,
    reserveCredits: absent,
    settleRun: absent,
  },
  threads: {
    findById: absent,
    list: absent,
    create: absent,
    fork: absent,
    rename: absent,
    setArchived: absent,
    remove: absent,
  },
  queues: {
    read: absent,
    add: absent,
    edit: absent,
    remove: absent,
    reorder: absent,
    sendNow: absent,
    setPaused: absent,
    clear: absent,
  },
  media: {
    put: absent,
    read: absent,
    remove: absent,
  },
  mediaRows: {
    findById: absent,
    insert: absent,
    remove: absent,
  },
  shares: {
    find: absent,
    create: absent,
    revoke: absent,
    resolve: absent,
  },
  exporter: {
    document: absent,
    canvas: absent,
  },
  help: {
    search: absent,
  },
  activity: {
    list: absent,
  },
  commentThreads: {
    createThread: absent,
    findThread: absent,
    listWithComments: absent,
    setResolved: absent,
    deleteThread: absent,
    addComment: absent,
    listComments: absent,
    findComment: absent,
    editComment: absent,
    deleteComment: absent,
  },
};
