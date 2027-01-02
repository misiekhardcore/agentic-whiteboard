import { toast } from "@konopskidev/ui/components/sonner";

export function announceCheckoutComplete(planId: string, planName: string): void {
  toast.success(`Payment received for ${planName}.`, { id: `checkout:${planId}` });
}
