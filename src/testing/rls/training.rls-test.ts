import { afterAll, expect, it } from "vitest";
import { asUserFetch, cleanupTestFixtures, createTestPortalUser, testMarker } from "./client";

const marker = testMarker();
afterAll(async () => { await cleanupTestFixtures(marker); });

function request(user: string, op: string, payload = {}) {
  return asUserFetch(user, "/rpc/portal_training", {
    method: "POST",
    body: JSON.stringify({ op, payload }),
  });
}

it("обучение привязано к текущей сессии, управление и отчёты закрыты для рекрутера", async () => {
  const first = await createTestPortalUser("recruiter", [marker + "-project"], marker + "a");
  const second = await createTestPortalUser("recruiter", [marker + "-project"], marker + "b");
  for (const op of ["report", "list", "publish", "reset", "department"]) {
    expect((await request(first.id, op)).ok).toBe(false);
  }
  const saved = await request(first.id, "save", {
    user: second.id, id: "intro", version: 1,
    state: { status: "later", seen: [], percent: 20, index: 1 },
  });
  expect(saved.ok).toBe(true);
  async function intro(user: string) {
    const response = await request(user, "load");
    expect(response.ok).toBe(true);
    return (await response.json()).find((c: { id: string }) => c.id === "intro");
  }
  expect((await intro(first.id)).state.percent).toBe(20);
  expect((await intro(second.id)).state).toBeNull();
  const direct = await asUserFetch(second.id, "/training_progress?select=*");
  if (direct.ok) expect(await direct.json()).toEqual([]);
  else expect([401, 403, 404]).toContain(direct.status);
});
