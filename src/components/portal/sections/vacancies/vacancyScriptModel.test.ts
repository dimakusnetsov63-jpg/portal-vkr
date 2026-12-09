import {describe,it,expect} from "vitest";
import {linkedScripts,scriptRateCompatible,tariffInterviewValues,offerText} from "./vacancyScriptModel";
import type {CatalogMaterial} from "../knowledge/knowledgeCatalog";
import type {RateWithCard} from "../rates/rateMetrics";
const script={id:"1491ac2b-cb5a-4c22-b1a1-a0624bfca9c3",project:"Самокат",title:"Велокурьер",category:"scripts",archived:false,has_body:true} as CatalogMaterial;
const selected={card:{project:"Самокат",city:"Москва",legal_entity:"Экспресс Плюс",payroll_banks:["ВТБ"]},rate:{position:"вело-курьер",shift_hours:12,rate_hour:100,rate_piece:60,pieces_per_shift:48,rate_shift:2400,surcharge_per_shift:940,shifts_per_week:4,shifts_per_month:15,schedule:"flexible",unit:"hour_order"}} as RateWithCard;
describe("vacancy scripts",()=>{
 it("selects only active scripts for the exact project, never a rotation or collector alias",()=>{expect(linkedScripts([script,{...script,archived:true},{...script,project:"Самокат Вахта"}],"Самокат")).toEqual([script]);expect(linkedScripts([script],"Сборщик_Самокат_")).toEqual([]);});
 it("rejects a kitchen script for a courier rate",()=>expect(scriptRateCompatible({...script,id:"25861ced-9f31-4d9a-a018-0bf8f4696f2c"},selected)).toBe(false));
 it("rejects a picker rate for a courier script",()=>expect(scriptRateCompatible(script,{...selected,rate:{...selected.rate,position:"Сборщик"}})).toBe(false));
 it("prefills current income without inventing undefined values",()=>{expect(scriptRateCompatible(script,selected)).toBe(true);const v=tariffInterviewValues(selected);expect(v.city).toBe("Москва");expect(v.shiftIncome).toBe("7420");expect(v.monthly).toBe("111300");expect(v.weekIncome).toBe("29680");expect(offerText(v)).toContain("За месяц: 111300 ₽");});
});
