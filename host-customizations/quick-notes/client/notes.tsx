import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import {
  type TextStyle,
  type ViewStyle,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { notesAddRpc, notesListRpc, notesRemoveRpc } from "../shared/notes";

const notesQueryKey = ["paseo-quick-notes", "notes"] as const;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function NotesScreen({ theme, layout }: PluginScreenProps) {
  const fetchNotes = useRpc(notesListRpc);
  const createNote = useRpc(notesAddRpc);
  const deleteNote = useRpc(notesRemoveRpc);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");

  const notes = useQuery({
    queryKey: notesQueryKey,
    queryFn: () => fetchNotes({}),
  });

  const add = useMutation({
    mutationFn: (text: string) => createNote({ text }),
    onSuccess: async () => {
      setDraft("");
      await queryClient.invalidateQueries({ queryKey: notesQueryKey });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteNote({ id }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: notesQueryKey });
    },
  });

  const saveNote = add.mutate;
  const submitDraft = useCallback(() => saveNote(draft.trim()), [draft, saveNote]);
  const deleteById = remove.mutate;
  const deleteActions = useMemo(
    () => new Map(notes.data?.notes.map((note) => [note.id, () => deleteById(note.id)])),
    [notes.data, deleteById],
  );
  const compact = layout.compact;
  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        padding: compact ? 16 : 24,
        gap: compact ? 12 : 16,
        backgroundColor: theme.colors.surface0,
      } as ViewStyle,
      header: {
        flexDirection: compact ? "column" : "row",
        alignItems: compact ? "flex-start" : "flex-end",
        justifyContent: "space-between",
        gap: 4,
      } as ViewStyle,
      title: {
        color: theme.colors.foreground,
        fontSize: compact ? 22 : 26,
        fontWeight: "600",
      } as TextStyle,
      subtitle: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        lineHeight: 19,
      } as TextStyle,
      count: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      } as TextStyle,
      composer: {
        padding: 12,
        gap: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 12,
        backgroundColor: theme.colors.surface1,
      } as ViewStyle,
      input: {
        minHeight: compact ? 64 : 76,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 8,
        backgroundColor: theme.colors.surface2,
        color: theme.colors.foreground,
        fontSize: 15,
        lineHeight: 21,
        textAlignVertical: "top",
      } as TextStyle,
      addButton: {
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.colors.accent,
      } as ViewStyle,
      addButtonDisabled: {
        opacity: 0.45,
      } as ViewStyle,
      addButtonText: {
        color: theme.colors.accentForeground,
        fontSize: 14,
        fontWeight: "600",
      } as TextStyle,
      notice: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        lineHeight: 19,
      } as TextStyle,
      error: {
        color: theme.colors.statusDanger,
        fontSize: 13,
        lineHeight: 19,
      } as TextStyle,
      list: { flex: 1 } as ViewStyle,
      listContent: {
        gap: 10,
        paddingTop: 4,
        paddingBottom: 24,
      } as ViewStyle,
      card: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        padding: 14,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 10,
        backgroundColor: theme.colors.surface1,
      } as ViewStyle,
      cardText: {
        flex: 1,
        color: theme.colors.foreground,
        fontSize: 15,
        lineHeight: 22,
      } as TextStyle,
      deleteButton: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
      } as ViewStyle,
      deleteText: {
        color: theme.colors.statusDanger,
        fontSize: 13,
        fontWeight: "500",
      } as TextStyle,
    }),
    [compact, theme],
  );

  const canAdd = draft.trim().length > 0 && !add.isPending;
  const addState = useMemo(() => ({ disabled: !canAdd }), [canAdd]);
  const addStyle = useMemo(
    () => [styles.addButton, !canAdd ? styles.addButtonDisabled : null],
    [canAdd, styles],
  );
  const noteCount = notes.data?.notes.length ?? 0;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>快捷便签</Text>
          <Text style={styles.subtitle}>
            随手记下想法。便签保存在这台机器的 Paseo 守护进程上，所有客户端都能看到。
          </Text>
        </View>
        <Text style={styles.count}>{noteCount} 条</Text>
      </View>

      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="写点什么…"
          placeholderTextColor={theme.colors.foregroundMuted}
          selectionColor={theme.colors.accent}
          multiline
          maxLength={4000}
          accessibilityLabel="便签内容"
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="添加便签"
          accessibilityState={addState}
          disabled={!canAdd}
          onPress={submitDraft}
          style={addStyle}
        >
          <Text style={styles.addButtonText}>{add.isPending ? "添加中…" : "添加便签"}</Text>
        </Pressable>
        {add.isError ? <Text style={styles.error}>添加失败：{messageOf(add.error)}</Text> : null}
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      >
        {notes.isPending ? <Text style={styles.notice}>正在读取便签…</Text> : null}
        {notes.isError ? (
          <Text style={styles.error}>读取失败：{messageOf(notes.error)}</Text>
        ) : null}
        {!notes.isPending && !notes.isError && noteCount === 0 ? (
          <Text style={styles.notice}>还没有便签。在上面写第一条吧。</Text>
        ) : null}
        {notes.data?.notes.map((note) => (
          <View key={note.id} style={styles.card}>
            <Text style={styles.cardText}>{note.text}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="删除便签"
              disabled={remove.isPending}
              onPress={deleteActions.get(note.id)}
              style={styles.deleteButton}
            >
              <Text style={styles.deleteText}>删除</Text>
            </Pressable>
          </View>
        ))}
        {remove.isError ? (
          <Text style={styles.error}>删除失败：{messageOf(remove.error)}</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
