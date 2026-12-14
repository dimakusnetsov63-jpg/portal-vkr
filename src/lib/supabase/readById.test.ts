import { describe, expect, it, vi } from "vitest";
import { readById } from "./readById";

describe("readById", () => {
  it.each([0, 620, 1000, 2716])("reads %i rows once in order", async size => {
    const data = Array.from({length:size}, (_,i)=>({id:String(i+1)}));
    const fetch = vi.fn(async (after:string|undefined, limit:number) => {
      const start = after ? Number(after) : 0;
      return data.slice(start, start + limit);
    });
    expect(await readById(fetch,new AbortController().signal)).toEqual(data);
    expect(fetch).toHaveBeenCalledTimes(Math.floor(size/1000)+1);
  });
  it("does not deliver a partial result when the section closes", async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async () => {
      controller.abort();
      return [{id:"1"}];
    });
    await expect(readById(fetch,controller.signal)).rejects.toMatchObject({name:"AbortError"});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("rejects a repeated cursor instead of looping",async () => {
    const page = Array.from({length:1000},(_,i)=>({id:String(i)}));
    await expect(readById(async ()=>page,new AbortController().signal)).rejects.toThrow("страницу");
  });
});
