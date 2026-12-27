import type { ActivityEntryRecord } from "@v2/contracts";

import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { AgentSidePanel } from "@/src/ui/chat/AgentSidePanel";

function groupByDay(entries: ActivityEntryRecord[]) {
  const groups = new Map<string, ActivityEntryRecord[]>();
  for (const entry of entries) {
    const day = entry.createdAt.slice(0, 10);
    const list = groups.get(day);
    if (list === undefined) {
      groups.set(day, [entry]);
    } else {
      list.push(entry);
    }
  }
  return [...groups.entries()];
}

export function ActivityView({
  organizationName,
  entries,
}: {
  organizationName: string;
  entries: ActivityEntryRecord[];
}) {
  const body =
    entries.length === 0 ? (
      <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
    ) : (
      groupByDay(entries).map(([day, group]) => (
        <section key={day} className="flex flex-col gap-2">
          <h2 className="text-xs font-medium tracking-[0.12em] text-muted-foreground uppercase">
            {day}
          </h2>
          <ul className="flex flex-col gap-2">
            {group.map((entry) => {
              const actorLabel =
                entry.actorType === "AGENT"
                  ? `agent, asked by ${entry.actorName ?? "a person"}`
                  : (entry.actorName ?? "a person");
              const meta = [
                actorLabel,
                entry.approvedByUserId !== null ? "approved" : null,
                entry.durationMs !== null ? `${entry.durationMs}ms` : null,
                entry.outcome !== "SUCCEEDED" ? entry.outcome : null,
              ]
                .filter((value): value is string => value !== null)
                .join(" · ");
              const workspaceSuffix =
                entry.workspaceName === null ? "" : ` · ${entry.workspaceName}`;

              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-border/60 px-3 py-2"
                >
                  <span className="text-sm">
                    {entry.kind} · {entry.surface}
                    {workspaceSuffix}
                  </span>
                  <span className="text-xs text-muted-foreground">{meta}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))
    );

  return (
    <AgentSidePanel context={null}>
      <section className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6">
        <RefreshOnChanges keys={[]} />
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="stack-tight">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
              {organizationName}
            </p>
            <h1 className="font-display text-h1">Activity</h1>
            <p className="text-sm text-muted-foreground">
              Everything that happened across this account, newest first.
            </p>
          </div>
        </header>
        {body}
      </section>
    </AgentSidePanel>
  );
}
