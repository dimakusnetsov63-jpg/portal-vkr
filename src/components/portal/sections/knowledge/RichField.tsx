import { useRef, useState } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  List,
  ListOrdered,
  Quote,
  Link2,
  Unlink,
  ImagePlus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Undo2,
  Redo2,
  Eraser,
  Minus,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { safeLink, safeImage } from "./richMaterial";
import styles from "./MaterialEditor.module.css";
import rich from "./RichContent.module.css";

const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: {
      openOnClick: false,
      defaultProtocol: "https",
      isAllowedUri: safeLink,
    },
  }),
  Image.configure({ allowBase64: true }),
  Highlight,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  TableKit,
];
export function RichField({
  doc,
  onChange,
}: {
  doc: JSONContent;
  onChange: (doc: JSONContent) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState<string | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions,
    content: doc,
    editorProps: {
      attributes: {
        class: styles.sheet,
        role: "textbox",
        "aria-label": "Текст раздела",
        "aria-multiline": "true",
      },
      handlePaste(view, event) {
        const image = event.clipboardData?.files[0];
        if (!image?.type.startsWith("image/")) return false;
        upload(image);
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getJSON()),
  });
  function upload(image: File) {
    if (!editor) return;
    if (
      !/^image\/(png|jpeg|webp|gif)$/.test(image.type) ||
      image.size > 2 * 1024 * 1024
    ) {
      window.alert("Выберите PNG, JPEG, GIF или WebP размером до 2 МБ.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!editor.isDestroyed && safeImage(reader.result))
        editor
          .chain()
          .focus()
          .setImage({ src: reader.result, alt: image.name })
          .run();
    };
    reader.onerror = () => window.alert("Не удалось прочитать изображение.");
    reader.readAsDataURL(image);
  }
  if (!editor) return <p>Открываем редактор…</p>;
  const cmd = () => editor.chain().focus();
  const tool = (
    label: string,
    Icon: LucideIcon,
    run: () => void,
    active?: boolean,
    disabled = false,
  ) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <Icon size={16} />
    </button>
  );
  const heading = editor.getAttributes("heading").level;
  const applyLink = () => {
    if (!link || !safeLink(link.trim())) return;
    const href = link.trim();
    const chain = cmd().extendMarkRange("link");
    if (editor.state.selection.empty && !editor.isActive("link"))
      chain
        .insertContent({
          type: "text",
          text: href,
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    else chain.setLink({ href }).run();
    setLink(null);
  };
  return (
    <>
      <div className={styles.bar} role="group" aria-label="Форматирование">
        {tool(
          "Отменить",
          Undo2,
          () => cmd().undo().run(),
          undefined,
          !editor.can().undo(),
        )}
        {tool(
          "Повторить",
          Redo2,
          () => cmd().redo().run(),
          undefined,
          !editor.can().redo(),
        )}
        <select
          aria-label="Стиль абзаца"
          value={heading ?? 0}
          onChange={(e) => {
            const level = Number(e.target.value) as 1 | 2 | 3;
            if (level) cmd().setHeading({ level }).run();
            else cmd().setParagraph().run();
          }}
        >
          <option value="0">Текст</option>
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              Заголовок {n}
            </option>
          ))}
        </select>
        {tool(
          "Жирный",
          Bold,
          () => cmd().toggleBold().run(),
          editor.isActive("bold"),
        )}
        {tool(
          "Курсив",
          Italic,
          () => cmd().toggleItalic().run(),
          editor.isActive("italic"),
        )}
        {tool(
          "Подчеркнуть",
          Underline,
          () => cmd().toggleUnderline().run(),
          editor.isActive("underline"),
        )}
        {tool(
          "Зачеркнуть",
          Strikethrough,
          () => cmd().toggleStrike().run(),
          editor.isActive("strike"),
        )}
        {tool(
          "Выделить маркером",
          Highlighter,
          () => cmd().toggleHighlight().run(),
          editor.isActive("highlight"),
        )}
        {tool("Сбросить форматирование", Eraser, () =>
          cmd().unsetAllMarks().clearNodes().run(),
        )}
        <span />
        {tool(
          "По левому краю",
          AlignLeft,
          () => cmd().setTextAlign("left").run(),
          editor.isActive({ textAlign: "left" }),
        )}
        {tool(
          "По центру",
          AlignCenter,
          () => cmd().setTextAlign("center").run(),
          editor.isActive({ textAlign: "center" }),
        )}
        {tool(
          "По правому краю",
          AlignRight,
          () => cmd().setTextAlign("right").run(),
          editor.isActive({ textAlign: "right" }),
        )}
        {tool(
          "Маркированный список",
          List,
          () => cmd().toggleBulletList().run(),
          editor.isActive("bulletList"),
        )}
        {tool(
          "Нумерованный список",
          ListOrdered,
          () => cmd().toggleOrderedList().run(),
          editor.isActive("orderedList"),
        )}
        {tool(
          "Цитата",
          Quote,
          () => cmd().toggleBlockquote().run(),
          editor.isActive("blockquote"),
        )}
        {tool("Разделитель", Minus, () => cmd().setHorizontalRule().run())}
        {tool(
          "Ссылка",
          Link2,
          () =>
            setLink(
              link === null ? (editor.getAttributes("link").href ?? "") : null,
            ),
          editor.isActive("link"),
        )}
        {editor.isActive("link") &&
          tool("Убрать ссылку", Unlink, () =>
            cmd().extendMarkRange("link").unsetLink().run(),
          )}
        <button
          type="button"
          aria-label="Добавить изображение"
          title="Добавить изображение"
          onClick={() => file.current?.click()}
        >
          <ImagePlus size={16} />
        </button>
        <input
          type="file"
          ref={file}
          hidden
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
        {tool(
          "Вставить таблицу",
          Table2,
          () =>
            cmd().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
          undefined,
          editor.isActive("table"),
        )}
        {editor.isActive("image") && (
          <div className={styles.subbar}>
            <input
              aria-label="Описание изображения"
              placeholder="Описание изображения"
              value={editor.getAttributes("image").alt ?? ""}
              onChange={(e) =>
                editor.commands.updateAttributes("image", {
                  alt: e.target.value,
                })
              }
            />
            <button onClick={() => cmd().deleteSelection().run()}>
              Удалить изображение
            </button>
          </div>
        )}
        {editor.isActive("table") && (
          <div className={styles.subbar}>
            <button onClick={() => cmd().addRowAfter().run()}>+ Строка</button>
            <button onClick={() => cmd().addColumnAfter().run()}>
              + Столбец
            </button>
            <button onClick={() => cmd().deleteRow().run()}>− Строка</button>
            <button onClick={() => cmd().deleteColumn().run()}>
              − Столбец
            </button>
            <button onClick={() => cmd().deleteTable().run()}>
              Удалить таблицу
            </button>
          </div>
        )}
        {link !== null && (
          <div className={styles.subbar}>
            <input
              autoFocus
              aria-label="Адрес ссылки"
              placeholder="https://…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyLink();
              }}
            />
            <button disabled={!safeLink(link.trim())} onClick={applyLink}>
              Применить
            </button>
            <button onClick={() => setLink(null)}>Отмена</button>
          </div>
        )}
      </div>
      <EditorContent editor={editor} className={rich.prose} />
    </>
  );
}
