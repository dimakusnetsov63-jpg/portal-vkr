import type {Database,Json} from "@/lib/supabase/database.types";
export type Employee=Database["public"]["Tables"]["staff_directory"]["Row"];
export type Month=Database["public"]["Tables"]["staff_schedule_months"]["Row"];
export type Group="recruitment"|"realization"|"leadership"|"other"|"belarus";
export type RosterRow={key:string;name:string;role:string;hours:string;group:Group;quota:"recruiter"|"manager"|"none";days:string[];sourceRow?:number;plan?:string;fact?:string};
export type SourceMetric={label:string;days:string[]};
export const GROUPS:[Group,string][]=[["recruitment","Группа подбора · КЦ"],["realization","Отдел реализации · МП"],["belarus","Беларусь"],["leadership","Руководители"],["other","Другие сотрудники"]];
export function monthKey(date=new Date()){return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-01";}
export function daysInMonth(month:string){const [y,m]=month.split("-").map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();}
export function shiftMonth(month:string,delta:number){const [y,m]=month.split("-").map(Number);const d=new Date(Date.UTC(y,m-1+delta,1));return d.toISOString().slice(0,10);}
export function monthLabel(month:string){return new Date(month+"T00:00:00Z").toLocaleDateString("ru-RU",{year:"numeric",month:"long",timeZone:"UTC"});}
export function weekday(month:string,day:number){return new Date(month.slice(0,8)+String(day).padStart(2,"0")+"T00:00:00Z").getUTCDay();}
export function isLeadershipRole(role:string){return /^(ведущ(ий|ая|ие)|старш(ий|ая|ие)|руководител|рук\.?($|\s)|начальник|директор)/iu.test(role.trim());}
export function isLeadership(row:Pick<RosterRow,"group"|"role">){return row.group==="leadership"||isLeadershipRole(row.role);}
export function normalizeRosterRow(row:RosterRow):RosterRow{return isLeadership(row)?{...row,group:"leadership",quota:"none"}:row;}
export function rosterRows(json:Json):RosterRow[]{return Array.isArray(json)?(json.filter(x=>x&&typeof x==="object"&&!Array.isArray(x)&&typeof x.key==="string"&&Array.isArray(x.days)) as unknown as RosterRow[]).map(normalizeRosterRow):[];}
export function sourceMetrics(json:Json):SourceMetric[]{return Array.isArray(json)?json.filter(x=>x&&typeof x==="object"&&!Array.isArray(x)&&typeof x.label==="string"&&Array.isArray(x.days)) as unknown as SourceMetric[]:[];}
export function rosterJson(rows:RosterRow[]):Json{return rows.map(normalizeRosterRow) as unknown as Json;}
export function shiftWeight(value:string){const s=value.trim().replace(",",".");return /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(s)?Number(s):0;}
export function working(value:string,legacy=false){return shiftWeight(value)>0||(legacy&&/^\d+(?:[,.]\d+)?$/.test(value.trim())&&Number(value.replace(",","."))>0);}
export function capacity(rows:RosterRow[],day:number,m:Pick<Month,"recruiter_quota"|"manager_quota"|"reserve">){
 const recruiters=rows.filter(r=>!isLeadership(r)&&r.quota==="recruiter").reduce((n,r)=>n+shiftWeight(r.days[day]??""),0);
 const managers=rows.filter(r=>!isLeadership(r)&&r.quota==="manager").reduce((n,r)=>n+shiftWeight(r.days[day]??""),0);
 const kc=recruiters*m.recruiter_quota,om=Math.max(0,kc-m.reserve),mp=managers*m.manager_quota;
 return {recruiters,managers,kc,om,mp,total:om+mp};
}
export function calendarEvent(month:string,day:number,row:RosterRow){
 const date=month.slice(0,8)+String(day).padStart(2,"0");
 const next=new Date(date+"T00:00:00Z");next.setUTCDate(next.getUTCDate()+1);
 const plain=(s:string)=>s.replaceAll("-","");
 const match=row.hours.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?$/);
 let dates=plain(date)+"/"+plain(next.toISOString().slice(0,10));
 if(match){const [,a,am="00",b,bm="00"]=match;const start=Number(a)*60+Number(am),end=Number(b)*60+Number(bm);if(start<1440&&end<1440&&start>=0&&end>=0&&Number(am)<60&&Number(bm)<60){dates=plain(date)+"T"+a.padStart(2,"0")+am+"00/"+plain(end<=start?next.toISOString().slice(0,10):date)+"T"+b.padStart(2,"0")+bm+"00";}}
 return "https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:"ВКР — смена "+row.name,dates,details:row.role+" · "+row.hours}).toString();
}
export function monthCalendar(month:string){const [y,m]=month.split("-");return "https://calendar.google.com/calendar/u/0/r/month/"+y+"/"+Number(m)+"/1";}
