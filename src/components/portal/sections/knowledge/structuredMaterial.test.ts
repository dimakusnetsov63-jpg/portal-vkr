import {describe,it,expect} from "vitest";
import {paragraphs} from "./knowledgeModel";
import {structuredSections,sectionMatches,lineKind,materialCount} from "./structuredMaterial";
describe("structured knowledge reader",()=>{
 it("preserves every line, including adjacent headings",()=>{
  const body="Введение\nНИЗКАЯ ЗП:\nНЕ ХОЧЕТ ОТПРАВЛЯТЬ ФОТО ДОКУМЕНТОВ:\nОтвет из источника\n"+Array.from({length:50},(_,i)=>"строка "+i).join("\n");
  const parts=structuredSections({title:"Возражения",category:"objections",body});
  expect(parts.flatMap(p=>[p.heading,...p.lines].filter(Boolean))).toEqual(paragraphs(body));
  expect(parts[1].title).toBe("НИЗКАЯ ЗП:");
 });
 it("keeps an entire message in its project card",()=>{
  const p=structuredSections({title:"ШАБЛОНЫ СМС",category:"messages",body:"Самокат (велокурьер)\nЗдравствуйте, Иван!\n🔥 УСЛОВИЯ🔥\n- График\nСамокат (ВАХТА)\nСледующее сообщение"});
  expect(p.length).toBe(2);expect(p[0].lines).toEqual(["Здравствуйте, Иван!","🔥 УСЛОВИЯ🔥","- График"]);
 });
 it("searches inside topic without removing context",()=>{
  const p=structuredSections({title:"Документы",category:"documents",body:"РФ\nДействующий паспорт\nИНН"});
  expect(sectionMatches(p[0],"паспорт инн")).toBe(true);
 });
 it("styles source comparison labels and safe links",()=>{
  expect(lineKind("Нельзя: Зарплата")).toBe("forbidden");expect(lineKind("Можно: Доход")).toBe("allowed");expect(lineKind("https://drive.google.com/")).toBe("link");
 });
 it("declines the count correctly",()=>{
  expect(materialCount(1)).toBe("1 материал");expect(materialCount(4)).toBe("4 материала");expect(materialCount(11)).toBe("11 материалов");expect(materialCount(21)).toBe("21 материал");
 });
});
