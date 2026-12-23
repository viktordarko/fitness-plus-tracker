import { unstable_rethrow } from "next/navigation";

export interface AttemptFailure {
  ok: false;
  error: string;
  /** No answer came back, so whether the change was saved is unknown. */
  code: "unreachable";
}

/** Turns a dropped connection into a normal failure: inside a transition, it would show the error screen. */
export async function attempt<T extends { ok: boolean }>(call: () => Promise<T>): Promise<T | AttemptFailure> {
  try {
    return await call();
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return {
      ok: false,
      error: "Couldn't reach the server. Check your connection and try again.",
      code: "unreachable",
    };
  }
}
