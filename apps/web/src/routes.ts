export const routes = {
  landing: "/",
  pricing: "/pricing",
  pricingOpenGraphImage: "/pricing/opengraph-image",
  pricingTwitterImage: "/pricing/twitter-image",
  sitemap: "/sitemap.xml",
  api: "/api",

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
  activity: "/activity",

  workspaces: "/workspaces",
  workspacesArchive: "/workspaces/archive",
  workspace: (id: string) => `/workspaces/${encodeURIComponent(id)}`,
  workspaceActivity: (id: string) => `/workspaces/${encodeURIComponent(id)}/activity`,

  inviteBase: "/invite",
  invite: (id: string) => `${routes.inviteBase}/${encodeURIComponent(id)}`,
  share: (token: string) => `/share/${encodeURIComponent(token)}`,
} as const;

export function landingSectionPath(id: string): string {
  return `${routes.landing}#${id}`;
}

function withRedirect(page: string, redirectTo?: string): string {
  return redirectTo ? `${page}?redirectTo=${encodeURIComponent(redirectTo)}` : page;
}

export function signInPath(redirectTo?: string): string {
  return withRedirect(routes.signIn, redirectTo);
}

export function signUpPath(redirectTo?: string): string {
  return withRedirect(routes.signUp, redirectTo);
}
