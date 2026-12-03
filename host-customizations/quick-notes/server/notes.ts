import type { RpcInput } from "@getpaseo/plugin";
import { notesAddRpc, notesListRpc, notesRemoveRpc } from "../shared/notes";
import { addNote, listNotes, removeNote } from "./store";

export async function listHandler(_input: RpcInput<typeof notesListRpc>) {
  return { notes: await listNotes() };
}

export async function addHandler({ text }: RpcInput<typeof notesAddRpc>) {
  return { note: await addNote(text) };
}

export async function removeHandler({ id }: RpcInput<typeof notesRemoveRpc>) {
  return { removed: await removeNote(id) };
}
