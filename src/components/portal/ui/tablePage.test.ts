import {describe,it,expect} from "vitest";
import {tablePage} from "./tablePage";
describe("table rendering window",()=>{
 it("limits the initial tariff table to fifty rows",()=>expect(tablePage(2690,1)).toEqual({page:1,count:54,start:0,end:50}));
 it("never drops the last rows",()=>expect(tablePage(2690,54)).toEqual({page:54,count:54,start:2650,end:2690}));
 it("clamps after a deletion",()=>expect(tablePage(49,2)).toEqual({page:1,count:1,start:0,end:49}));
 it("handles an empty result",()=>expect(tablePage(0,5)).toEqual({page:1,count:1,start:0,end:0}));
});
