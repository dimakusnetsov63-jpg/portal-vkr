import {describe,it,expect} from "vitest";
import {personalize,scriptSections} from "./scriptModel";
describe("script personalization",()=>{
 it("distinguishes candidate and recruiter",()=>expect(personalize("[Имя], добрый день! Меня зовут [Имя].",{candidate:"Анна",recruiter:"Дмитрий"})).toBe("Анна, добрый день! Меня зовут Дмитрий."));
 it("uses explicit names",()=>expect(personalize("[Имя кандидата], меня зовут [Ваше имя]",{candidate:"Анна",recruiter:"Дмитрий"})).toBe("Анна, меня зовут Дмитрий"));
 it("does not fill unrelated blank or change historical figures",()=>expect(personalize("Доход ___ и 1000 ₽",{monthly:"5000"})).toBe("Доход ___ и 1000 ₽"));
 it("keeps patent role separate from requested position",()=>expect(personalize("[название должности]",{position:"Курьер"})).toBe("[название должности]"));
 it("distinguishes two income values",()=>expect(personalize("в среднем [сумма], за смену примерно [сумма]",{average:"100",shiftIncome:"2000"})).toBe("в среднем 100, за смену примерно 2000"));
 it("preserves source content in grouped stages",()=>expect(scriptSections("Текст\nПриветствие👋\nДобрый день\nОФОРМЛЕНИЕ\nДокументы")).map(x=>x.lines)).toEqual([["Текст"],["Добрый день"],["Документы"]]));
});
