import type {Database} from "@/lib/supabase/database.types";
import {createClient} from "@/lib/supabase/client";
import type {Material} from "./knowledgeModel";
export type CatalogMaterial=Database["public"]["Functions"]["knowledge_catalog"]["Returns"][number];
export function catalogEntry(material:Material):CatalogMaterial{
 const {body,...meta}=material;
 return {...meta,has_body:body!==""};
}
export async function listKnowledgeCatalog(query=""):Promise<CatalogMaterial[]>{
 const db=createClient(),rows:CatalogMaterial[]=[];
 for(let offset=0;;offset+=100){
  const {data,error}=await db.rpc("knowledge_catalog",{p_query:query}).range(offset,offset+99);
  if(error)throw error;
  rows.push(...data);if(data.length<100)break;
 }
 return rows;
}
export function normalizedQuery(query:string){return query.toLowerCase().replace(/ё/g,"е").trim().replace(/\s+/g," ");}
export function filterCatalog(rows:CatalogMaterial[],ids:Set<string>|null,category:string,project:string,archived:boolean){
 return rows.filter(r=>r.archived===archived&&(!category||r.category===category)&&(!project||r.project===project)&&(!ids||ids.has(r.id)));
}
