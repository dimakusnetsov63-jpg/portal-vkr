import {describe,it,expect} from "vitest";
import {catalogEntry,filterCatalog,normalizedQuery} from "./knowledgeCatalog";
import type {Material} from "./knowledgeModel";
const original:Material={id:"a",title:"Сценарий",category:"scripts",project:"Самокат",project_option_id:null,source_url:"",source_note:"",archived:false,created_at:"",updated_at:"",body:"Проверка содержимого"};
describe("knowledge catalog",()=>{
 it("does not copy body into catalog",()=>{const c=catalogEntry(original);expect(c.has_body).toBe(true);expect("body" in c).toBe(false);});
 it("preserves archive, project and server search filters",()=>{const a=catalogEntry(original),b={...a,id:"b",archived:true};expect(filterCatalog([a,b],new Set(["a","b"]),"scripts","Самокат",false)).toEqual([a]);expect(filterCatalog([a,b],new Set(["b"]),"","",false)).toEqual([]);});
 it("normalizes whitespace and ё",()=>expect(normalizedQuery("  РасчЁт   Дохода  ")).toBe("расчет дохода"));
});
