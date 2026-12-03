import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const noteSchema = z.object({
  id: z.string(),
  text: z.string(),
  createdAt: z.number(),
});

export type Note = z.infer<typeof noteSchema>;

export const notesListRpc = defineRpc({
  name: "notes.list",
  input: z.object({}),
  output: z.object({ notes: z.array(noteSchema) }),
});

export const notesAddRpc = defineRpc({
  name: "notes.add",
  input: z.object({ text: z.string().trim().min(1).max(4000) }),
  output: z.object({ note: noteSchema }),
});

export const notesRemoveRpc = defineRpc({
  name: "notes.remove",
  input: z.object({ id: z.string() }),
  output: z.object({ removed: z.boolean() }),
});
