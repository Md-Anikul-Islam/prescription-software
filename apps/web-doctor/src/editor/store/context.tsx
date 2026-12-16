import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { EditorRoot, type EditorRootInit } from "./EditorRoot";

const EditorContext = createContext<EditorRoot | null>(null);

/**
 * Provides one editor store per prescription. Remount with a new `key`
 * (for example the visit id) to start a fresh prescription.
 */
export function EditorProvider({ init, children }: { init: EditorRootInit; children: ReactNode }) {
  const [root] = useState(() => new EditorRoot(init));
  useEffect(() => root.start(), [root]);
  return <EditorContext.Provider value={root}>{children}</EditorContext.Provider>;
}

export function useEditor(): EditorRoot {
  const root = useContext(EditorContext);
  if (!root) throw new Error("useEditor must be used inside <EditorProvider>");
  return root;
}
