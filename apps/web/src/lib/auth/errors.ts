/** The parts of a Supabase AuthError we use. Kept structural so it is easy to test. */
export type AuthErrorLike = {
  code?: string | undefined;
  status?: number | undefined;
  name?: string | undefined;
};

/**
 * Turns a Supabase auth error into a message a person can act on.
 * Never shows raw server messages, which can be technical or leak details.
 */
export function authErrorMessage(error: AuthErrorLike): string {
  switch (error.code) {
    case "invalid_credentials":
      return "Email or password is incorrect.";
    case "user_already_exists":
    case "email_exists":
      return "An account with this email already exists. Log in instead.";
    case "email_not_confirmed":
      return "Confirm your email first. Check your inbox for the link we sent.";
    case "weak_password":
      return "That password is too easy to guess. Choose a stronger one.";
    case "email_address_invalid":
      return "Enter a valid email address.";
    case "signup_disabled":
    case "email_provider_disabled":
      return "Sign-ups are turned off right now.";
    case "over_email_send_rate_limit":
      return "We can't send another confirmation email right now. Try again in a few minutes.";
    case "over_request_rate_limit":
      return "Too many attempts. Wait a minute and try again.";
  }

  if (error.status === 429) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (error.name === "AuthRetryableFetchError" || error.status === 0) {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  return "Something went wrong. Please try again.";
}
