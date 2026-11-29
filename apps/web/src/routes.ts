/**
 * Every in-app URL, built in one place. Paths are relative: the app is the only
 * origin it can vouch for, and an absolute URL built from a request header is
 * exactly what a proxy can lie about.
 *
 * The table is v1's, written fresh. `home` is the workspaces index until the
 * dashboard's own page lands; the other dashboard paths are listed because the
 * navigation and the settings sections name them, not because every page is
 * built in this slice.
 */
export const routes = {
  home: "/workspaces",
  signIn: "/sign-in",
  signUp: "/sign-up",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",

  dashboard: "/dashboard",
  dashboardSettings: "/dashboard/settings",
  dashboardOrganization: "/dashboard/organization",
  dashboardBilling: "/dashboard/billing",
  dashboardBillingInvoices: "/dashboard/billing/invoices",

  workspaces: "/workspaces",
  workspacesArchive: "/workspaces/archive",
  workspace: (id: string) => `/workspaces/${encodeURIComponent(id)}`,
  workspaceActivity: (id: string) => `/workspaces/${encodeURIComponent(id)}/activity`,

  invite: (id: string) => `/invite/${encodeURIComponent(id)}`,
} as const;

function withRedirect(page: string, redirectTo?: string): string {
  return redirectTo ? `${page}?redirectTo=${encodeURIComponent(redirectTo)}` : page;
}

export function signInPath(redirectTo?: string): string {
  return withRedirect(routes.signIn, redirectTo);
}

export function signUpPath(redirectTo?: string): string {
  return withRedirect(routes.signUp, redirectTo);
}
