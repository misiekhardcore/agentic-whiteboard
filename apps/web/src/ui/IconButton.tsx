"use client";

import { Button, type ButtonProps } from "@konopskidev/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@konopskidev/ui/components/tooltip";

export function IconButton({
  label,
  tooltipSide = "top",
  children,
  ...props
}: ButtonProps & { label: string; tooltipSide?: "top" | "right" | "bottom" | "left" }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button {...props} aria-label={label}>
            {children}
          </Button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide}>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
