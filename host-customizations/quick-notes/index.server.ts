import type { PluginServerContext } from "@getpaseo/plugin/server";
import { addHandler, listHandler, removeHandler } from "./server/notes";
import { notesAddRpc, notesListRpc, notesRemoveRpc } from "./shared/notes";

export default function contribute(server: PluginServerContext) {
  server.handle(notesListRpc, listHandler);
  server.handle(notesAddRpc, addHandler);
  server.handle(notesRemoveRpc, removeHandler);
  return () => {};
}
