import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type Stripe from "stripe";

import { startCheckout } from "@/lib/billing/checkout";
import { ensureStripeCustomer } from "@/lib/billing/customers";
import {
  appUrl,
  BillingConfigurationError,
  BillingRequestError,
  getStripe,
} from "@/lib/billing/stripe";
import { applyStripeSubscription, markSubscriptionCanceled } from "@/lib/billing/subscriptions";
import { db } from "@/lib/db";
import { stripeEvents } from "@/lib/db/schema";
import { auth } from "@/lib/identity/better-auth";
import { canManageTeam } from "@/lib/organizations/membership";
import { getMemberRole, getOrganizationRecord } from "@/lib/organizations/queries";

import type { ContentfulStatusCode } from "../../../../node_modules/hono/dist/utils/http-status";

function parseUnsignedEvent(payload: string): Stripe.Event | null {
  try {
    const parsed = JSON.parse(payload) as Partial<Stripe.Event> | null;
    if (
      !parsed ||
      typeof parsed.id !== "string" ||
      typeof parsed.type !== "string" ||
      !parsed.data?.object
    ) {
      return null;
    }
    return parsed as Stripe.Event;
  } catch {
    return null;
  }
}

const billing = new Hono()

  .post("/webhook", async (c) => {
    if (!process.env.STRIPE_SECRET_KEY) {
      console.error("[billing] STRIPE_SECRET_KEY is not set");
      return c.json({ error: "Webhook is not configured." }, 503);
    }

    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const isProduction = process.env.NODE_ENV === "production";

    if (!secret && isProduction) {
      console.error("[billing] STRIPE_WEBHOOK_SECRET is not set");
      return c.json({ error: "Webhook is not configured." }, 503);
    }

    const payload = await c.req.text();

    let event: Stripe.Event;

    if (secret) {
      const signature = c.req.header("stripe-signature");
      if (!signature) {
        return c.json({ error: "Missing signature." }, 400);
      }

      try {
        event = getStripe().webhooks.constructEvent(payload, signature, secret);
      } catch (error) {
        console.error("[billing] webhook signature check failed:", error);
        return c.json({ error: "Invalid signature." }, 400);
      }
    } else {
      const parsed = parseUnsignedEvent(payload);
      if (!parsed) {
        return c.json({ error: "Expected a Stripe event payload." }, 400);
      }
      console.warn(
        "[billing] STRIPE_WEBHOOK_SECRET is not set; accepting an unsigned event because this is not production",
      );
      event = parsed;
    }

    const inserted = await db
      .insert(stripeEvents)
      .values({ id: event.id, type: event.type })
      .onConflictDoNothing()
      .returning({ id: stripeEvents.id });

    if (inserted.length === 0) {
      return c.json({ received: true, duplicate: true });
    }

    try {
      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object;
          if (session.mode === "subscription" && session.subscription) {
            const subscriptionId =
              typeof session.subscription === "string"
                ? session.subscription
                : session.subscription.id;
            const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
            await applyStripeSubscription(subscription);
          }
          break;
        }

        case "customer.subscription.created":
        case "customer.subscription.updated":
          await applyStripeSubscription(event.data.object);
          break;

        case "customer.subscription.deleted":
          await markSubscriptionCanceled(event.data.object);
          break;

        default:
          break;
      }
    } catch (error) {
      await db.delete(stripeEvents).where(eq(stripeEvents.id, event.id));
      console.error(`[billing] webhook ${event.type} failed:`, error);
      return c.json({ error: "Handler failed." }, 500);
    }

    return c.json({ received: true });
  })

  .post("/portal", async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: "Sign in to continue." }, 401);
    }

    let body: Record<string, unknown> = {};
    try {
      body = await c.req.json<Record<string, unknown>>();
    } catch {
      // The personal billing portal needs no body.
    }

    const organizationId = typeof body.organizationId === "string" ? body.organizationId : null;

    try {
      let customerId: string;

      if (organizationId) {
        const role = await getMemberRole(organizationId, session.user.id);

        if (!role) {
          return c.json({ error: "You are not a member of that organization." }, 403);
        }
        if (!canManageTeam(role)) {
          return c.json({ error: "Only organization owners and admins can manage billing." }, 403);
        }

        const team = await getOrganizationRecord(organizationId);
        if (!team) {
          return c.json({ error: "That organization no longer exists." }, 404);
        }

        customerId = await ensureStripeCustomer({
          ownerType: "ORGANIZATION",
          ownerId: organizationId,
          name: team.name,
        });
      } else {
        customerId = await ensureStripeCustomer({
          ownerType: "USER",
          ownerId: session.user.id,
          email: session.user.email,
          name: session.user.name || session.user.email,
        });
      }

      const portal = await getStripe().billingPortal.sessions.create({
        customer: customerId,
        return_url: `${appUrl()}/dashboard/billing`,
      });

      return c.json({ url: portal.url }, 200, { "Cache-Control": "no-store" });
    } catch (error) {
      if (error instanceof BillingConfigurationError) {
        console.error("[billing] portal is not configured:", error.message);
        return c.json({ error: "Payments are not configured yet." }, 503);
      }

      console.error("[billing] portal session failed:", error);
      return c.json({ error: "Could not open the billing portal. Try again." }, 500);
    }
  })

  .post("/checkout", async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: "Sign in to continue." }, 401, { "Cache-Control": "no-store" });
    }

    let body: Record<string, unknown>;
    try {
      body = await c.req.json<Record<string, unknown>>();
    } catch {
      return c.json({ error: "Expected a JSON body." }, 400);
    }

    try {
      const result = await startCheckout({
        user: session.user,
        planId: body.planId,
        seats: body.seats,
        organizationId: body.organizationId,
        organizationName: body.organizationName,
        headers: c.req.raw.headers,
      });

      return c.json(result, 200, { "Cache-Control": "no-store" });
    } catch (error) {
      if (error instanceof BillingRequestError) {
        return c.json({ error: error.message }, error.status as ContentfulStatusCode, {
          "Cache-Control": "no-store",
        });
      }
      if (error instanceof BillingConfigurationError) {
        console.error("[billing] checkout is not configured:", error.message);
        return c.json(
          { error: "Payments are not configured yet. Add the Stripe keys, then try again." },
          503,
        );
      }

      console.error("[billing] checkout failed:", error);
      return c.json({ error: "Could not start checkout. Try again." }, 500);
    }
  })

  .post("/checkout/complete", async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: "Sign in to continue." }, 401, { "Cache-Control": "no-store" });
    }

    let body: Record<string, unknown>;
    try {
      body = await c.req.json<Record<string, unknown>>();
    } catch {
      return c.json({ error: "Expected a JSON body." }, 400);
    }

    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    if (!sessionId) {
      return c.json({ error: "Missing checkout session." }, 400);
    }

    try {
      const stripe = getStripe();
      const checkout = await stripe.checkout.sessions.retrieve(sessionId);

      const { ownerType, ownerId } = checkout.metadata ?? {};
      if ((ownerType !== "USER" && ownerType !== "ORGANIZATION") || !ownerId) {
        return c.json({ error: "That checkout is not for an account we recognise." }, 403);
      }

      if (ownerType === "USER") {
        if (ownerId !== session.user.id) {
          return c.json({ error: "That checkout belongs to another account." }, 403);
        }
      } else if (!(await getMemberRole(ownerId, session.user.id))) {
        return c.json({ error: "You are not a member of that team." }, 403);
      }

      if (!checkout.subscription) {
        return c.json({ pending: true }, 202, { "Cache-Control": "no-store" });
      }

      const subscription =
        typeof checkout.subscription === "string"
          ? await stripe.subscriptions.retrieve(checkout.subscription)
          : checkout.subscription;

      await applyStripeSubscription(subscription);

      return c.json({ planId: subscription.metadata?.plan ?? null }, 200, {
        "Cache-Control": "no-store",
      });
    } catch (error) {
      if (error instanceof BillingRequestError) {
        return c.json({ error: error.message }, error.status as ContentfulStatusCode);
      }
      if (error instanceof BillingConfigurationError) {
        console.error("[billing] checkout reconciliation is not configured:", error.message);
        return c.json({ error: "Payments are not configured yet." }, 503);
      }

      console.error("[billing] checkout reconciliation failed:", error);
      return c.json({ error: "Could not confirm the subscription." }, 500);
    }
  });

export { billing };
