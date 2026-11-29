import { redirect } from "next/navigation";

import { routes } from "@/src/routes";

/**
 * The signed-in root answers "what do I have" by opening the index. The
 * dashboard's own page arrives with its slice; until then `/` is not a second
 * placeholder surface that every other page hangs off.
 */
export default function HomePage() {
  redirect(routes.workspaces);
}
