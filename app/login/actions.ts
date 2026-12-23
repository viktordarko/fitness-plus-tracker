"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isAuthOutage } from "@/lib/auth-outage";
import { formText } from "@/lib/form-data";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

export type LoginState =
  | { step: "email"; error?: string; email?: string }
  | { step: "code"; email: string; error?: string };

const emailSchema = z.email().max(254);
const codeSchema = z.string().regex(/^\d{6}$/);

/** Handles both steps; the email travels in the form. */
export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  const typedEmail = formText(formData, "email");
  const parsedEmail = emailSchema.safeParse(typedEmail.trim().toLowerCase());
  if (!parsedEmail.success) return { step: "email", email: typedEmail, error: "Enter a valid email address." };
  const email = parsedEmail.data;
  const supabase = await createClient();

  if (formData.get("intent") === "send") {
    // Every outcome shows the same code step, so the form never reveals who is a member.
    // The Auth API itself still can: Auth CAPTCHA slows probing.
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    // Logged because the screen hides it. otp_disabled only means an unknown address.
    if (error && error.code !== "otp_disabled") console.error("signInWithOtp failed", error.status, error.code);
    return { step: "code", email };
  }

  const code = codeSchema.safeParse(formText(formData, "code").replace(/\s/g, ""));
  if (!code.success) return { step: "code", email, error: "Enter the 6-digit code from the email." };
  const { error } = await supabase.auth.verifyOtp({ email, token: code.data, type: "email" });
  if (isAuthOutage(error))
    return { step: "code", email, error: "Couldn't check the code just now. Try again in a moment." };
  if (error) return { step: "code", email, error: "That code is wrong or expired. Request a new one." };
  const next = formData.get("next");
  redirect(safeNext(typeof next === "string" ? next : null));
}

export async function signOut() {
  const supabase = await createClient();
  // "local" (this device only) clears the session cookie even when Supabase can't be reached.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
