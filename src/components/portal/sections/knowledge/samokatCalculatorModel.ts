import type { RateRow } from "@/lib/supabase/rates.types";
import { incomePerShift, incomePerWeek, incomePerMonth, type RateWithCard } from "../rates/rateMetrics";

export function isSamokatCalculator(material:{title:string;project:string;category:string;archived:boolean}){
 return !material.archived&&material.category==="reference"&&material.project.trim().toLowerCase()==="самокат"&&/калькулятор.*курьер/iu.test(material.title);
}
export function courierRates(rows:RateWithCard[]){
 return rows.filter(({rate,card})=>card.project.trim().toLowerCase()==="самокат"&&/курьер/iu.test(rate.position))
  .sort((a,b)=>a.card.city.localeCompare(b.card.city,"ru")||a.rate.position.localeCompare(b.rate.position,"ru")||a.card.legal_entity.localeCompare(b.card.legal_entity,"ru")||a.rate.id.localeCompare(b.rate.id));
}
export function extraValue(rate:RateRow,label:string):string|null{
 return rate.extras?.find(x=>x.label.trim().toLowerCase()===label.toLowerCase())?.value?.trim()||null;
}
export function calculateCourier(rate:RateRow,hours:number,days:number){
 if(!Number.isInteger(hours)||hours<1||hours>16||!Number.isInteger(days)||days<1||days>7||!Number.isFinite(rate.shift_hours)||rate.shift_hours<=0)return null;
 // Portal rate includes the estimated piece part, fixed amount and average surcharge.
 // Extra fields are informational; do not add them a second time.
 const standard=incomePerShift(rate);
 const base=standard-(rate.surcharge_per_shift??0);
 const daily=standard/rate.shift_hours*hours;
 const weekly=daily*days;
 // The reference spreadsheet uses exactly four weeks for custom schedules.
 return {base,standard,standardWeek:incomePerWeek(rate),standardMonth:incomePerMonth(rate),daily,weekly,monthly:weekly*4,monthHours:hours*days*4,stopsPerHour:rate.pieces_per_shift==null?null:rate.pieces_per_shift/rate.shift_hours};
}
