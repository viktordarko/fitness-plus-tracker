/**
 * The workout lists as far as they were loaded, so that Back shows the same rows at the same place. React state isn't
 * enough: a write clears the pages Next.js kept, and going back then shows the list's Suspense fallback first.
 * In this tab's memory only. Never write to it while rendering: on the server, all visitors share it.
 */

import { useSyncExternalStore } from "react";
import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import type { WorkoutFacts } from "@/lib/workout-facts";

export interface DoneState {
  done: boolean;
  /** YYYY-MM-DD, or null when not done or done on an unknown day. */
  doneOn: string | null;
}

export interface ListedWorkout {
  id: string;
  title: string;
  artworkUrl: string | null;
  facts: WorkoutFacts;
  state: DoneState;
}

export interface WorkoutPage {
  rows: ListedWorkout[];
  /** The cursor of the page that follows; null on the last one. */
  next: string | null;
}

export interface ListInfo {
  /** The page's query string, which identifies the list. */
  search: string;
  /** Null for visitors. */
  viewerId: string | null;
  status: WorkoutFilter["status"];
  /** Slugs of the hidden modalities that the rows leave out, joined by commas. */
  hidden: string;
}

interface LoadedList extends WorkoutPage, ListInfo {
  /** The first page that the server rendered last. */
  first: WorkoutPage;
  /** Something changed that the rows don't show: the list starts over with the server's next render. */
  outdated: boolean;
}

// The order of search_workouts (50_queries.sql).
const sortDate = (w: ListedWorkout) => w.facts.releaseDate ?? "0001-01-01";
const isOlder = (a: ListedWorkout, b: ListedWorkout) =>
  sortDate(a) === sortDate(b) ? a.id < b.id : sortDate(a) < sortDate(b);

/** `fresh` replaces the rows it repeats. */
function withRows(rows: ListedWorkout[], fresh: ListedWorkout[]): ListedWorkout[] {
  const ids = new Set(fresh.map((w) => w.id));
  return [...rows.filter((w) => !ids.has(w.id)), ...fresh].sort((a, b) => (isOlder(a, b) ? 1 : -1));
}

/** False for a row that a tick took out of the list. The list keeps it, unseen, for an Undo. */
export const isListed = (w: ListedWorkout, status: ListInfo["status"]) =>
  !status || w.state.done === (status === "done");

/**
 * A fresh first page, then the rows loaded earlier that follow it. A tick can move the end of the first page (with a
 * status filter), so rows are matched by position and not by page.
 */
export function mergePages(first: WorkoutPage, loaded: WorkoutPage, status: ListInfo["status"]): WorkoutPage {
  const last = first.next === null ? undefined : first.rows.at(-1);
  const older = loaded.rows.filter((w) => last && isOlder(w, last) && isListed(w, status));
  const unseen = loaded.rows.filter((w) => !isListed(w, status));
  return { rows: withRows([...older, ...unseen], first.rows), next: older.length ? loaded.next : first.next };
}

/** What to show for `first`, given what this history entry had loaded. */
export function shownPage(
  first: WorkoutPage,
  { viewerId, hidden }: Pick<ListInfo, "viewerId" | "hidden">,
  loaded: LoadedList | undefined,
): WorkoutPage {
  // Another device or tab can change what is hidden.
  if (!loaded || loaded.viewerId !== viewerId || loaded.hidden !== hidden) return first;
  if (loaded.first === first) return loaded;
  return loaded.outdated ? first : mergePages(first, loaded, loaded.status);
}

const MAX_LISTS = 10;

let lists: ReadonlyMap<string, LoadedList> = new Map();
let changes = 0;
const ticks: Array<{ id: string; state: DoneState }> = [];
const listeners = new Set<() => void>();

function save(next: ReadonlyMap<string, LoadedList>) {
  lists = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Per history entry, Back continues a list and a link starts it over. Safari before 26.2 has no Navigation API: there,
 * a link continues it too.
 */
const historyEntry = () => globalThis.navigation?.currentEntry?.key;

/** Names the list in the current history entry. A link's new entry only exists once its page is on screen. */
export const listKey = (search: string) => `${historyEntry()} ${search}`;

export const loadedList = (key: string): LoadedList | undefined => lists.get(key);

export function useLoadedList(key: string): LoadedList | undefined {
  return useSyncExternalStore(
    subscribe,
    () => loadedList(key),
    () => undefined,
  );
}

/** Returns the list's key. `first` is the page that the server rendered last. */
export function keepList(info: ListInfo, first: WorkoutPage): string {
  const key = listKey(info.search);
  const loaded = lists.get(key);
  const others = [...lists].filter(([k]) => k !== key).slice(1 - MAX_LISTS);
  const kept = {
    ...shownPage(first, info, loaded),
    ...info,
    first,
    outdated: loaded?.first === first && loaded.outdated,
  };
  save(new Map([...others, [key, kept]]));
  return key;
}

/**
 * Call it before asking for the page after `after`: what it returns adds the answer to the list that asked. It drops an
 * answer from before a change, so the list may ask again; false means that it must not, because there is no such list.
 */
export function startOlder(key: string, after: string): (page: WorkoutPage) => boolean {
  const changesBefore = changes;
  const ticksBefore = ticks.length;
  return (page) => {
    const loaded = lists.get(key);
    if (!loaded) return false;
    if (loaded.next !== after || changes !== changesBefore) return true;
    // The server may have read the page before these ticks.
    const ticked = new Map(ticks.slice(ticksBefore).map(({ id, state }) => [id, state]));
    const fresh = page.rows.map((w) => ({ ...w, state: ticked.get(w.id) ?? w.state }));
    save(new Map(lists).set(key, { ...loaded, rows: withRows(loaded.rows, fresh), next: page.next }));
    return true;
  };
}

/** The server renders only a list's first page again after a tick. */
export function rememberDone(id: string, state: DoneState) {
  ticks.push({ id, state });
  const next = new Map(lists);
  for (const [key, list] of lists) {
    if (list.rows.some((w) => w.id === id))
      next.set(key, { ...list, rows: list.rows.map((w) => (w.id === id ? { ...w, state } : w)) });
    // It belongs in this list now, at an unknown place.
    else if (list.status && state.done === (list.status === "done")) next.set(key, { ...list, outdated: true });
  }
  save(next);
}

/** After a change to many workouts or to the catalog, and when somebody else may sign in. */
export function forgetLists() {
  changes++;
  save(new Map([...lists].map(([key, list]) => [key, { ...list, outdated: true }])));
}

/** For an action that would need forgetLists(). A failed one changed nothing, unless only its answer got lost. */
export function forgetListsAfter(result: { ok: boolean; code?: string }) {
  if (result.ok || result.code === "unreachable") forgetLists();
}
