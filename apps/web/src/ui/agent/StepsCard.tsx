import { Button } from "@konopskidev/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import { guidanceReason } from "@v2/capabilities";
import type { GuidanceRecord } from "@v2/contracts";
import Link from "next/link";

/**
 * The answer to an account-level request: why the agent cannot act, the ordered
 * controls that will, and a button that opens the page. Every word comes from
 * the capability's guidance record, so the model writes none of it and the same
 * card serves the workspace conversation and the conversion surface.
 */
export function StepsCard({ record }: { record: GuidanceRecord }) {
  return (
    <Card data-testid="steps-card">
      <CardHeader>
        <CardTitle>The agent cannot do this for you</CardTitle>
        <CardDescription>{guidanceReason(record)}</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          {record.steps.map((step) => (
            <li key={`${step.page}:${step.control}`}>
              <span className="font-medium">{step.page}</span> — press{" "}
              <span className="font-medium">{step.control}</span>. {step.outcome}
            </li>
          ))}
        </ol>
      </CardContent>
      <CardFooter>
        <Button asChild>
          <Link href={record.route}>{record.action}</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
