import { describe, it, expect } from "vitest";
import {
  editParts,
  movePart,
  newPart,
  plainBody,
  readParts,
  safeImage,
  safeLink,
  trashChange,
  inTrash,
  writeParts,
} from "./richMaterial";
describe("Редактор базы знаний", () => {
  it("сохраняет каждую подпись и картинку из старого документа", () => {
    const body = Array.from(
      { length: 44 },
      (_, i) =>
        "📎 Подпись " + i + "\n![Рисунок](/knowledge/obrazcy/" + i + ".jpg)",
    ).join("\n");
    const parts = editParts({
      title: "Образцы документов",
      category: "documents",
      body,
    });
    expect(parts).toHaveLength(44);
    const saved = readParts(writeParts(parts))!;
    expect(saved).toEqual(parts);
    saved.forEach(({ title, doc }, i) => {
      expect(title).toBe("Подпись " + i);
      expect(doc.content?.[0].attrs?.src).toBe(
        "/knowledge/obrazcy/" + i + ".jpg",
      );
    });
  });
  it("не разбивает вручную созданные разделы по распознанным заголовкам", () => {
    const part = newPart("Свой этап");
    part.doc.content = [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Приветствие", marks: [{ type: "bold" }] },
        ],
      },
    ];
    const body = writeParts([part]);
    expect(editParts({ title: "Интервью", category: "scripts", body })).toEqual(
      [part],
    );
    expect(plainBody(body)).toBe("Свой этап\nПриветствие");
  });
  it("оставляет текст для подстановки переменных и копирования", () => {
    const body = "Приветствие\nДобрый день, [имя]!\nДокументы\nПаспорт";
    expect(
      editParts({ title: "Тест", category: "scripts", body }).map(
        (p) => p.title,
      ),
    ).toEqual(["Приветствие", "Документы"]);
    expect(plainBody(body)).toBe(body);
  });
  it("не меняет порядок в исходном массиве при перемещении", () => {
    const before = ["А", "Б", "В"];
    expect(movePart(before, 2, 0)).toEqual(["В", "А", "Б"]);
    expect(before).toEqual(["А", "Б", "В"]);
  });
  it.each([true, false])(
    "восстанавливает признак архива %s и примечание",
    (archived) => {
      const row = { archived, source_note: "Замечание" };
      const trash = trashChange(row);
      expect(inTrash(row)).toBe(false);
      expect(inTrash(trash)).toBe(true);
      expect(trashChange(trash)).toEqual(row);
    },
  );
  it("блокирует небезопасные ссылки и картинки", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,test",
      "//external.test",
      "/\\external.test",
      "data:image/svg+xml;base64,YQ==",
    ]) {
      expect(safeImage(bad)).toBe(false);
      expect(safeLink(bad)).toBe(false);
    }
    expect(safeImage("data:image/png;base64,YQ==")).toBe(true);
    expect(safeLink("https://example.com")).toBe(true);
    expect(readParts("VKR:sections:1\n[{}]")).toBeNull();
  });
});
