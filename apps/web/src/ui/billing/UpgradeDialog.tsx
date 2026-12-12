"use client";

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
import type { ReactNode } from "react";

import { UpgradeOffer } from "./UpgradeOffer";

export function UpgradeDialog({
  planName,
  message,
  upgrade,
  trigger,
}: {
  planName: string;
  message: string;
  upgrade: UpgradePath;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild data-slot="upgrade-dialog">
        {trigger}
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upgrade your plan</DialogTitle>
          <DialogDescription>{message}</DialogDescription>
        </DialogHeader>

        <UpgradeOffer planName={planName} upgrade={upgrade} />

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Not now
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
