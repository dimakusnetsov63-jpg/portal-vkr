import {describe,expect,it} from "vitest";
import {legacyMetric} from "./managerSourceModel";
describe("исходные показатели координаторов",()=>{
 it("воспроизводит исходный неверный знаменатель отдельно от нормализованного блока",()=>{
  const rule={divisor:18,terms:[{fromRow:2,toRow:6,answer:"Да",points:3}]};
  const rows=new Map([2,3,4,5,6].map(row=>[row,2] as const));
  expect(legacyMetric(rule,rows)).toBeCloseTo(15/18);
 });
 it("не подменяет удалённый критерий нулевой оценкой",()=>{
  expect(legacyMetric({divisor:3,terms:[{fromRow:2,toRow:2,answer:"Да",points:3}]},new Map())).toBeNull();
 });
});
