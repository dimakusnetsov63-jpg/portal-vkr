import { createClient } from "@supabase/supabase-js";
import { canEditSection, canViewSection } from "@/lib/auth/permissions";
import { signPortalJwt } from "@/lib/auth/jwt";
import { getPortalSession } from "@/lib/auth/serverSession";
import type { PortalSession } from "@/lib/auth/session";
import { supabaseEnv } from "@/lib/supabase/env";
import { contractListColumns, type ContractsDatabase } from "@/lib/contracts/database";
import { makeContractDocument, parseContractValues } from "@/lib/contracts/document";
import { contractMime, contractTemplates, templateFitsProject } from "@/lib/contracts/model";

const pageSize = 25;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const noStore = { "Cache-Control": "private, no-store" };

function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

function contractDb(session: PortalSession) {
  return createClient<ContractsDatabase>(supabaseEnv.url(), supabaseEnv.publishableKey(), {
    accessToken: async () => (await signPortalJwt({
      userId: session.user.id,
      sessionId: session.sessionId,
      role: session.user.role,
    })).token,
  });
}

export async function GET(request: Request) {
  const session = await getPortalSession();
  if (!session) return failure("Войдите в портал", 401);
  if (!canViewSection(session.user.permissions, "contracts")) return failure("Нет доступа к договорам", 403);

  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const db = contractDb(session);
  if (id !== null) {
    if (!uuid.test(id)) return failure("Неверный номер записи", 400);
    const { data, error } = await db.from("project_contracts").select("document_base64,party_name").eq("id", id).maybeSingle();
    if (error) return failure("Не удалось загрузить документ", 500);
    if (!data) return failure("Договор не найден", 404);
    const filename = `Договор - ${data.party_name.replace(/[^\p{L}\p{N} .-]/gu, "").slice(0, 100)}.docx`;
    const encodedFilename = encodeURIComponent(filename);
    return new Response(new Uint8Array(Buffer.from(data.document_base64, "base64")), {
      headers: {
        ...noStore,
        "Content-Type": contractMime,
        "Content-Disposition": `attachment; filename="contract.docx"; filename*=UTF-8''${encodedFilename}`,
      },
    });
  }

  const project = params.get("project");
  const page = Number(params.get("page") ?? 0);
  if (!Number.isInteger(page) || page < 0 || page > 1_000_000) return failure("Неверная страница", 400);
  const from = page * pageSize;
  let query = db.from("project_contracts").select(contractListColumns)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + pageSize);
  if (project) query = query.eq("project", project);
  const { data, error } = await query;
  if (error) return failure("Не удалось загрузить договоры", 500);
  return Response.json({ rows: data.slice(0, pageSize), more: data.length > pageSize }, { headers: noStore });
}

export async function POST(request: Request) {
  const session = await getPortalSession();
  if (!session) return failure("Войдите в портал", 401);
  if (!canEditSection(session.user.permissions, "contracts")) return failure("Нет права создавать договоры", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return failure("Неверный формат запроса", 415);

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return failure("Проверьте данные договора", 400);
  const { id, project, templateId, values } = body as Record<string, unknown>;
  if (typeof id !== "string" || !uuid.test(id) || typeof project !== "string" || !project || project.length > 250) {
    return failure("Выберите проект", 400);
  }
  if (session.user.role !== "head" && !session.user.all_projects && !session.user.projects.includes(project)) {
    return failure("Нет доступа к проекту", 403);
  }
  const template = contractTemplates.find((item) => item.id === templateId);
  if (!template || !templateFitsProject(template, project)) return failure("Выберите шаблон для этого проекта", 400);
  const data = parseContractValues(template, values);
  if (!data?.signed || !data.surname || !data.name) return failure("Проверьте заполнение обязательных полей и даты", 400);

  try {
    const db = contractDb(session);
    const lookup = () => db.from("project_contracts").select(contractListColumns).eq("id", id).eq("project", project).maybeSingle();
    const previous = await lookup();
    if (previous.error) return failure("Не удалось проверить сохранение договора", 500);
    if (previous.data) return Response.json(previous.data, { headers: noStore });

    const document = await makeContractDocument(template, data);
    const saved = await db.from("project_contracts").insert({
      id, project, template_label: template.label, party_name: [data.surname, data.name, data.patronymic].filter(Boolean).join(" "),
      signed_on: data.signed, document_base64: document,
    }).select(contractListColumns).single();
    if (!saved.error) return Response.json(saved.data, { status: 201, headers: noStore });
    if (saved.error.code === "23505") {
      const existing = await lookup();
      if (existing.data) return Response.json(existing.data, { headers: noStore });
    }
    if (saved.error.code === "42501") return failure("Проект недоступен для создания договора", 403);
    return failure("Не удалось сохранить договор", 500);
  } catch {
    return failure("Не удалось сформировать договор", 500);
  }
}

export async function DELETE(request: Request) {
  const session = await getPortalSession();
  if (!session) return failure("Войдите в портал", 401);
  if (!canEditSection(session.user.permissions, "contracts")) return failure("Нет права удалять договоры", 403);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !uuid.test(id)) return failure("Неверный номер договора", 400);

  const db = contractDb(session);
  const result = await db.from("project_contracts").delete().eq("id", id).select("id").maybeSingle();
  if (result.error) return failure(result.error.code === "42501" ? "Нет доступа к договору" : "Не удалось удалить договор", result.error.code === "42501" ? 403 : 500);
  if (!result.data) return failure("Договор не найден или уже удалён", 404);
  return new Response(null, { status: 204, headers: noStore });
}
