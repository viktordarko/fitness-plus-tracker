import { useRef, useState } from "react";

/**
 * A change held on screen until the server's copy arrives. Not useOptimistic: its transition holds back every later
 * one, links and filters included, until the action answers.
 */
export interface Held<V> {
  /** Waiting for an answer. */
  sending: { id: number; value: V } | null;
  /** The last confirmed change, kept until the next server render. */
  saved: { value: V } | null;
}

export const nothingHeld: Held<never> = { sending: null, saved: null };

export function shownValue<V>(held: Held<V>, serverValue: V): V {
  return (held.sending ?? held.saved ?? { value: serverValue }).value;
}

/** An answer only ends its own change: a newer one keeps showing. */
const without = <V>(held: Held<V>, id: number) => (held.sending?.id === id ? null : held.sending);

export function holdSending<V>(held: Held<V>, id: number, value: V): Held<V> {
  return { ...held, sending: { id, value } };
}

export function holdSaved<V>(held: Held<V>, id: number, value: V): Held<V> {
  return { sending: without(held, id), saved: { value } };
}

export function holdFailed<V>(held: Held<V>, id: number): Held<V> {
  return { ...held, sending: without(held, id) };
}

/** A new server render knows every confirmed change, but not the one still being sent. */
export function holdServerRender<V>(held: Held<V>): Held<V> {
  return held.saved ? { ...held, saved: null } : held;
}

/**
 * @param serverRender an object made by a Server Component, or kept in lib/workout-lists.ts, never one made while a
 *   Client Component renders: its identity tells fresh data that repeats an old value from a plain re-render.
 */
export function useHeldValue<V>(serverValue: V, serverRender: object) {
  const [held, setHeld] = useState<Held<V>>(nothingHeld);
  const [seen, setSeen] = useState(serverRender);
  const lastId = useRef(0);
  if (seen !== serverRender) {
    setSeen(serverRender);
    setHeld(holdServerRender);
  }

  /** Shows `value` at once; `failed` goes back to what was there before. */
  function hold(value: V) {
    const id = ++lastId.current;
    setHeld((h) => holdSending(h, id, value));
    return {
      saved: (answer: V) => setHeld((h) => holdSaved(h, id, answer)),
      failed: () => setHeld((h) => holdFailed(h, id)),
    };
  }

  return { value: shownValue(held, serverValue), pending: held.sending !== null, hold };
}
