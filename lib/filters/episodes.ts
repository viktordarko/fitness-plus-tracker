/** Same limit as `exclude_eps` in the workout filter. */
const MAX_EPISODES = 500;

export type EpisodeList = { episodes: number[]; error: null } | { episodes: null; error: string };

const refused = (error: string): EpisodeList => ({ episodes: null, error });

/** "104, 150-152 296" -> [104, 150, 151, 152, 296]. Takes en dashes too: lists pasted from Stats use them. */
export function parseEpisodeList(text: string): EpisodeList {
  const out = new Set<number>();
  const parts = text
    .replace(/\s*[-–—]\s*/g, "-")
    .split(/[\s,;]+/)
    .filter(Boolean);
  for (const part of parts) {
    const range = /^(\d{1,6})(?:-(\d{1,6}))?$/.exec(part);
    const from = Number(range?.[1]);
    const to = Number(range?.[2] ?? from);
    if (!range || to < from) return refused("Use episode numbers and ranges, like 104, 154, 290-296.");
    for (let ep = from; ep <= to; ep++) {
      out.add(ep);
      if (out.size > MAX_EPISODES)
        return refused(`That's more than ${MAX_EPISODES} episodes. List fewer, and split the change in two if needed.`);
    }
  }
  return { episodes: [...out].sort((a, b) => a - b), error: null };
}

/** [104, 150, 151, 152] -> "104, 150–152". */
export function formatEpisodeList(episodes: readonly number[]): string {
  const ranges: Array<[number, number]> = [];
  for (const ep of [...episodes].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && ep <= last[1] + 1) last[1] = ep;
    else ranges.push([ep, ep]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(", ");
}
