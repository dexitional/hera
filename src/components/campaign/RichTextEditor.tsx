import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold, Heading2, Heading3, Italic, Link2, List, ListOrdered, Quote, Redo2, RemoveFormatting, Strikethrough, Underline, Undo2,
} from "lucide-react";
import { useEffect } from "react";

/**
 * WYSIWYG editor for campaign messages. Emits HTML ("" when empty); only the
 * formatting below is offered, and the server cleans the HTML again before
 * it is emailed (lib/rich-text.ts).
 */
export default function RichTextEditor({ value, onChange, placeholder }: { value: string; onChange: (html: string) => void; placeholder?: string }) {
  const editor = useEditor({
    immediatelyRender: false, // server-rendered page: build the editor in the browser
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto"], HTMLAttributes: { rel: null, target: null } },
      }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
    ],
    content: value,
    editorProps: {
      attributes: {
        "aria-label": "Campaign message",
        "aria-multiline": "true",
        role: "textbox",
        class: [
          "min-h-44 max-h-[28rem] overflow-y-auto px-3 py-2.5 text-sm leading-relaxed text-white focus:outline-none",
          "[&_p]:my-1.5 [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h2]:text-lg [&_h2]:font-bold [&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:text-base [&_h3]:font-semibold",
          "[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0.5",
          "[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-purple-400 [&_blockquote]:pl-3 [&_blockquote]:text-zinc-300",
          "[&_a]:text-purple-300 [&_a]:underline [&_strong]:font-bold",
          "[&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-zinc-500 [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]",
        ].join(" "),
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });

  // Cleared from outside (after sending): empty the editor too.
  useEffect(() => {
    if (editor && !value && !editor.isEmpty) editor.commands.clearContent();
  }, [editor, value]);

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-700 bg-[#0a192a]/50 focus-within:ring-2 focus-within:ring-purple-500">
      <Toolbar editor={editor} />
      {editor ? <EditorContent editor={editor} /> : <div className="min-h-44 px-3 py-2.5 text-sm text-zinc-500">{placeholder}</div>}
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor | null }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? {
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
      h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }),
      ul: e.isActive("bulletList"), ol: e.isActive("orderedList"), quote: e.isActive("blockquote"), link: e.isActive("link"),
      undo: e.can().undo(), redo: e.can().redo(),
    } : null),
  });
  const run = (fn: (e: Editor) => void) => () => { if (editor) fn(editor); };
  const setLink = (e: Editor) => {
    const current = e.getAttributes("link").href ?? "";
    const input = window.prompt("Link address (leave empty to remove the link)", current || "https://");
    if (input === null) return;
    const href = input.trim();
    if (!href || href === "https://") { e.chain().focus().extendMarkRange("link").unsetLink().run(); return; }
    const full = /^(https?:\/\/|mailto:)/i.test(href) ? href : href.includes("@") && !href.includes("/") ? `mailto:${href}` : `https://${href}`;
    if (e.state.selection.empty && !e.isActive("link")) {
      // Nothing selected: insert the address itself as the link text.
      // Then stop the link, so what is typed next isn't part of it.
      e.chain().focus().insertContent({ type: "text", text: full.replace(/^mailto:/, ""), marks: [{ type: "link", attrs: { href: full } }] }).unsetMark("link").run();
    } else {
      e.chain().focus().extendMarkRange("link").setLink({ href: full }).run();
    }
  };

  const groups: { label: string; icon: any; on?: boolean; disabled?: boolean; act: () => void }[][] = [
    [
      { label: "Bold", icon: Bold, on: state?.bold, act: run((e) => e.chain().focus().toggleBold().run()) },
      { label: "Italic", icon: Italic, on: state?.italic, act: run((e) => e.chain().focus().toggleItalic().run()) },
      { label: "Underline", icon: Underline, on: state?.underline, act: run((e) => e.chain().focus().toggleUnderline().run()) },
      { label: "Strikethrough", icon: Strikethrough, on: state?.strike, act: run((e) => e.chain().focus().toggleStrike().run()) },
    ],
    [
      { label: "Heading", icon: Heading2, on: state?.h2, act: run((e) => e.chain().focus().toggleHeading({ level: 2 }).run()) },
      { label: "Subheading", icon: Heading3, on: state?.h3, act: run((e) => e.chain().focus().toggleHeading({ level: 3 }).run()) },
      { label: "Bulleted list", icon: List, on: state?.ul, act: run((e) => e.chain().focus().toggleBulletList().run()) },
      { label: "Numbered list", icon: ListOrdered, on: state?.ol, act: run((e) => e.chain().focus().toggleOrderedList().run()) },
      { label: "Quote", icon: Quote, on: state?.quote, act: run((e) => e.chain().focus().toggleBlockquote().run()) },
    ],
    [
      { label: "Link", icon: Link2, on: state?.link, act: run(setLink) },
      { label: "Clear formatting", icon: RemoveFormatting, act: run((e) => e.chain().focus().unsetAllMarks().clearNodes().run()) },
    ],
    [
      { label: "Undo", icon: Undo2, disabled: !state?.undo, act: run((e) => e.chain().focus().undo().run()) },
      { label: "Redo", icon: Redo2, disabled: !state?.redo, act: run((e) => e.chain().focus().redo().run()) },
    ],
  ];

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-zinc-800 bg-zinc-900/60 px-1.5 py-1">
      {groups.map((g, i) => (
        <div key={i} className={`flex items-center gap-0.5 ${i ? "border-l border-zinc-800 pl-1 ml-0.5" : ""}`}>
          {g.map(({ label, icon: Icon, on, disabled, act }) => (
            <button
              key={label}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={on === undefined ? undefined : !!on}
              disabled={!editor || disabled}
              onMouseDown={(ev) => ev.preventDefault()} // keep the selection in the editor
              onClick={act}
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-35 ${on ? "bg-purple-500/20 text-purple-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-white"}`}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
