"use client";

import { XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminResult } from "@/lib/admin/action";
import { attempt } from "@/lib/attempt";
import { formText } from "@/lib/form-data";
import type { TagKind } from "@/lib/sync/types";
import { forgetListsAfter } from "@/lib/workout-lists";
import { chipRemoveButton, inlineCode, rowMeta, rowTitle } from "../admin-ui";
import { addAlias, deleteUnusedTag, mergeTag, removeAlias, renameTag } from "./actions";

export interface TagRowData {
  id: string;
  slug: string;
  label: string;
  uses: number;
  aliases: string[];
}

function searchNote(updated: number | null) {
  if (updated === null) return " · search text will catch up at the next sync";
  return updated ? ` · search updated on ${updated} workouts` : "";
}

export function TagRow({ kind, tag, datalistId }: { kind: TagKind; tag: TagRowData; datalistId: string }) {
  const [editing, setEditing] = useState(false);
  const [confirmMerge, setConfirmMerge] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Not a transition: React would hold back every link until the answer.
  async function run<T>(action: () => Promise<AdminResult<T>>, success: (data: T) => string, after?: () => void) {
    setPending(true);
    const result = await attempt(action);
    forgetListsAfter(result);
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(success(result.data));
    after?.();
  }

  function onRename(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = formText(new FormData(event.currentTarget), "label");
    if (label.trim() === tag.label) return;
    void run(
      () => renameTag({ id: tag.id, label }),
      (d) => `Renamed${searchNote(d.searchUpdated)}`,
    );
  }

  function onMerge(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const intoLabel = formText(new FormData(event.currentTarget), "into").trim();
    if (!intoLabel) return;
    // Merging deletes this tag, so confirm first.
    if (confirmMerge !== intoLabel) {
      setConfirmMerge(intoLabel);
      return;
    }
    void run(
      () => mergeTag({ fromId: tag.id, intoLabel }),
      (d) => `Merged into ${d.into} (${d.moved} workout links moved)${searchNote(d.searchUpdated)}`,
      () => setConfirmMerge(null),
    );
  }

  function onAddAlias(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = formText(new FormData(form), "alias");
    void run(
      () => addAlias({ tagId: tag.id, value }),
      () => "Alias added",
      () => form.reset(),
    );
  }

  return (
    <li className="flex flex-col gap-4 py-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`truncate ${rowTitle}`}>{tag.label}</span>
          <span className={rowMeta}>
            {tag.uses} workout{tag.uses === 1 ? "" : "s"}
            {tag.aliases.length > 0 && ` · also matches ${tag.aliases.join(", ")}`}
          </span>
        </div>
        {tag.uses === 0 && <Badge variant="outline">Unused</Badge>}
        <Button
          size="sm"
          variant="ghost"
          className="max-sm:h-11"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
          aria-label={`${editing ? "Close" : "Edit"} ${tag.label}`}
        >
          {editing ? "Close" : "Edit"}
        </Button>
      </div>
      {editing && (
        <div className="flex flex-col gap-5 pb-2 sm:max-w-xl">
          <form onSubmit={onRename} className="flex flex-col gap-2">
            <Label htmlFor={`${tag.id}-label`}>Label</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={`${tag.id}-label`}
                name="label"
                defaultValue={tag.label}
                aria-label="Label"
                maxLength={80}
                className="min-w-40 flex-1"
              />
              <Button type="submit" variant="outline" disabled={pending}>
                Rename
              </Button>
            </div>
          </form>

          <form onSubmit={onMerge} className="flex flex-col gap-2">
            <Label htmlFor={`${tag.id}-into`}>Merge into</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={`${tag.id}-into`}
                name="into"
                list={datalistId}
                placeholder={`Merge into another ${kind.replace("_", " ")} tag…`}
                aria-label="Merge into"
                autoComplete="off"
                onChange={() => setConfirmMerge(null)}
                className="min-w-40 flex-1"
              />
              <Button type="submit" variant={confirmMerge ? "destructive" : "outline"} disabled={pending}>
                {confirmMerge ? `Merge into “${confirmMerge}”?` : "Merge"}
              </Button>
            </div>
          </form>

          <div className="flex flex-col gap-2">
            <p className="text-[0.8125rem] leading-none font-medium">Aliases</p>
            <p className="text-[0.78125rem] leading-snug text-muted-foreground">
              Source spellings that map here besides <code className={inlineCode}>{tag.slug}</code>. Changes apply as
              the sync reads each source row.
            </p>
            {tag.aliases.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {tag.aliases.map((a) => (
                  <li key={a}>
                    <Badge variant="secondary" className="gap-0.5 pr-0.5">
                      {a}
                      <button
                        type="button"
                        aria-label={`Remove alias ${a}`}
                        disabled={pending}
                        className={chipRemoveButton}
                        onClick={() =>
                          void run(
                            () => removeAlias({ kind, value: a }),
                            () => "Alias removed",
                          )
                        }
                      >
                        <XIcon aria-hidden className="size-3" strokeWidth={2.25} />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={onAddAlias} className="flex flex-wrap gap-2">
              <Input
                name="alias"
                placeholder="Add a spelling, e.g. dumbells"
                aria-label="New alias"
                maxLength={200}
                className="min-w-40 flex-1"
              />
              <Button type="submit" variant="outline" disabled={pending}>
                Add alias
              </Button>
            </form>
          </div>

          {tag.uses === 0 && (
            <Button
              size="sm"
              variant="destructive"
              className="self-start max-sm:h-11"
              disabled={pending}
              onClick={() =>
                void run(
                  () => deleteUnusedTag({ id: tag.id }),
                  () => "Tag deleted",
                )
              }
            >
              Delete unused tag
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
