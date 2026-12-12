import { and, eq, sql } from "drizzle-orm";

import type { AgentDatabase } from "./agent-store";
import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { agentRun, creditReservation, creditUsage } from "./schema";

export type CreditOwner = { ownerType: string; ownerId: string };

export type CreditPeriod = { start: Date; end: Date };

export type CreditUsage = { used: number; reserved: number };

export type CreditStore = {
  reserve(input: {
    spenderId: string;
    payer: CreditOwner;
    period: CreditPeriod;
    runId: string;
    credits: number;
    limit: number;
    now: Date;
  }): Promise<{ state: "reserved" } | { state: "refused" }>;
  settle(input: { runId: string; credits: number; now: Date }): Promise<boolean>;
  reconcile(input: {
    spenderId: string;
    now: Date;
    creditsFor: (tokens: number) => number;
  }): Promise<number>;
  usage(input: {
    spenderId: string;
    payer: CreditOwner;
    period: CreditPeriod;
  }): Promise<CreditUsage>;
  close(): Promise<void>;
};

export type CreditStores = CreditStore;

function usageRow(input: { spenderId: string; payer: CreditOwner; periodStart: Date }) {
  return and(
    eq(creditUsage.ownerType, input.payer.ownerType),
    eq(creditUsage.ownerId, input.payer.ownerId),
    eq(creditUsage.userId, input.spenderId),
    eq(creditUsage.periodStart, input.periodStart),
  );
}

export function creditStores(database: AgentDatabase): CreditStores {
  async function settle(input: { runId: string; credits: number; now: Date }): Promise<boolean> {
    return database.transaction(async (tx) => {
      const removed = await tx
        .delete(creditReservation)
        .where(eq(creditReservation.runId, input.runId))
        .returning();
      const reservation = removed.at(0);
      if (reservation === undefined) return false;

      await tx
        .update(creditUsage)
        .set({
          reserved: sql`greatest(${creditUsage.reserved} - ${reservation.credits}, 0)`,
          used: sql`${creditUsage.used} + ${input.credits}`,
        })
        .where(
          usageRow({
            spenderId: reservation.userId,
            payer: { ownerType: reservation.ownerType, ownerId: reservation.ownerId },
            periodStart: reservation.periodStart,
          }),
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
            ownerType: input.payer.ownerType,
            ownerId: input.payer.ownerId,
            userId: input.spenderId,
            credits: input.credits,
            periodStart: input.period.start,
            createdAt: input.now,
          })
          .onConflictDoNothing({ target: creditReservation.runId })
          .returning({ runId: creditReservation.runId });

        if (claimed.length === 0) return { state: "reserved" };

        const granted = await tx
          .insert(creditUsage)
          .values({
            ownerType: input.payer.ownerType,
            ownerId: input.payer.ownerId,
            userId: input.spenderId,
            periodStart: input.period.start,
            used: 0,
            reserved: input.credits,
          })
          .onConflictDoUpdate({
            target: [
              creditUsage.ownerType,
              creditUsage.ownerId,
              creditUsage.userId,
              creditUsage.periodStart,
            ],
            set: { reserved: sql`${creditUsage.reserved} + excluded.reserved` },
            setWhere: sql`${creditUsage.used} + ${creditUsage.reserved} + excluded.reserved <= ${input.limit} and ${input.period.end.toISOString()}::timestamptz > ${input.now.toISOString()}::timestamptz`,
          })
          .returning({ used: creditUsage.used });

        if (granted.length === 0) {
          await tx.delete(creditReservation).where(eq(creditReservation.runId, input.runId));
          return { state: "refused" };
        }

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
            eq(creditReservation.userId, input.spenderId),
            sql`(${agentRun.id} is null or ${agentRun.status} not in ('running', 'awaiting_approval'))`,
          ),
        );

      let charged = 0;
      for (const row of stale) {
        const credits = input.creditsFor((row.inputTokens ?? 0) + (row.outputTokens ?? 0));
        const settled = await settle({ runId: row.runId, credits, now: input.now });
        if (settled) charged += credits;
      }

      return charged;
    },

    async usage(input) {
      const rows = await database
        .select({ used: creditUsage.used, reserved: creditUsage.reserved })
        .from(creditUsage)
        .where(
          usageRow({
            spenderId: input.spenderId,
            payer: input.payer,
            periodStart: input.period.start,
          }),
        )
        .limit(1);

      return rows.at(0) ?? { used: 0, reserved: 0 };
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
