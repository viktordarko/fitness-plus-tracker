"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { metaLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { attempt } from "@/lib/attempt";
import { formText } from "@/lib/form-data";
import { forgetListsAfter } from "@/lib/workout-lists";
import { inlineCode, rowMeta, rowTitle } from "../admin-ui";
import { deleteUnusedPerson, savePerson, type PersonInput } from "./actions";

export interface PersonRowData {
  id: string;
  slug: string;
  display_name: string;
  full_name: string | null;
  role: "trainer" | "guest" | "coach";
  status: "active" | "departed";
  bio: string | null;
  workouts: number;
}

const ROLE_LABEL: Record<PersonRowData["role"], string> = { trainer: "Trainer", guest: "Guest", coach: "Coach" };

export function PersonRow({ person }: { person: PersonRowData }) {
  const [editing, setEditing] = useState(false);
  // Not a transition: React would hold back every link until the answer.
  const [pending, setPending] = useState<"save" | "delete" | null>(null);

  async function onSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input: PersonInput = {
      id: person.id,
      display_name: formText(form, "display_name"),
      full_name: formText(form, "full_name"),
      role: formText(form, "role") as PersonInput["role"],
      status: formText(form, "status") as PersonInput["status"],
      bio: formText(form, "bio"),
    };
    setPending("save");
    const result = await attempt(() => savePerson(input));
    forgetListsAfter(result);
    setPending(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const n = result.data.searchUpdated;
    toast.success(
      n === null
        ? "Saved · search text will catch up at the next sync"
        : n
          ? `Saved · search updated on ${n} workouts`
          : "Saved",
    );
    setEditing(false);
  }

  async function onDelete() {
    setPending("delete");
    const result = await attempt(() => deleteUnusedPerson({ id: person.id }));
    setPending(null);
    if (result.ok) toast.success("Person deleted");
    else toast.error(result.error);
  }

  return (
    <li className="flex flex-col gap-4 py-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`truncate ${rowTitle}`}>
            {person.display_name}
            {person.full_name && <span className="font-normal text-muted-foreground"> · {person.full_name}</span>}
          </span>
          <span className={rowMeta}>
            {ROLE_LABEL[person.role] ?? person.role} ·{" "}
            <Link href={`/workouts?people=${person.slug}`} className={`${metaLink} max-sm:tap-target`}>
              {person.workouts} workout{person.workouts === 1 ? "" : "s"}
            </Link>
          </span>
        </div>
        {person.workouts === 0 && <Badge variant="outline">Unused</Badge>}
        {person.status === "departed" && <Badge variant="outline">Departed</Badge>}
        <Button
          size="sm"
          variant="ghost"
          className="max-sm:h-11"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
          aria-label={`${editing ? "Close" : "Edit"} ${person.display_name}`}
        >
          {editing ? "Close" : "Edit"}
        </Button>
      </div>
      {editing && (
        <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4 pb-2 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${person.id}-display`}>Shown as</Label>
            <Input
              id={`${person.id}-display`}
              name="display_name"
              defaultValue={person.display_name}
              required
              maxLength={80}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${person.id}-full`}>Full name</Label>
            <Input id={`${person.id}-full`} name="full_name" defaultValue={person.full_name ?? ""} maxLength={120} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${person.id}-role`}>Role</Label>
            <NativeSelect id={`${person.id}-role`} name="role" defaultValue={person.role}>
              <option value="trainer">Trainer</option>
              <option value="guest">Guest</option>
              <option value="coach">Coach</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${person.id}-status`}>Status</Label>
            <NativeSelect id={`${person.id}-status`} name="status" defaultValue={person.status}>
              <option value="active">Active</option>
              <option value="departed">Departed</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor={`${person.id}-bio`}>Bio</Label>
            <Textarea id={`${person.id}-bio`} name="bio" defaultValue={person.bio ?? ""} rows={3} maxLength={4000} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-2">
            <span className="mr-auto text-[0.78125rem] text-muted-foreground">
              Sync key: <code className={inlineCode}>{person.slug}</code>
            </span>
            <Button type="submit" disabled={pending !== null}>
              {pending === "save" ? "Saving…" : "Save"}
            </Button>
          </div>
          {person.workouts === 0 && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="justify-self-start max-sm:h-11 sm:col-span-2"
              disabled={pending !== null}
              onClick={() => void onDelete()}
            >
              Delete unused person
            </Button>
          )}
        </form>
      )}
    </li>
  );
}
