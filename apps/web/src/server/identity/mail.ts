import { type Environment, envValue, integer, optional } from "@v2/config/env/read";
import nodemailer from "nodemailer";

export type IdentityMail = {
  to: string;
  subject: string;
  url: string;
};

export type SmtpSettings = {
  host: string;
  port: number;
  from: string;
  auth?: { user: string; pass: string };
};

const DEFAULT_FROM = "WorkspAIce <no-reply@localhost>";
const DEFAULT_PORT = 587;

export function smtpSettings(env: Environment = process.env): SmtpSettings | null {
  const host = envValue(env, "SMTP_HOST");
  if (host === undefined) return null;

  const user = envValue(env, "SMTP_USER");
  const pass = env.SMTP_PASS ?? "";

  const settings: SmtpSettings = {
    host,
    port: integer(env, "SMTP_PORT", DEFAULT_PORT, { min: 1, max: 65_535 }),
    from: optional(env, "SMTP_FROM", DEFAULT_FROM),
  };

  return user === undefined ? settings : { ...settings, auth: { user, pass } };
}

function messageBody(mail: IdentityMail): string {
  return `${mail.url}\n`;
}

export async function sendIdentityMail(
  mail: IdentityMail,
  env: Environment = process.env,
): Promise<void> {
  const settings = smtpSettings(env);
  if (settings !== null) {
    const connection = {
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
    };
    const transport = nodemailer.createTransport(
      settings.auth === undefined ? connection : { ...connection, auth: settings.auth },
    );

    await transport.sendMail({
      from: settings.from,
      to: mail.to,
      subject: mail.subject,
      text: `${mail.subject}\n\n${messageBody(mail)}`,
    });
    return;
  }

  const production = env.NODE_ENV === "production";
  const logMode = envValue(env, "IDENTITY_MAIL_MODE") === "log";

  if (production && !logMode) {
    console.warn(`[identity] no mail transport configured; ${mail.subject} was not delivered`);
    return;
  }

  console.info(`[identity] ${mail.subject} for ${mail.to}: ${mail.url}`);
}
