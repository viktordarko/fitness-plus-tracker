import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListedWorkout, ListInfo, WorkoutPage } from "@/lib/workout-lists";

type Lists = typeof import("@/lib/workout-lists");

/** Rows that share a date sort by id, descending. */
function row(id: string, releaseDate: string | null, done = false): ListedWorkout {
  return {
    id,
    title: id,
    artworkUrl: null,
    facts: {
      modality: { slug: "yoga", name: "Yoga" },
      person: null,
      weekly: true,
      releaseDate,
      episode: null,
      durationMin: 20,
      music: null,
    },
    state: { done, doneOn: null },
  };
}

const page = (rows: ListedWorkout[], next: string | null): WorkoutPage => ({ rows, next });
const ids = (list: WorkoutPage | undefined) => list?.rows.map((w) => w.id);

const [w6, w5, w4, w3, w2, w1] = [
  row("06", "2026-12-14"),
  row("05", "2026-12-14"),
  row("04", "2026-12-07"),
  row("03", "2026-12-07"),
  row("02", "2026-11-30"),
  row("01", null),
] as const;

let lists: Lists;
let entry: string;

beforeEach(async () => {
  vi.resetModules();
  lists = await import("@/lib/workout-lists");
  entry = "one";
  vi.stubGlobal("navigation", {
    get currentEntry() {
      return { key: entry };
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("mergePages", () => {
  it("puts the rows loaded earlier after a fresh first page", () => {
    const merged = lists.mergePages(page([w6, w5], "05"), page([w6, w5, w4, w3], "03"), undefined);
    expect(ids(merged)).toEqual(["06", "05", "04", "03"]);
    expect(merged.next).toBe("03");
  });

  it("shows a row once when the first page grew over it", () => {
    // Status "not done": 06 was ticked, so 04 moved up.
    const merged = lists.mergePages(page([w5, w4], "04"), page([w6, w5, w4, w3], "03"), undefined);
    expect(ids(merged)).toEqual(["05", "04", "03"]);
  });

  it("keeps a row that a new one pushed off the first page", () => {
    const merged = lists.mergePages(page([w6, w5], "05"), page([w5, w4, w3], "03"), undefined);
    expect(ids(merged)).toEqual(["06", "05", "04", "03"]);
  });

  it("sorts workouts without a release date last", () => {
    expect(ids(lists.mergePages(page([w2], "02"), page([w2, w1], null), undefined))).toEqual(["02", "01"]);
    expect(ids(lists.mergePages(page([w1], "01"), page([w2, w1], null), undefined))).toEqual(["01"]);
  });

  it("drops the earlier rows when the first page is now the whole list", () => {
    const first = page([w6, w5], null);
    expect(lists.mergePages(first, page([w6, w5, w4], "04"), undefined)).toEqual(first);
    expect(lists.mergePages(page([], null), page([w6], "06"), undefined).rows).toEqual([]);
  });

  it("keeps the rows that a tick took out, in their place, without counting on them for the next page", () => {
    const [done6, done4] = [row("06", "2026-12-14", true), row("04", "2026-12-07", true)];
    const merged = lists.mergePages(page([w5], "05"), page([done6, w5, done4], null), "not_done");
    expect(ids(merged)).toEqual(["06", "05", "04"]);
    expect(merged.rows.filter((w) => lists.isListed(w, "not_done"))).toEqual([w5]);
    expect(merged.next).toBe("05");
  });
});

describe("the loaded lists", () => {
  const info = { search: "", viewerId: "me", status: undefined, hidden: "" };
  const kept = (first: WorkoutPage, over: Partial<ListInfo> = {}) => {
    return lists.loadedList(lists.keepList({ ...info, ...over }, first));
  };
  const current = (search = "") => lists.loadedList(lists.listKey(search));
  const older = (after: string, rows: ListedWorkout[], next: string | null, search = "") =>
    lists.startOlder(lists.listKey(search), after)(page(rows, next));

  it("continue on Back and start over from a link, each in its own history entry", () => {
    kept(page([w6, w5], "05"));
    older("05", [w4, w3], "03");
    expect(ids(kept(page([w6, w5], "05")))).toEqual(["06", "05", "04", "03"]);
    entry = "two";
    expect(ids(kept(page([w6, w5], "05")))).toEqual(["06", "05"]);
    entry = "one";
    expect(ids(kept(page([w6, w5], "05")))).toEqual(["06", "05", "04", "03"]);
  });

  it("start over for another viewer", () => {
    kept(page([w6, w5], "05"));
    older("05", [w4], null);
    expect(ids(kept(page([w6, w5], "05"), { viewerId: "you" }))).toEqual(["06", "05"]);
  });

  it("start over when other modalities are hidden", () => {
    kept(page([w6, w5], "05"));
    older("05", [w4], null);
    expect(ids(kept(page([w6, w5], "05"), { hidden: "dance" }))).toEqual(["06", "05"]);
  });

  it("take each page once, for the entry that asked", () => {
    kept(page([w6, w5], "05"));
    const add = lists.startOlder(lists.listKey(""), "05");
    entry = "two";
    kept(page([w6, w5], "05"));
    add(page([w5, w4], "04"));
    add(page([w5, w4], "04"));
    expect(ids(current())).toEqual(["06", "05"]);
    entry = "one";
    expect(ids(current())).toEqual(["06", "05", "04"]);
  });

  it("learn about a tick, and only the changed row gets a new state object", () => {
    kept(page([w6, w5], "05"));
    kept(page([w6, w5], "05"), { search: "modality=yoga" });
    const before = current();
    lists.rememberDone("05", { done: true, doneOn: "2026-12-20" });
    for (const search of ["", "modality=yoga"])
      expect(current(search)?.rows[1]?.state).toEqual({ done: true, doneOn: "2026-12-20" });
    expect(current()?.rows[0]).toBe(before?.rows[0]);
  });

  const done = { status: "done", search: "status=done" } as const;
  const listed = () => ids(current(done.search))?.filter((_, i) => current(done.search)!.rows[i]!.state.done);
  const [d6, d5, d4, d3] = ["06", "05", "04", "03"].map((id) =>
    row(id, id > "04" ? "2026-12-14" : "2026-12-07", true),
  ) as [ListedWorkout, ListedWorkout, ListedWorkout, ListedWorkout];

  it.each(["with", "without"])(
    "start over when a tick adds a workout at an unknown place, %s Navigation API",
    (api) => {
      if (api === "without") vi.stubGlobal("navigation", undefined);
      kept(page([d6, d5], "05"), done);
      older("05", [d3], null, done.search);
      lists.rememberDone("04", { done: true, doneOn: null });
      expect(current(done.search)?.outdated).toBe(true);
      expect(ids(kept(page([d6, d5], "05"), done))).toEqual(["06", "05"]);
      expect(current(done.search)?.outdated).toBe(false);
    },
  );

  it("get rows back from an Undo, in any order and from any page", () => {
    kept(page([d6, d5], "05"), done);
    older("05", [d4, d3], null, done.search);
    const untick = { done: false, doneOn: null };
    const tick = { done: true, doneOn: null };
    lists.rememberDone("06", untick);
    kept(page([d5, d4], "04"), done);
    lists.rememberDone("05", untick);
    kept(page([d4, d3], null), done);
    expect(listed()).toEqual(["04", "03"]);
    entry = "two";
    lists.rememberDone("05", tick);
    entry = "one";
    expect(listed()).toEqual(["05", "04", "03"]);
    lists.rememberDone("06", tick);
    expect(listed()).toEqual(["06", "05", "04", "03"]);
    expect(current(done.search)?.outdated).toBe(false);
  });

  it("don't ask twice for the same page when it adds nothing", () => {
    kept(page([d6, d5], "05"), done);
    older("05", [d4], null, done.search);
    lists.rememberDone("04", { done: false, doneOn: null });
    const first = page([d6, d5], "05");
    expect(kept(first, done)?.next).toBe("05");
    older("05", [], null, done.search);
    expect(lists.shownPage(first, info, current(done.search)).next).toBeNull();
  });

  it("know about a tick that the server's answer is too old for", () => {
    kept(page([w6, w5], "05"));
    const add = lists.startOlder(lists.listKey(""), "05");
    lists.rememberDone("04", { done: true, doneOn: null });
    add(page([w4, w3], "03"));
    expect(current()?.rows.map((w) => w.state.done)).toEqual([false, false, true, false]);
    expect(current()?.rows[3]?.state).toBe(w3.state);
  });

  it("say whether to ask again after an answer that wasn't added", () => {
    kept(page([w6, w5], "05"));
    const add = lists.startOlder(lists.listKey(""), "05");
    lists.forgetLists();
    expect(add(page([w4], null))).toBe(true);
    expect(current()?.next).toBe("05");
    expect(lists.startOlder("no such list", "05")(page([w4], null))).toBe(false);
  });

  it("start over after an action only when it may have changed something", () => {
    kept(page([w6, w5], "05"));
    lists.forgetListsAfter({ ok: false });
    lists.forgetListsAfter({ ok: false, code: "stale_preview" });
    expect(current()?.outdated).toBe(false);
    lists.forgetListsAfter({ ok: false, code: "unreachable" });
    expect(current()?.outdated).toBe(true);
  });

  it("start over with the first page rendered after a bulk change, and keep their rows until then", () => {
    const before = page([w6, w3], "03");
    kept(before);
    older("03", [w2], "02");
    const late = lists.startOlder(lists.listKey(""), "02");
    lists.forgetLists();
    expect(ids(kept(before))).toEqual(["06", "03", "02"]);
    late(page([w1], null));
    expect(ids(current())).toEqual(["06", "03", "02"]);
    // 05 and 04 are back: continuing would skip 04.
    const after = page([w6, w5], "05");
    expect(lists.shownPage(after, info, current())).toBe(after);
    expect(ids(kept(after))).toEqual(["06", "05"]);
    older("05", [w4, w3], "03");
    expect(ids(kept(page([w6, w5], "05")))).toEqual(["06", "05", "04", "03"]);
  });

  it("are limited to the last ten", () => {
    for (let i = 0; i < 12; i++) kept(page([w6], null), { search: `q=${i}` });
    expect(current("q=1")).toBeUndefined();
    expect(current("q=2")).toBeDefined();
  });
});
