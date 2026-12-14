import { describe, expect, it, vi } from "vitest";
import { validatedReads } from "./validatedReads";

describe("server-validated read cache", () => {
  const signal = new AbortController().signal;
  const decode = (rows: unknown[]) => rows as string[];

  it("only reuses the result after confirmation; a new visible set replaces it even if empty", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ version: "a", rows: ["Москва"] })
      .mockResolvedValueOnce({ version: "a", rows: null })
      .mockResolvedValueOnce({ version: "b", rows: [] });
    const cache = validatedReads(1, fetch, decode);
    const first = await cache.read("", signal);
    expect(await cache.read("", signal)).toBe(first);
    expect(fetch).toHaveBeenLastCalledWith("", "a", signal);
    expect(await cache.read("", signal)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("rejects a network failure or invalid confirmation instead of returning old rows", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ version: "a", rows: ["1"] })
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ version: "b", rows: null });
    const cache = validatedReads(1, fetch, decode);
    await cache.read("day", signal);
    await expect(cache.read("day", signal)).rejects.toThrow("network");
    await expect(cache.read("day", signal)).rejects.toThrow("Неполный");
  });

  it("isolates sessions and dates, bounds memory and invalidates on clear", async () => {
    const fetch = vi.fn(async (key:string, known?:string) => ({version:key,rows:known?null:[key]}));
    const cache = validatedReads(2, fetch, decode);
    for (const key of ["1","2","1","3","2"]) await cache.read(key,signal);
    expect(fetch.mock.calls.map(c=>c[1])).toEqual([undefined,undefined,"1",undefined,undefined]);
    await validatedReads(2,fetch,decode).read("2",signal);
    expect(fetch).toHaveBeenLastCalledWith("2",undefined,signal);
    cache.clear();
    await cache.read("2",signal);
    expect(fetch).toHaveBeenLastCalledWith("2",undefined,signal);
  });

  it("discards a response arriving after unmount or a change of access", async () => {
    const fetch = vi.fn(async () => ({version:"v",rows:["1"]}));
    const cache = validatedReads(1,fetch,decode);
    const result = cache.read("",signal);
    cache.clear();
    await expect(result).rejects.toMatchObject({name:"AbortError"});
    const controller = new AbortController();
    const other = cache.read("",controller.signal);
    controller.abort();
    await expect(other).rejects.toMatchObject({name:"AbortError"});
    await cache.read("",signal);
    expect(fetch).toHaveBeenLastCalledWith("",undefined,signal);
  });
});
