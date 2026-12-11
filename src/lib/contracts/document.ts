import { readFile } from "node:fs/promises";
import path from "node:path";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import JSZip from "jszip";
import { contractFields, fieldRequired, fieldsFor, type ContractTemplate, type FieldId } from "./model";

const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const XML = "http://www.w3.org/XML/1998/namespace";
const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export function parseContractValues(template: ContractTemplate, input: unknown) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const values: Partial<Record<FieldId, string>> = {};
  for (const key of fieldsFor(template)) {
    const raw = source[key] ?? "";
    if (typeof raw !== "string" || raw.length > 500 || /[\u0000-\u001f]/u.test(raw)) return null;
    const value = raw.trim();
    if (fieldRequired(key) && !value) return null;
    if (contractFields[key].type === "date") {
      const date = new Date(value + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) return null;
    }
    values[key] = value;
  }
  if (values.end && (values.end < (values.signed ?? "") || values.end < (values.start ?? ""))) return null;
  return values;
}

function dateParts(value: string) {
  const [year, month, day] = value.split("-");
  return { year, month, day, namedMonth: months[Number(month) - 1], numeric: [day, month, year].join(".") };
}

export function tokensFor(values: Partial<Record<FieldId, string>>) {
  const tokens: Record<string, string> = {};
  for (const field of Object.keys(values) as FieldId[]) {
    const value = values[field] ?? "";
    const keys = contractFields[field].tokens;
    if (contractFields[field].type !== "date") {
      tokens[keys[0]] = value;
      continue;
    }
    const parts = dateParts(value);
    const formatted = {
      signed: [parts.day, parts.namedMonth, parts.month, parts.year],
      start: [parts.day, parts.namedMonth, parts.year],
      end: [parts.numeric, `${parts.day} ${parts.namedMonth} ${parts.year}`],
    };
    const replacements = field === "signed" || field === "start" || field === "end" ? formatted[field] : [parts.numeric];
    keys.forEach((key, index) => { tokens[key] = replacements[index]; });
  }
  return tokens;
}

export async function makeContractDocument(template: ContractTemplate, values: Partial<Record<FieldId, string>>) {
  const file = path.join(process.cwd(), "src/lib/contracts/templates", template.id + ".docx");
  const document = await JSZip.loadAsync(await readFile(file));
  const tokens = tokensFor(values);
  const seen = new Set<string>();
  const partPattern = /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/;
  for (const part of Object.values(document.files).filter((entry) => partPattern.test(entry.name))) {
    const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
    for (const paragraph of Array.from(xml.getElementsByTagNameNS(WORD, "p"))) {
      const texts = Array.from(paragraph.getElementsByTagNameNS(WORD, "t")).filter((node) => {
        let parent = node.parentNode;
        while (parent && !(parent.nodeType === 1 && parent.namespaceURI === WORD && parent.localName === "p")) {
          parent = parent.parentNode;
        }
        return parent === paragraph;
      });
      const source = texts.map((node) => node.textContent ?? "").join("");
      const matches = [...source.matchAll(/<([^<>\n]{1,60})>/g)].reverse();
      for (const match of matches) {
        const key = match[1];
        if (!Object.hasOwn(tokens, key)) throw new Error("Неизвестное поле шаблона");
        seen.add(key);
        const start = match.index;
        const end = start + match[0].length;
        let offset = 0;
        for (const node of texts) {
          const text = node.textContent ?? "";
          const limit = offset + text.length;
          if (start < limit && end > offset) {
            const replacement = offset <= start && start < limit ? tokens[key] : "";
            const result = text.slice(0, Math.max(0, start - offset)) + replacement + text.slice(Math.max(0, end - offset));
            node.textContent = result;
            if (/^\s|\s$/.test(result)) node.setAttributeNS(XML, "xml:space", "preserve");
          }
          offset = limit;
        }
      }
    }
    document.file(part.name, new XMLSerializer().serializeToString(xml));
  }
  if (template.tokens.some((token) => !seen.has(token))) throw new Error("Шаблон договора повреждён");
  return document.generateAsync({ type: "base64", compression: "DEFLATE" });
}
