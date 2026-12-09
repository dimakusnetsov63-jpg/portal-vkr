import {describe,it,expect} from "vitest";
import {personalize,scriptSections} from "./scriptModel";
describe("script personalization",()=>{
 it("distinguishes candidate and recruiter",()=>expect(personalize("[Имя], добрый день! Меня зовут [Имя].",{candidate:"Анна",recruiter:"Дмитрий"})).toBe("Анна, добрый день! Меня зовут Дмитрий."));
 it("uses explicit names",()=>expect(personalize("[Имя кандидата], меня зовут [Ваше имя]",{candidate:"Анна",recruiter:"Дмитрий"})).toBe("Анна, меня зовут Дмитрий"));
 it("does not fill unrelated blank or change historical figures",()=>expect(personalize("Доход ___ и 1000 ₽",{monthly:"5000"})).toBe("Доход ___ и 1000 ₽"));
 it("keeps patent role separate from requested position",()=>expect(personalize("[название должности]",{position:"Курьер"})).toBe("[название должности]"));
 it("distinguishes two income values",()=>expect(personalize("в среднем [сумма], за смену примерно [сумма]",{average:"100",shiftIncome:"2000"})).toBe("в среднем 100, за смену примерно 2000"));
 it("preserves source content in grouped stages",()=>expect(scriptSections("Текст\nПриветствие👋\nДобрый день\nОФОРМЛЕНИЕ\nПеречень документов").map(x=>x.lines)).toEqual([["Текст"],["Добрый день"],["Перечень документов"]]));
 it("fills known live tariff slots without replacing fixed amounts",()=>expect(personalize("при графике ___ выходит ___ смен в месяц, при ставке ___ руб/час это составит ___ руб в месяц. Бонус 5000 рублей.",{schedule:"5/2",shifts:"22",hourRate:"300",monthly:"52800"})).toBe("при графике 5/2 выходит 22 смен в месяц, при ставке 300 руб/час это составит 52800 руб в месяц. Бонус 5000 рублей."));
 it("leaves missing salary slots unchanged",()=>expect(personalize("[доход за месяц]",{hourRate:"200"})).toBe("[доход за месяц]"));
 it("keeps adjacent headings",()=>expect(scriptSections("Приветствие\nОФОРМЛЕНИЕ\nДокументы").map(x=>x.title)).toEqual(["Приветствие","ОФОРМЛЕНИЕ","Документы"]));
 it("does not fill an empty recruiter slot with candidate name",()=>expect(personalize("Меня зовут [Имя].",{candidate:"Анна"})).toBe("Меня зовут [Имя]."));
});
