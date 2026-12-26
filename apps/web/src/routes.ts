export const routes = {
  home: "/dashboard",
  signIn: "/sign-in",
  signUp: "/sign-up",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",

  dashboard: "/dashboard",
  dashboardSettings: "/dashboard/settings",
  dashboardOrganization: "/dashboard/organization",
  dashboardBilling: "/dashboard/billing",
  dashboardBillingInvoices: "/dashboard/billing/invoices",
  dashboardActivity: "/dashboard/activity",
  activity: "/activity",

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
