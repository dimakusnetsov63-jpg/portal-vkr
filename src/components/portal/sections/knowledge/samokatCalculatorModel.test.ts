import {describe,it,expect} from "vitest";
import type {RateRow,RateCardRow} from "@/lib/supabase/rates.types";
import {calculateCourier,courierRates,isSamokatCalculator,SAMOKAT_CALCULATOR_SOURCE} from "./samokatCalculatorModel";
const rate={id:"r",position:"вело-курьер",shift_hours:12,rate_hour:100,rate_piece:60,pieces_per_shift:48,rate_shift:2400,surcharge_per_shift:940,shifts_per_week:4,shifts_per_month:15,bonus_per_month:null,extras:[{id:"1",label:"Доплата за вес",value:"50"}]} as RateRow;
describe("Samokat calculator",()=>{
 it("matches the portal's standard rate and reference formula without duplicate extras",()=>{
  const m=calculateCourier(rate,12,4)!;expect(m.standard).toBe(7420);expect(m.base).toBe(6480);expect(m.standardWeek).toBe(29680);expect(m.standardMonth).toBe(111300);expect(m.monthly).toBe(118720);
 });
 it("scales all shift components before multiplying by 4 weeks",()=>{
  const m=calculateCourier({...rate,rate_hour:170,rate_piece:55},5,7)!;expect(m.daily).toBeCloseTo(3341.6666667);expect(m.weekly).toBeCloseTo(23391.6666667);expect(m.monthly).toBeCloseTo(93566.6666667);expect(m.monthHours).toBe(140);
 });
 it("handles changed base duration and no surcharge",()=>expect(calculateCourier({...rate,shift_hours:8,rate_piece:null,pieces_per_shift:null,rate_shift:null,surcharge_per_shift:null},4,2)?.daily).toBe(400));
 it("rejects out-of-range schedules",()=>{expect(calculateCourier(rate,17,4)).toBeNull();expect(calculateCourier(rate,12,0)).toBeNull();});
 it("excludes pickers and shift projects",()=>{
  const card={id:"c",project:"Самокат",city:"Москва",legal_entity:""} as RateCardRow;
  expect(courierRates([{rate,card},{rate:{...rate,position:"Сборщик"},card},{rate,card:{...card,project:"Самокат Вахта"}}])).toEqual([{rate,card}]);
 });
 it("matches only the intended reference material",()=>{
  const m={category:"reference",source_url:SAMOKAT_CALCULATOR_SOURCE+"/edit?gid=349755071",archived:false};
  expect(isSamokatCalculator(m)).toBe(true);expect(isSamokatCalculator({...m,archived:true})).toBe(false);expect(isSamokatCalculator({...m,source_url:SAMOKAT_CALCULATOR_SOURCE+"fake"})).toBe(false);
 });
});
