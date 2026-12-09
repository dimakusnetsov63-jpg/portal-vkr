import {describe,it,expect} from "vitest";
import {sourceScore,evidenceLinks} from "./managerSourceModel";
import type {QualityChecklistTree} from "@/lib/supabase/quality.types";
const tree={groups:[{group:{id:"a"},items:[{id:"a",weight:21,source_rule:{yesPoints:1,partialPoints:10.5}}]},{group:{id:"b"},items:[{id:"b",weight:35,source_rule:{yesPoints:1,partialPoints:17.5}}]},{group:{id:"c"},items:[{id:"c",weight:35,source_rule:{yesPoints:1,partialPoints:17.5}}]},{group:{id:"d"},items:[{id:"d",weight:9,source_rule:{yesPoints:1,partialPoints:0}}]}]} as unknown as QualityChecklistTree;
describe("source manager weighted assessment",()=>{
 it("sum of actual earned points, not equal mean of group percentages",()=>expect(sourceScore(tree,{a:{value:2,note:""},b:{value:1,note:""},c:{value:0,note:""},d:{value:1,note:""}}).total).toBe(38.5));
 it("includes unanswered in fixed denominator",()=>{const r=sourceScore(tree,{a:{value:2,note:""}});expect(r.total).toBe(21);expect(r.maximum).toBe(100);expect(r.unanswered).toBe(3);});
 it("preserves evidence links",()=>expect(evidenceLinks("Запись https://example.com/a\nhttps://example.com/b")).toEqual(["https://example.com/a","https://example.com/b"]));
});
