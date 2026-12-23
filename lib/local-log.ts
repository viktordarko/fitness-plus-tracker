import { useSyncExternalStore } from "react";
import type { WorkoutFacts } from "@/lib/workout-facts";

/** What signed-out visitors tick, rate and write. It lives in this browser's localStorage and is never sent anywhere. */

export type Difficulty = "easy" | "medium" | "hard";
export type Thumb = -1 | 1;

export interface LocalState {
  done: boolean;
  doneOn: string | null;
  difficulty: Difficulty | null;
  thumb: Thumb | null;
  note: string;
}

export type LocalEntry = LocalState & { facts: WorkoutFacts };

/** By workout id. */
export type LocalLog = Readonly<Record<string, LocalEntry>>;

const STORAGE_KEY = "fitness-log:v1";
const EMPTY_LOG: LocalLog = {};
const EMPTY_STATE: LocalState = { done: false, doneOn: null, difficulty: null, thumb: null, note: "" };

export function parseLocalLog(json: string | null): LocalLog {
  try {
    const value: unknown = JSON.parse(json ?? "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) return EMPTY_LOG;
    // One malformed entry would break Stats on every visit.
    return Object.fromEntries(Object.entries(value as LocalLog).filter(([, entry]) => entry?.facts?.modality));
  } catch {
    return EMPTY_LOG;
  }
}

/** The log with one entry changed, or dropped once nothing is left in it. */
export function withEntry(log: LocalLog, id: string, facts: WorkoutFacts, change: Partial<LocalState>): LocalLog {
  const { [id]: before, ...others } = log;
  const entry = { ...EMPTY_STATE, ...before, ...change, facts };
  const isEmpty = !entry.done && !entry.difficulty && !entry.thumb && !entry.note;
  return isEmpty ? others : { ...others, [id]: entry };
}

let current: LocalLog | null = null;
const listeners = new Set<() => void>();

function readLog(): LocalLog {
  if (!current) {
    let json: string | null = null;
    try {
      json = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      // Storage is blocked: start empty.
    }
    current = parseLocalLog(json);
  }
  return current;
}

const notify = () => listeners.forEach((listener) => listener());

/** Another tab changed the log. */
function onStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  current = null;
  notify();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    // Other tabs may have changed the log while nothing here was listening.
    current = null;
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** False when the browser refuses to store it; nothing changes then. */
export function saveLocal(id: string, facts: WorkoutFacts, change: Partial<LocalState>): boolean {
  // Start from what is stored, or this would overwrite a change another tab has just made.
  current = null;
  const next = withEntry(readLog(), id, facts, change);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  current = next;
  notify();
  return true;
}

export const NOT_STORED = "That wasn't saved: this browser's storage for the site is full or blocked.";

/** Empty on the server and while hydrating. */
export function useLocalLog(): LocalLog {
  return useSyncExternalStore(subscribe, readLog, () => EMPTY_LOG);
}

export function useLocalState(id: string): LocalState {
  return useSyncExternalStore(
    subscribe,
    () => readLog()[id] ?? EMPTY_STATE,
    () => EMPTY_STATE,
  );
}
