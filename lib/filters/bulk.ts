import { z } from "zod";
import { workoutFilterSchema } from "./workout-filter";

/** The list filter minus view-only keys: status, difficulty, thumb and q never define a bulk target. */
export const bulkCriteriaSchema = workoutFilterSchema.pick({
  modality: true,
  people: true,
  durations: true,
  music: true,
  tags: true,
  release_kind: true,
  released_from: true,
  released_to: true,
  ep_from: true,
  ep_to: true,
  exclude_eps: true,
  exclude_ids: true,
  program: true,
});

export type BulkCriteria = z.infer<typeof bulkCriteriaSchema>;

export const bulkSchema = z.object({
  criteria: bulkCriteriaSchema,
  op: z.enum(["mark_done", "mark_undone"]),
  doneOn: z.iso.date().nullable().optional(),
});

export const applyBulkSchema = bulkSchema.extend({
  clientKey: z.uuid(),
  expectedChangeCount: z.number().int().min(0),
});

export interface BulkPreview {
  matching: number;
  to_change: number;
  already: number;
  people_count: number;
  by_person: Array<{
    person: string | null;
    matching: number;
    to_change: number;
    ep_min: number | null;
    ep_max: number | null;
    date_min: string | null;
    date_max: string | null;
  }>;
}
