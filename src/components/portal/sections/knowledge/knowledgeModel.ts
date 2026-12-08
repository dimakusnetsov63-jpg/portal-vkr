import type { Database } from "@/lib/supabase/database.types";
export type Material = Database["public"]["Tables"]["knowledge_materials"]["Row"];
export const CATEGORIES = [
 ["scripts","Скрипты"],["objections","Возражения"],["messages","Шаблоны сообщений"],["documents","Документы и оформление"],["rules","Регламенты"],["training","Обучение"],["reference","Справочные материалы"]
] as const;
export function searchMaterials(rows: Material[], query: string, category: string, project: string, archived: boolean) {
 const terms = query.toLowerCase().replace(/ё/g,"е").trim().split(/\s+/).filter(Boolean);
 return rows.filter(r => r.archived === archived && (!category || r.category === category) && (!project || r.project === project) && terms.every(t => [r.title,r.project,r.body,r.source_note].join(" ").toLowerCase().replace(/ё/g,"е").includes(t)));
}
export function paragraphs(body:string) { return body.replace(/\r\n?/g,"\n").replace(/\u000b/g,"\n").split(/\n+/).map(x=>x.trim()).filter(Boolean); }
