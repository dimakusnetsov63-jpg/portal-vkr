import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.1.3";
const issuer = "https://token.actions.githubusercontent.com";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const repo = "dimakusnetsov63-jpg/portal-vkr";
Deno.serve(async (req) => {
  const deny = () => new Response("Forbidden", { status: 403 });
  if (req.method !== "POST") return deny();
  try {
    const { payload: p } = await jwtVerify(
      (req.headers.get("authorization") ?? "").replace(/^Bearer /i, ""),
      keys,
      {
        issuer,
        audience: "lavka-forecast",
        algorithms: ["RS256"],
        maxTokenAge: "5m",
      },
    );
    if (
      p.repository_id !== "1306579238" ||
      p.repository !== repo ||
      p.ref !== "refs/heads/main" ||
      p.workflow_ref !==
        repo + "/.github/workflows/lavka-ml.yml@refs/heads/main" ||
      !["push", "schedule", "workflow_dispatch"].includes(String(p.event_name))
    )
      return deny();
  } catch {
    return deny();
  }
  const body = await req.json();
  const submit = Array.isArray(body?.forecasts);
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) return new Response("Configuration unavailable", { status: 503 });
  const url =
    Deno.env.get("SUPABASE_URL") +
    "/rest/v1/rpc/" +
    (submit ? "lavka_submit_ml" : "lavka_training_input");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(
      submit ? { base: body.base, forecasts: body.forecasts } : {},
    ),
  });
  if (!response.ok)
    return new Response("Training operation failed", { status: 502 });
  return Response.json(await response.json(), {
    headers: { "Cache-Control": "no-store" },
  });
});
