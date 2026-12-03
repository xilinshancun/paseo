import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Note } from "../shared/notes";

/**
 * Notes are daemon-owned data, so they live beside the daemon home rather than
 * in any one client. A plugin with its own settings document could use the
 * settings API instead; this file keeps the storage self-contained.
 */
function notesFile(): string {
  const home = process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
  return join(home, "plugin-data", "paseo-quick-notes", "notes.json");
}

function isNote(value: unknown): value is Note {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note.id === "string" &&
    typeof note.text === "string" &&
    typeof note.createdAt === "number"
  );
}

async function readAll(): Promise<Note[]> {
  try {
    const raw = await readFile(notesFile(), "utf8");
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isNote) : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function writeAll(notes: Note[]): Promise<void> {
  const file = notesFile();
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(notes, null, 2)}\n`, "utf8");
  await rename(temporary, file);
}

// Writes share one queue so two concurrent adds cannot lose an entry.
let queue: Promise<unknown> = Promise.resolve();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task);
  queue = result.catch(() => undefined);
  return result;
}

export function listNotes(): Promise<Note[]> {
  return serialize(readAll);
}

export function addNote(text: string): Promise<Note> {
  return serialize(async () => {
    const notes = await readAll();
    const note: Note = { id: randomUUID(), text, createdAt: Date.now() };
    notes.push(note);
    await writeAll(notes);
    return note;
  });
}

export function removeNote(id: string): Promise<boolean> {
  return serialize(async () => {
    const notes = await readAll();
    const next = notes.filter((note) => note.id !== id);
    if (next.length === notes.length) return false;
    await writeAll(next);
    return true;
  });
}
