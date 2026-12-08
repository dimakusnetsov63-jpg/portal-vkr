import {describe,it,expect} from "vitest";
import {capacity,isLeadershipRole,normalizeRosterRow,rosterRows,rosterJson,daysInMonth,shiftMonth,shiftWeight,calendarEvent,type RosterRow} from "./staffModel";
const row=(quota:RosterRow["quota"],days:string[]):RosterRow=>({key:quota,name:"Тест",role:"Сотрудник",hours:"8-20",group:"recruitment",quota,days});
describe("staff schedule",()=>{
 it("uses the source's December quotas and excludes other workers",()=>expect(capacity([row("recruiter",["1"]),row("recruiter",["1"]),row("manager",["1"]),row("none",["1"])],0,{recruiter_quota:50,manager_quota:10,reserve:70})).toEqual({recruiters:2,managers:1,kc:100,om:30,mp:10,total:40}));
 it("excludes every leadership role even with a mistakenly assigned quota",()=>{
  const roles=["Старший МП","Ведущий Менеджер","Ведущий Рекрутер","Ведущий МП Томск","Рук.","Руководитель","Директор"];
  const rows=roles.map(role=>({...row("recruiter",["1"]),role}));
  rows.push({...row("manager",["1"]),role:"Рекрутер",group:"leadership"});
  expect(roles.every(isLeadershipRole)).toBe(true);
  expect(capacity(rows,0,{recruiter_quota:50,manager_quota:10,reserve:70})).toEqual({recruiters:0,managers:0,kc:0,om:0,mp:0,total:0});
  expect(rows.map(normalizeRosterRow).every(r=>r.group==="leadership"&&r.quota==="none")).toBe(true);
  expect(rosterRows(rosterJson(rows)).every(r=>r.group==="leadership"&&r.quota==="none")).toBe(true);
 });
 it("ignores absence codes and supports half shifts",()=>{expect(shiftWeight("БС")).toBe(0);expect(shiftWeight("0,5")).toBe(.5);expect(shiftWeight("50")).toBe(0);});
 it("never shows negative lead capacity",()=>expect(capacity([],0,{recruiter_quota:50,manager_quota:10,reserve:70}).total).toBe(0));
 it("handles calendar rollover and leap years",()=>{expect(shiftMonth("2026-12-01",1)).toBe("2027-01-01");expect(daysInMonth("2028-02-01")).toBe(29);});
 it("generates a draft calendar event with actual shift hours",()=>expect(new URL(calendarEvent("2026-12-01",8,row("recruiter",["1"]))).searchParams.get("dates")).toBe("20261208T080000/20261208T200000"));
});
