import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FIELD_TOKENS, FONT_FAMILIES } from "../defaults";
import { imageFileToDataUrl } from "../image";

const SIZES = ["8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "16pt", "18pt", "20pt", "24pt", "28pt"];
const SWATCHES = ["#111111", "#0b5f4b", "#1f4e9b", "#9b1c1c", "#8a5a00", "#5b2a86", "#666666"];
const HIGHLIGHTS = ["#fff3a3", "#d7f5e4", "#dbe8ff", "#ffe0e0", "#f1e2ff"];

type Props = {
  value: string;
  onChange: (html: string) => void;
  label: string;
  placeholder?: string;
  minHeight?: number;
  /** The "Insert field" list; none hides it. */
  fields?: { key: string; label: string }[];
  images?: boolean;
};

/**
 * Rich text editor for header/footer cells and custom sections: font, size,
 * bold/italic/underline/strike, colour, highlight, alignment, lists, images
 * and `{{field}}` tokens filled in at print time.
 */
export function RichTextEditor({ value, onChange, label, placeholder, minHeight = 110, fields = FIELD_TOKENS, images = true }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false, codeBlock: false, code: false, blockquote: false }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Image.configure({ allowBase64: true, inline: true }),
    ],
    content: value,
    editorProps: {
      attributes: {
        class: "pp-rich pp-rte-area",
        "aria-label": label,
        "aria-multiline": "true",
        role: "textbox",
        ...(placeholder ? { "data-placeholder": placeholder } : {}),
        style: `min-height:${minHeight}px`,
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? "" : e.getHTML()),
  });

  // Keep in step when the value changes from outside (e.g. switching column count).
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const current = editor.isEmpty ? "" : editor.getHTML();
    if (value !== current) editor.commands.setContent(value || "", { emitUpdate: false });
  }, [value, editor]);

  return (
    <div className="pp-rte">
      {editor && <Toolbar editor={editor} fields={fields} images={images} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor, fields, images }: { editor: Editor; fields: { key: string; label: string }[]; images: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const ids = useId();
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      align: (["left", "center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
      font: (e.getAttributes("textStyle").fontFamily as string | undefined) ?? "",
      size: (e.getAttributes("textStyle").fontSize as string | undefined) ?? "",
      color: (e.getAttributes("textStyle").color as string | undefined) ?? "",
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();

  async function onImage(file: File | undefined) {
    setError("");
    if (!file) return;
    try {
      const src = await imageFileToDataUrl(file);
      chain().setImage({ src }).run();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Image failed");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="pp-rte-bar" role="toolbar" aria-label="Formatting">
      <select
        aria-label="Font"
        value={s.font}
        onChange={(e) => (e.target.value ? chain().setFontFamily(e.target.value).run() : chain().unsetFontFamily().run())}
      >
        <option value="">Font</option>
        {FONT_FAMILIES.map((f) => (
          <option key={f.value} value={f.value}>
            {f.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Size"
        value={s.size}
        onChange={(e) => (e.target.value ? chain().setFontSize(e.target.value).run() : chain().unsetFontSize().run())}
      >
        <option value="">Size</option>
        {SIZES.map((z) => (
          <option key={z} value={z}>
            {z.replace("pt", "")}
          </option>
        ))}
      </select>
      <span className="pp-rte-sep" />
      <Tb label="Bold" on={s.bold} onClick={() => chain().toggleBold().run()}>
        <b>B</b>
      </Tb>
      <Tb label="Italic" on={s.italic} onClick={() => chain().toggleItalic().run()}>
        <i>I</i>
      </Tb>
      <Tb label="Underline" on={s.underline} onClick={() => chain().toggleUnderline().run()}>
        <u>U</u>
      </Tb>
      <Tb label="Strikethrough" on={s.strike} onClick={() => chain().toggleStrike().run()}>
        <s>S</s>
      </Tb>
      <span className="pp-rte-sep" />
      <label className="pp-rte-color" title="Text colour">
        <span aria-hidden="true" style={{ borderBottomColor: s.color || "#111" }}>
          A
        </span>
        <input
          type="color"
          aria-label="Text colour"
          value={/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#111111"}
          onChange={(e) => chain().setColor(e.target.value).run()}
          list={`${ids}-sw`}
        />
        <datalist id={`${ids}-sw`}>
          {SWATCHES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <span className="pp-rte-hl" role="group" aria-label="Highlight">
        {HIGHLIGHTS.map((c) => (
          <button
            key={c}
            type="button"
            className="pp-rte-swatch"
            style={{ background: c }}
            aria-label={`Highlight ${c}`}
            title="Highlight"
            onClick={() => chain().toggleHighlight({ color: c }).run()}
          />
        ))}
        <Tb label="Remove highlight" onClick={() => chain().unsetHighlight().run()}>
          ⌫
        </Tb>
      </span>
      <span className="pp-rte-sep" />
      {(["left", "center", "right", "justify"] as const).map((a) => (
        <Tb key={a} label={`Align ${a}`} on={s.align === a} onClick={() => chain().setTextAlign(a).run()}>
          <AlignIcon kind={a} />
        </Tb>
      ))}
      <Tb label="Bulleted list" on={s.bullet} onClick={() => chain().toggleBulletList().run()}>
        •≡
      </Tb>
      <Tb label="Numbered list" on={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
        1≡
      </Tb>
      <span className="pp-rte-sep" />
      {images && (
        <Tb label="Add image" onClick={() => fileRef.current?.click()}>
          🖼
        </Tb>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => void onImage(e.target.files?.[0])}
      />
      <select
        aria-label="Insert field"
        hidden={!fields.length}
        value=""
        onChange={(e) => {
          if (e.target.value) chain().insertContent(`{{${e.target.value}}}`).run();
        }}
      >
        <option value="">Insert field…</option>
        {fields.map((t) => (
          <option key={t.key} value={t.key}>
            {t.label}
          </option>
        ))}
      </select>
      <span className="pp-rte-sep" />
      <Tb label="Clear formatting" onClick={() => chain().unsetAllMarks().unsetTextAlign().run()}>
        T̸
      </Tb>
      <Tb label="Undo" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
        ↶
      </Tb>
      <Tb label="Redo" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
        ↷
      </Tb>
      {error && (
        <span className="pp-rte-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

function Tb({
  label,
  on,
  disabled,
  onClick,
  children,
}: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`pp-rte-btn${on ? " is-on" : ""}`}
      aria-label={label}
      aria-pressed={on === undefined ? undefined : on}
      title={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function AlignIcon({ kind }: { kind: "left" | "center" | "right" | "justify" }) {
  const rows = kind === "justify" ? [14, 14, 14] : [14, 9, 12];
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
      {rows.map((w, i) => {
        const x = kind === "left" || kind === "justify" ? 0 : kind === "right" ? 14 - w : (14 - w) / 2;
        return <rect key={i} x={x} y={i * 4.5} width={w} height="2" rx="1" fill="currentColor" />;
      })}
    </svg>
  );
}
