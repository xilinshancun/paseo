import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback } from "react";
import { NotesScreen } from "./client/notes";

function NotesItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const openNotes = useCallback(() => openScreen({ screenId: "notes" }), [openScreen]);
  return (
    <SidebarRow
      icon="StickyNote"
      active={currentScreen?.screenId === "notes"}
      onPress={openNotes}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({
    id: "notes",
    title: "快捷便签",
    Component: NotesScreen,
  });
  client.addSidebarHeaderItem({
    id: "notes",
    title: "快捷便签",
    Component: NotesItem,
  });
  return () => {};
}
