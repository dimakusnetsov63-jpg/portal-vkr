import type { JSONContent } from "@tiptap/react";
import type { Material } from "./knowledgeModel";
import { scriptSections } from "./scriptModel";
import { structuredSections, lineKind } from "./structuredMaterial";

export type Part = { title: string; doc: JSONContent };
export type Draft = Pick<
  Material,
  | "title"
  | "category"
  | "project"
  | "project_option_id"
  | "body"
  | "source_url"
  | "source_note"
  | "archived"
>;
const version = "VKR:sections:1\n";
const trashPrefix = "[VKR:trash] ";
const archivedPrefix = "[VKR:trash:archived] ";
export function inTrash(row: Pick<Material, "archived" | "source_note">) {
  return (
    row.archived &&
    (row.source_note.startsWith(trashPrefix) ||
      row.source_note.startsWith(archivedPrefix))
  );
}
export function trashChange(row: Pick<Material, "archived" | "source_note">) {
  if (inTrash(row)) {
    const archived = row.source_note.startsWith(archivedPrefix);
    return {
      archived,
      source_note: row.source_note.slice(
        archived ? archivedPrefix.length : trashPrefix.length,
      ),
    };
  }
  return {
    archived: true,
    source_note:
      (row.archived ? archivedPrefix : trashPrefix) + row.source_note,
  };
}
export function safeImage(src: unknown): src is string {
  return (
    typeof src === "string" &&
    /^(?:\/(?![\\/])[^\\\s]+|https:\/\/[^\s]+|data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/]+=*)$/i.test(
      src,
    )
  );
}
export function safeLink(url: unknown): url is string {
  return (
    typeof url === "string" &&
    /^(?:https?:\/\/[^\s]+|mailto:[^\s]+|tel:\+?[\d()-]+)$/i.test(url)
  );
}
function validNode(node: JSONContent, depth = 0): boolean {
  if (!node || typeof node.type !== "string" || depth > 64) return false;
  if (node.type === "text" && typeof node.text !== "string") return false;
  if (node.type === "image" && !safeImage(node.attrs?.src)) return false;
  if (
    node.marks &&
    (!Array.isArray(node.marks) ||
      !node.marks.every(
        (mark) =>
          mark &&
          typeof mark.type === "string" &&
          (mark.type !== "link" || safeLink(mark.attrs?.href)),
      ))
  )
    return false;
  return (
    !node.content ||
    (Array.isArray(node.content) &&
      node.content.every((n) => validNode(n, depth + 1)))
  );
}
export function readParts(body: string): Part[] | null {
  if (!body.startsWith(version)) return null;
  try {
    const parts = JSON.parse(body.slice(version.length));
    if (
      Array.isArray(parts) &&
      parts.length &&
      parts.every(
        (p) =>
          typeof p?.title === "string" &&
          p.doc?.type === "doc" &&
          validNode(p.doc),
      )
    )
      return parts;
  } catch {
    /* Leave unknown text intact. */
  }
  return null;
}
export function writeParts(parts: Part[]) {
  return (
    version +
    JSON.stringify(
      parts.map(({ title, doc }) => ({ title: title.trim(), doc })),
    )
  );
}
export function nodeText(n: JSONContent): string {
  if (n.type === "text") return n.text ?? "";
  if (n.type === "image") return String(n.attrs?.alt || "Изображение");
  if (n.type === "hardBreak") return "\n";
  const children = n.content?.map(nodeText) ?? [];
  if (n.type === "bulletList" || n.type === "orderedList")
    return children
      .map(
        (item, i) =>
          (n.type === "bulletList"
            ? "• "
            : String(Number(n.attrs?.start ?? 1) + i) + ". ") + item,
      )
      .join("\n");
  return children.join(
    ["paragraph", "heading", "codeBlock"].includes(n.type ?? "")
      ? ""
      : n.type === "tableRow"
        ? "\t"
        : "\n",
  );
}
export function plainBody(body: string) {
  return (
    readParts(body)
      ?.map((p) => [p.title, nodeText(p.doc)].join("\n"))
      .join("\n\n") ?? body
  );
}
function legacyBlock(line: string): JSONContent {
  const image = line.match(/^!\[([^\]]*)\]\((.+)\)$/u);
  if (image && safeImage(image[2]))
    return { type: "image", attrs: { src: image[2], alt: image[1] } };
  const kind = lineKind(line);
  const content = line
    .split(/(https:\/\/[^\s<>"']+)/g)
    .filter(Boolean)
    .map((text) => ({
      type: "text",
      text,
      marks: text.startsWith("https://")
        ? [{ type: "link", attrs: { href: text } }]
        : kind === "subhead"
          ? [{ type: "bold" }]
          : kind === "warning"
            ? [{ type: "highlight" }]
            : [],
    }));
  return { type: "paragraph", content };
}
export function newPart(title = "Новый раздел"): Part {
  return { title, doc: { type: "doc", content: [{ type: "paragraph" }] } };
}
export function editParts(
  material: Pick<Material, "category" | "title" | "body">,
): Part[] {
  const parts = readParts(material.body);
  if (parts) return parts;
  if (!material.body.trim()) return [newPart("Общая информация")];
  const sections =
    material.category === "scripts"
      ? scriptSections(material.body)
      : structuredSections(material);
  return sections.map(({ title, lines }) => ({
    title,
    doc: {
      type: "doc",
      content: lines.length ? lines.map(legacyBlock) : [{ type: "paragraph" }],
    },
  }));
}
export function movePart<T>(items: T[], index: number, to: number) {
  const next = items.slice();
  next.splice(to, 0, ...next.splice(index, 1));
  return next;
}
