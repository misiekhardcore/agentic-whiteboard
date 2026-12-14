import Image from "next/image";
import Link from "next/link";

import { BRAND_WORDMARK } from "@/src/brand";

function classes(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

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
        className={classes("size-6 shrink-0", markClassName)}
      />
      <span
        className={classes(
          "font-display font-semibold tracking-tight text-foreground",
          textClassName,
        )}
      >
        {BRAND_WORDMARK.lead}
        <span className="brand-gradient">{BRAND_WORDMARK.accent}</span>
        {BRAND_WORDMARK.trail}
      </span>
    </>
  );

  const lockupClassName = classes("inline-flex items-center gap-2.5 no-underline", className);

  if (href) {
    return (
      <Link href={href} className={lockupClassName}>
        {content}
      </Link>
    );
  }

  return <span className={lockupClassName}>{content}</span>;
}
