import { afterEach, describe, expect, it, vi } from "vitest";

import { sendIdentityMail, smtpSettings } from "./mail";

describe("smtpSettings", () => {
  it("is absent when no host is configured, so the adapter logs instead", () => {
    expect(smtpSettings({})).toBeNull();
    expect(smtpSettings({ SMTP_HOST: "   " })).toBeNull();
  });

  it("reads a local mail catcher and needs no account for it", () => {
    expect(
      smtpSettings({ SMTP_HOST: "127.0.0.1", SMTP_PORT: "2500", SMTP_FROM: "v2@localhost" }),
    ).toEqual({ host: "127.0.0.1", port: 2500, from: "v2@localhost" });
  });

  it("defaults the port and sender", () => {
    expect(smtpSettings({ SMTP_HOST: "smtp.example.com" })).toEqual({
      host: "smtp.example.com",
      port: 587,
      from: "Agentic Whiteboard <no-reply@localhost>",
    });
  });

  it("sends credentials only when a username is set", () => {
    expect(
      smtpSettings({ SMTP_HOST: "smtp.example.com", SMTP_USER: "mailer", SMTP_PASS: "secret" }),
    ).toMatchObject({ auth: { user: "mailer", pass: "secret" } });
    expect(smtpSettings({ SMTP_HOST: "smtp.example.com", SMTP_PASS: "secret" })).not.toHaveProperty(
      "auth",
    );
  });

  it("refuses a port that is not a TCP port", () => {
    expect(() => smtpSettings({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "tls" })).toThrow(
      /SMTP_PORT/,
    );
    expect(() => smtpSettings({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "70000" })).toThrow(
      /SMTP_PORT/,
    );
  });
});

describe("sendIdentityMail without SMTP", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("prints the link outside a deployment", async () => {
    vi.stubEnv("SMTP_HOST", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await sendIdentityMail({
      to: "ada@example.com",
      subject: "Verify your email address",
      url: "http://localhost:3000/api/auth/verify-email?token=one",
    });

    expect(info).toHaveBeenCalledWith(
      expect.stringContaining("http://localhost:3000/api/auth/verify-email?token=one"),
    );
  });
});
