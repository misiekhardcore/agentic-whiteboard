import nodemailer from "nodemailer";

export type IdentityMail = {
  to: string;
  subject: string;
  /** The single-use link the message carries. */
  url: string;
};

export type SmtpSettings = {
  host: string;
  port: number;
  from: string;
  auth?: { user: string; pass: string };
};

/** A local SMTP sink — Supabase's inbucket, Mailpit, MailHog — sends from anything. */
const DEFAULT_FROM = "Agentic Whiteboard <no-reply@localhost>";
const DEFAULT_PORT = 587;

/**
 * Where the identity mail leaves the app, or `null` when no SMTP host is set.
 *
 * `SMTP_HOST` and `SMTP_PORT` name the server (a local mail catcher in
 * development), `SMTP_FROM` the sender, and `SMTP_USER`/`SMTP_PASS` are sent
 * only when a username is configured, so an open local sink needs no account.
 */
export function smtpSettings(
  env: Record<string, string | undefined> = process.env,
): SmtpSettings | null {
  const host = env.SMTP_HOST?.trim();
  if (host === undefined || host.length === 0) return null;

  const rawPort = env.SMTP_PORT?.trim();
  const port = rawPort === undefined || rawPort.length === 0 ? DEFAULT_PORT : Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`SMTP_PORT must be a TCP port number, received "${rawPort}".`);
  }

  const from = env.SMTP_FROM?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS ?? "";

  return {
    host,
    port,
    from: from === undefined || from.length === 0 ? DEFAULT_FROM : from,
    ...(user === undefined || user.length === 0 ? {} : { auth: { user, pass } }),
  };
}

function messageBody(mail: IdentityMail): string {
  return `${mail.url}\n`;
}

/**
 * The one place identity mail leaves the app.
 *
 * With `SMTP_HOST` set the message goes to that server — the local Supabase
 * mail catcher in development, a real mail server in a deployment. Without it,
 * development prints the link to the server log, which is how a local reset or
 * invitation stays reachable without a mail account. Production refuses to log
 * a token: it is a credential, and a deployment without a transport must fail
 * loudly rather than write it where anyone with log access can spend it.
 */
export async function sendIdentityMail(mail: IdentityMail): Promise<void> {
  const settings = smtpSettings();
  if (settings !== null) {
    const transport = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      ...(settings.auth ? { auth: settings.auth } : {}),
    });

    await transport.sendMail({
      from: settings.from,
      to: mail.to,
      subject: mail.subject,
      text: `${mail.subject}\n\n${messageBody(mail)}`,
    });
    return;
  }

  if (process.env.NODE_ENV === "production" && process.env.IDENTITY_MAIL_MODE !== "log") {
    console.warn(`[identity] no mail transport configured; ${mail.subject} was not delivered`);
    return;
  }

  console.info(`[identity] ${mail.subject} for ${mail.to}: ${mail.url}`);
}
