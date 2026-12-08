import { describe,it,expect } from "vitest";
import { searchMaterials,paragraphs,type Material } from "./knowledgeModel";
const row:Material={id:"1",title:"Скрипт Самокат",category:"scripts",project:"Самокат",project_option_id:null,body:"Расчёт дохода",source_url:"",source_note:"",archived:false,created_at:"",updated_at:""};
describe("knowledge search",()=>{
 it("searches body and normalizes ё",()=>expect(searchMaterials([row],"самокат расчет","scripts","Самокат",false)).toEqual([row]));
 it("separates archive",()=>expect(searchMaterials([{...row,archived:true}],"","","",false)).toEqual([]));
 it("normalizes source paragraph separators",()=>expect(paragraphs("A\r\nB\u000bC")).toEqual(["A","B","C"]));
});
