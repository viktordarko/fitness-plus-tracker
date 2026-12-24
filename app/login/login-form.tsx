"use client";

import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { attempt } from "@/lib/attempt";
import { formText } from "@/lib/form-data";
import { forgetLists } from "@/lib/workout-lists";
import { login, type LoginState } from "./actions";

/** Keeps the step and the typed email when the connection drops. */
async function submitLogin(previous: LoginState, formData: FormData): Promise<LoginState> {
  const result = await attempt(async () => ({ ok: true as const, state: await login(previous, formData) }));
  if (result.ok) return result.state;
  return { ...previous, email: formText(formData, "email"), error: result.error };
}

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(submitLogin, { step: "email" } as LoginState);
  const [code, setCode] = useState("");
  useEffect(() => forgetLists(), []);

  if (state.step === "email") {
    return (
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="intent" value="send" />
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            defaultValue={state.email}
            autoFocus
          />
        </div>
        {state.error && (
          <p role="alert" className="text-[0.84375rem] leading-snug text-destructive">
            {state.error}
          </p>
        )}
        <Button type="submit" disabled={pending} size="lg">
          {pending ? "Sending…" : "Email me a code"}
        </Button>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="intent" value="verify" />
      <input type="hidden" name="email" value={state.email} />
      <input type="hidden" name="next" value={next ?? ""} />
      <input type="hidden" name="code" value={code} />
      <p className="text-[0.84375rem] leading-snug text-muted-foreground">
        If <span className="font-semibold break-all text-foreground">{state.email}</span> has access, a 6-digit code is
        on its way. No email after a few minutes? Check spam, or ask whoever invited you.
      </p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="code">Code</Label>
        <InputOTP
          id="code"
          maxLength={6}
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern={REGEXP_ONLY_DIGITS}
          autoFocus
          containerClassName="w-full"
        >
          <InputOTPGroup className="w-full gap-1.5">
            {Array.from({ length: 6 }, (_, i) => (
              <InputOTPSlot key={i} index={i} className="w-auto min-w-0 flex-1" />
            ))}
          </InputOTPGroup>
        </InputOTP>
      </div>
      {state.error && (
        <p role="alert" className="text-[0.84375rem] leading-snug text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending || code.length !== 6} size="lg">
        {pending ? "Checking…" : "Sign in"}
      </Button>
      <Button type="button" variant="ghost" onClick={() => window.location.reload()}>
        Use a different email
      </Button>
    </form>
  );
}
