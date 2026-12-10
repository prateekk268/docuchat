import { z } from "zod";

export type AuthMode = "login" | "signup";

export const PASSWORD_MIN_LENGTH = 8;
// bcrypt, which Supabase uses, ignores everything after 72 bytes.
export const PASSWORD_MAX_LENGTH = 72;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address."));

const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
});

const signupSchema = z.object({
  email,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
    .max(PASSWORD_MAX_LENGTH, `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`),
});

export type Credentials = { email: string; password: string };
export type FieldErrors = Partial<Record<keyof Credentials, string>>;

export type ValidationResult =
  | { ok: true; data: Credentials }
  | { ok: false; errors: FieldErrors };

/**
 * Validates the two sign-in fields. Signing up enforces the password length
 * rules; logging in only checks the password is present, so users created
 * under older rules can still log in.
 */
export function validateCredentials(mode: AuthMode, input: unknown): ValidationResult {
  const schema = mode === "signup" ? signupSchema : loginSchema;
  const result = schema.safeParse(input);
  if (result.success) {
    return { ok: true, data: result.data };
  }

  const { fieldErrors } = z.flattenError(result.error);
  const errors: FieldErrors = {};
  if (fieldErrors.email?.[0]) errors.email = fieldErrors.email[0];
  if (fieldErrors.password?.[0]) errors.password = fieldErrors.password[0];
  return { ok: false, errors };
}
