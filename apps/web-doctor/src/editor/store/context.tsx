import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { EditorRoot, type EditorRootInit } from "./EditorRoot";

/** Survive Vite HMR: a new module instance must reuse the same React context. */
const CONTEXT_KEY = "__clinicalos_editor_context__";
const EditorContext: ReturnType<typeof createContext<EditorRoot | null>> =
  ((globalThis as Record<string, unknown>)[CONTEXT_KEY] as ReturnType<typeof createContext<EditorRoot | null>> | undefined) ??
  createContext<EditorRoot | null>(null);
(globalThis as Record<string, unknown>)[CONTEXT_KEY] = EditorContext;

/**
 * Provides one editor store per prescription. Remount with a new `key`
 * (for example the visit id) to start a fresh prescription.
 */
export function EditorProvider({ init, children }: { init: EditorRootInit; children: ReactNode }) {
  const [root] = useState(() => new EditorRoot(init));
  useEffect(() => root.start(), [root]);
  return <EditorContext.Provider value={root}>{children}</EditorContext.Provider>;
}

/**
 * Provides a given store without starting its side effects (no prefs saving,
 * no draft autosave): for scratch editors such as the group builder, which
 * reuse the section editors on their own content.
 */
export function EditorScope({ root, children }: { root: EditorRoot; children: ReactNode }) {
  return <EditorContext.Provider value={root}>{children}</EditorContext.Provider>;
}

export function useEditor(): EditorRoot {
  const root = useContext(EditorContext);
  if (!root) throw new Error("useEditor must be used inside <EditorProvider>");
  return root;
}
