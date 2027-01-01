import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { Providers } from "../../providers";

import { AcceptInvitationForm } from "./accept-form";

import { routes, signInPath, signUpPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadInvitation } from "@/src/server/identity/invitations";
import { ChangesSurface } from "@/src/ui/changes/ChangesSurface";

export const metadata: Metadata = {
  title: "Team invitation",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function InvitationPage({ params }: PageProps<"/invite/[id]">) {
  const { id } = await params;
  const invitation = await loadInvitation(id);
  if (invitation === null) notFound();

  const session = await requireActor();
  const pending = invitation.status === "pending" && !invitation.expired;
  const invitationPath = routes.invite(id);
  const invitedAsAnotherPerson =
    session !== null && session.person.email.toLowerCase() !== invitation.email.toLowerCase();
  let content: ReactNode;
  if (!pending) {
    content = (
      <Alert>
        <AlertDescription>
          {invitation.expired
            ? "This invitation has expired. Ask a team admin to send a new one."
            : "This invitation is no longer pending."}
        </AlertDescription>
      </Alert>
    );
  } else if (session === null) {
    content = (
      <>
        <p className="text-sm text-muted-foreground">
          Sign in with {invitation.email} to accept the invitation.
        </p>
        <Button asChild className="w-full">
          <Link href={signInPath(invitationPath)}>Sign in to accept</Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href={signUpPath(invitationPath)}>Create an account</Link>
        </Button>
      </>
    );
  } else if (invitedAsAnotherPerson) {
    content = (
      <Alert variant="destructive">
        <AlertDescription>
          This invitation is for {invitation.email}, but you are signed in as {session.person.email}
          . Sign in with the invited address to accept.
        </AlertDescription>
      </Alert>
    );
  } else if (!session.person.emailVerified) {
    content = (
      <Alert>
        <AlertDescription>
          Verify {invitation.email} before accepting. The verification link is in that inbox.
        </AlertDescription>
      </Alert>
    );
  } else {
    content = (
      <AcceptInvitationForm
        invitationId={invitation.id}
        organizationName={invitation.organizationName}
      />
    );
  }

  const body = (
    <main className="flex min-h-svh items-center justify-center bg-muted px-4 py-16">
      <div className="w-full max-w-sm">
        <Card>
          <CardHeader>
            <CardTitle>Join {invitation.organizationName}</CardTitle>
            <CardDescription>
              {invitation.inviterName} invited{" "}
              <span className="text-foreground">{invitation.email}</span> to join as{" "}
              {invitation.role}.
            </CardDescription>
          </CardHeader>

          <CardContent className="stack">{content}</CardContent>
        </Card>
      </div>
    </main>
  );

  if (session !== null) {
    return (
      <Providers>
        <ChangesSurface>{body}</ChangesSurface>
      </Providers>
    );
  }

  return <Providers>{body}</Providers>;
}
