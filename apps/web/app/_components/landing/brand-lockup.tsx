import Image from "next/image";
import Link from "next/link";

import { cn } from "./cn";

import { BRAND_NAME } from "@/src/brand";

/**
 * The mark and the wordmark. The mark is the same `mark.svg` the manifest icons
 * are rasterised from; the image declares its size so the header never shifts.
 */
export function BrandLockup({
  href,
  className,
  markClassName,
  textClassName,
}: {
  href?: string;
  className?: string;
  markClassName?: string;
  textClassName?: string;
}) {
  const content = (
    <>
      <Image
        src="/brand/mark.svg"
        alt=""
        width={24}
        height={24}
        className={cn("size-6 shrink-0", markClassName)}
      />
      <span
        className={cn("font-display font-semibold tracking-tight text-foreground", textClassName)}
      >
        {BRAND_NAME}
      </span>
    </>
  );

  const classes = cn("inline-flex items-center gap-2.5", className);

  if (href) {
    return (
      <Link href={href} className={classes}>
        {content}
      </Link>
    );
  }

  return <span className={classes}>{content}</span>;
}
