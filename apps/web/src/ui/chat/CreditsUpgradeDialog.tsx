"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@konopskidev/ui/components/dialog";
import type { UpgradePath } from "@v2/capabilities";
import { useState } from "react";

import { UpgradeForm } from "@/app/(app)/dashboard/(settings)/billing/_components/plan-actions";

export function CreditsUpgradeDialog({
  message,
  upgrade,
}: {
  message: string;
  upgrade: UpgradePath;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="self-start">
          Upgrade to {upgrade.name}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Out of credits for another run</DialogTitle>
          <DialogDescription>{message}</DialogDescription>
        </DialogHeader>

        <Alert>
          <AlertDescription>
            Upgrading raises the limit now and keeps the credits already used this period.
          </AlertDescription>
        </Alert>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Not now
            </Button>
          </DialogClose>
          {!!open && (
            <UpgradeForm planId={upgrade.planId} label={`Open checkout for ${upgrade.name}`} />
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
