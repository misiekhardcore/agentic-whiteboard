import { and, eq, sql } from "drizzle-orm";

import type { AgentDatabase } from "./agent-store";
import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { agentRun, creditReservation, entitlement } from "./schema";

export type CreditOwner = { ownerType: string; ownerId: string };

export type CreditStore = {
  reserve(input: {
    owner: CreditOwner;
    runId: string;
    credits: number;
    limit: number;
    now: Date;
  }): Promise<{ state: "reserved" } | { state: "refused" }>;
  settle(input: {
    owner: CreditOwner;
    runId: string;
    credits: number;
    now: Date;
  }): Promise<boolean>;
  reconcile(input: {
    owner: CreditOwner;
    now: Date;
    creditsFor: (tokens: number) => number;
  }): Promise<number>;
  close(): Promise<void>;
};

export type CreditStores = CreditStore;

function ownerCondition(owner: CreditOwner) {
  return and(
    eq(creditReservation.ownerType, owner.ownerType),
    eq(creditReservation.ownerId, owner.ownerId),
  );
}

export function creditStores(database: AgentDatabase): CreditStores {
  async function settle(input: {
    owner: CreditOwner;
    runId: string;
    credits: number;
    now: Date;
  }): Promise<boolean> {
    return database.transaction(async (tx) => {
      const removed = await tx
        .delete(creditReservation)
        .where(and(ownerCondition(input.owner), eq(creditReservation.runId, input.runId)))
        .returning();
      const reservation = removed.at(0);
      if (reservation === undefined) return false;

      await tx
        .update(entitlement)
        .set({
          creditsReserved: sql`greatest(${entitlement.creditsReserved} - ${reservation.credits}, 0)`,
          creditsUsed: sql`${entitlement.creditsUsed} + ${input.credits}`,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(entitlement.ownerType, input.owner.ownerType),
            eq(entitlement.ownerId, input.owner.ownerId),
            eq(entitlement.periodStart, reservation.periodStart),
          ),
        );

      return true;
    });
  }

  return {
    async reserve(input) {
      return database.transaction(async (tx) => {
        const claimed = await tx
          .insert(creditReservation)
          .values({
            runId: input.runId,
            ownerType: input.owner.ownerType,
            ownerId: input.owner.ownerId,
            credits: input.credits,
            periodStart: input.now,
          })
          .onConflictDoNothing({ target: creditReservation.runId })
          .returning({ runId: creditReservation.runId });

        if (claimed.length === 0) return { state: "reserved" };

        const granted = await tx
          .update(entitlement)
          .set({
            creditsReserved: sql`${entitlement.creditsReserved} + ${input.credits}`,
            updatedAt: input.now,
          })
          .where(
            and(
              eq(entitlement.ownerType, input.owner.ownerType),
              eq(entitlement.ownerId, input.owner.ownerId),
              sql`${entitlement.periodEnd} > ${input.now}`,
              sql`${entitlement.creditsUsed} + ${entitlement.creditsReserved} + ${input.credits} <= ${input.limit}`,
            ),
          )
          .returning({ periodStart: entitlement.periodStart });

        const period = granted.at(0);
        if (period === undefined) {
          await tx.delete(creditReservation).where(eq(creditReservation.runId, input.runId));
          return { state: "refused" };
        }

        await tx
          .update(creditReservation)
          .set({ periodStart: period.periodStart })
          .where(eq(creditReservation.runId, input.runId));

        return { state: "reserved" };
      });
    },

    settle,

    async reconcile(input) {
      const stale = await database
        .select({
          runId: creditReservation.runId,
          inputTokens: agentRun.inputTokens,
          outputTokens: agentRun.outputTokens,
        })
        .from(creditReservation)
        .leftJoin(agentRun, eq(agentRun.id, creditReservation.runId))
        .where(
          and(
            ownerCondition(input.owner),
            sql`(${agentRun.id} is null or ${agentRun.status} not in ('running', 'awaiting_approval'))`,
          ),
        );

      let charged = 0;
      for (const row of stale) {
        const credits = input.creditsFor((row.inputTokens ?? 0) + (row.outputTokens ?? 0));
        const settled = await settle({
          owner: input.owner,
          runId: row.runId,
          credits,
          now: input.now,
        });
        if (settled) charged += credits;
      }

      return charged;
    },

    async close() {},
  };
}

export function createCreditStore(source: DatabaseSource): CreditStores {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";
  const store = creditStores(database);

  return {
    ...store,
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
