"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { signOut } from "./authentication";

import { routes } from "@/src/routes";

export async function signOutAction(): Promise<void> {
  await signOut({ headers: await headers() });
  redirect(routes.signIn);
}
