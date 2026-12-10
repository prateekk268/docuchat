import { describe, expect, it } from "vitest";

import { authErrorMessage } from "./errors";

describe("authErrorMessage", () => {
  it("gives one message for wrong email or password, so it doesn't reveal which accounts exist", () => {
    expect(authErrorMessage({ code: "invalid_credentials", status: 400 })).toBe(
      "Email or password is incorrect.",
    );
  });

  it("points existing users to log in", () => {
    expect(authErrorMessage({ code: "user_already_exists", status: 422 })).toMatch(/Log in instead/);
    expect(authErrorMessage({ code: "email_exists", status: 422 })).toMatch(/Log in instead/);
  });

  it("explains unconfirmed emails", () => {
    expect(authErrorMessage({ code: "email_not_confirmed" })).toMatch(/Confirm your email/);
  });

  it("handles rate limits by code or by status", () => {
    expect(authErrorMessage({ code: "over_request_rate_limit" })).toMatch(/Too many attempts/);
    expect(authErrorMessage({ status: 429 })).toMatch(/Too many attempts/);
  });

  it("handles network failures", () => {
    expect(authErrorMessage({ name: "AuthRetryableFetchError" })).toMatch(/Couldn't reach/);
    expect(authErrorMessage({ status: 0 })).toMatch(/Couldn't reach/);
  });

  it("falls back to a generic message for anything else", () => {
    expect(authErrorMessage({ code: "something_new", status: 500 })).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
