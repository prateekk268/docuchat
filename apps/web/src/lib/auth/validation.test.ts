import { describe, expect, it } from "vitest";

import { validateCredentials } from "./validation";

describe("validateCredentials", () => {
  it("accepts valid sign-up details and normalises the email", () => {
    const result = validateCredentials("signup", {
      email: "  Ana@Example.COM ",
      password: "correct-horse",
    });
    expect(result).toEqual({
      ok: true,
      data: { email: "ana@example.com", password: "correct-horse" },
    });
  });

  it("rejects an invalid email", () => {
    const result = validateCredentials("login", { email: "not-an-email", password: "x" });
    expect(result).toEqual({ ok: false, errors: { email: "Enter a valid email address." } });
  });

  it("rejects a missing email", () => {
    const result = validateCredentials("login", { email: null, password: "x" });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.email).toBeTruthy();
  });

  it("requires at least 8 characters to sign up", () => {
    const result = validateCredentials("signup", { email: "a@b.co", password: "short" });
    expect(result).toEqual({ ok: false, errors: { password: "Use at least 8 characters." } });
  });

  it("rejects sign-up passwords longer than 72 characters", () => {
    const result = validateCredentials("signup", { email: "a@b.co", password: "x".repeat(73) });
    expect(result).toEqual({ ok: false, errors: { password: "Use 72 characters or fewer." } });
  });

  it("only requires a non-empty password to log in", () => {
    expect(validateCredentials("login", { email: "a@b.co", password: "short" }).ok).toBe(true);
    expect(validateCredentials("login", { email: "a@b.co", password: "" })).toEqual({
      ok: false,
      errors: { password: "Enter your password." },
    });
  });

  it("does not trim passwords", () => {
    const result = validateCredentials("signup", { email: "a@b.co", password: "  spaces  " });
    expect(result.ok && result.data.password).toBe("  spaces  ");
  });
});
