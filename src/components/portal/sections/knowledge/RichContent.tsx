import { Fragment, type ReactNode } from "react";
import type { JSONContent } from "@tiptap/react";
import { safeLink, safeImage } from "./richMaterial";
import styles from "./RichContent.module.css";

function renderNode(
  node: JSONContent,
  transform?: (s: string) => string,
): ReactNode {
  const attr = node.attrs ?? {};
  const children = node.content?.map((child, i) => (
    <Fragment key={i}>{renderNode(child, transform)}</Fragment>
  ));
  const align = ["left", "center", "right", "justify"].includes(attr.textAlign)
    ? attr.textAlign
    : undefined;
  switch (node.type) {
    case "text": {
      let value: ReactNode = transform ? transform(node.text ?? "") : node.text;
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case "bold":
            value = <strong>{value}</strong>;
            break;
          case "italic":
            value = <em>{value}</em>;
            break;
          case "underline":
            value = <u>{value}</u>;
            break;
          case "strike":
            value = <s>{value}</s>;
            break;
          case "code":
            value = <code>{value}</code>;
            break;
          case "highlight":
            value = <mark>{value}</mark>;
            break;
          case "link":
            if (safeLink(mark.attrs?.href))
              value = (
                <a
                  href={mark.attrs.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {value}
                </a>
              );
            break;
        }
      }
      return value;
    }
    case "paragraph":
      return <p style={{ textAlign: align }}>{children}</p>;
    case "heading": {
      const Tag = attr.level === 1 ? "h1" : attr.level === 2 ? "h2" : "h3";
      return <Tag style={{ textAlign: align }}>{children}</Tag>;
    }
    case "hardBreak":
      return <br />;
    case "horizontalRule":
      return <hr />;
    case "codeBlock":
      return (
        <pre>
          <code>{children}</code>
        </pre>
      );
    case "blockquote":
      return <blockquote>{children}</blockquote>;
    case "bulletList":
      return <ul>{children}</ul>;
    case "orderedList":
      return <ol start={Number(attr.start) || 1}>{children}</ol>;
    case "listItem":
      return <li>{children}</li>;
    case "table":
      return (
        <div className={styles.scroll}>
          <table>
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr>{children}</tr>;
    case "tableCell":
    case "tableHeader": {
      const Cell = node.type === "tableHeader" ? "th" : "td";
      return (
        <Cell
          colSpan={Number(attr.colspan) || 1}
          rowSpan={Number(attr.rowspan) || 1}
        >
          {children}
        </Cell>
      );
    }
    case "image":
      // Local paths and inline images do not require the Next image loader.
      return safeImage(attr.src) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={attr.src}
          loading="lazy"
          referrerPolicy="no-referrer"
          alt={String(attr.alt || "Изображение")}
        />
      ) : null;
    default:
      return children;
  }
}
export function RichContent({
  doc,
  transform,
}: {
  doc: JSONContent;
  transform?: (s: string) => string;
}) {
  return <div className={styles.prose}>{renderNode(doc, transform)}</div>;
}
