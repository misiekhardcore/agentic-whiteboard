"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@konopskidev/ui/components/tooltip";
import { Volume2, VolumeX } from "lucide-react";

export function ReadAloudButton({
  supported,
  enabled,
  isSpeaking,
  onToggle,
}: {
  supported: boolean;
  enabled: boolean;
  isSpeaking: boolean;
  onToggle: () => void;
}) {
  const iconClassName = isSpeaking ? "animate-pulse" : undefined;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant={enabled ? "secondary" : "outline"}
            size="icon-lg"
            className="rounded-full shadow"
            aria-label={enabled ? "Turn off read aloud" : "Turn on read aloud"}
            aria-pressed={enabled}
            disabled={!supported}
            onClick={onToggle}
          >
            {enabled ? <Volume2 className={iconClassName} /> : <VolumeX />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {supported
            ? enabled
              ? isSpeaking
                ? "Reading the reply aloud"
                : "Read aloud is on"
              : "Read agent replies aloud"
            : "Read aloud needs browser speech synthesis"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
