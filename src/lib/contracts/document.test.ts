import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { makeContractDocument, parseContractValues } from "./document";
import { contractFields, contractTemplates, fieldsFor } from "./model";

describe("Word contracts", () => {
  it.each(contractTemplates.map((template) => [template.label, template] as const))(
    "fills each field and generates a macro-free .docx for %s",
    async (_label, template) => {
      const input = Object.fromEntries(fieldsFor(template).map((field) => [
        field,
        contractFields[field].type === "date"
          ? field === "end" ? "2027-01-31" : "2027-01-01"
          : field === "surname" ? "Тестов & Сын" : "Данные",
      ]));
      const values = parseContractValues(template, input);
      expect(values).not.toBeNull();
      const zip = await JSZip.loadAsync(await makeContractDocument(template, values!), { base64: true });
      const types = await zip.file("[Content_Types].xml")!.async("string");
      const document = await zip.file("word/document.xml")!.async("string");
      expect(types).toContain("wordprocessingml.document.main+xml");
      expect(types).not.toContain("macroEnabled");
      expect(Object.keys(zip.files).some((entry) => /vba|activex|embedding/i.test(entry))).toBe(false);
      expect(document).toContain("Тестов &amp; Сын");
      expect(document).not.toMatch(/&lt;(День|Дата рождения|Срок числом|Срок словами|Ф)&gt;/);
      expect(document).not.toMatch(/31\.12\.202[56]|31 декабря 202[56]/);
    },
  );

  it("rejects impossible dates and missing required data", () => {
    const template = contractTemplates[0];
    const valid = Object.fromEntries(fieldsFor(template).map((field) => [
      field, contractFields[field].type === "date" ? "2027-01-01" : "Данные",
    ]));
    expect(parseContractValues(template, { ...valid, signed: "2027-02-30" })).toBeNull();
    expect(parseContractValues(template, { ...valid, surname: " " })).toBeNull();
    expect(parseContractValues(template, { ...valid, end: "2026-12-31" })).toBeNull();
    expect(parseContractValues(template, { ...valid, patronymic: "" })?.patronymic).toBe("");
  });
});
