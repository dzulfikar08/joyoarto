import { describe, expect, test } from "bun:test";

import { allProductsLoaded, loadProducts } from "./apple-products";

const IDS = ["pro.monthly", "pro.yearly"] as const;
const p = (id: string) => ({ id, displayPrice: "$1" });
const noSleep = { sleep: async () => {}, delaysMs: [1, 1, 1] };

describe("loadProducts", () => {
  test("one request when StoreKit returns both", async () => {
    const calls: string[][] = [];
    const r = await loadProducts(IDS, async (ids) => (calls.push(ids), ids.map(p)), noSleep);
    expect(r.attempts).toBe(1);
    expect(calls).toEqual([["pro.monthly", "pro.yearly"]]);
    expect(allProductsLoaded(r.byId)).toBe(true);
  });

  test("retries an empty answer, then asks only for what is missing", async () => {
    const answers = [[], [p("pro.yearly")], [p("pro.monthly")]];
    const calls: string[][] = [];
    const r = await loadProducts(IDS, async (ids) => (calls.push(ids), answers.shift() ?? []), noSleep);
    expect(calls).toEqual([["pro.monthly", "pro.yearly"], ["pro.monthly", "pro.yearly"], ["pro.monthly"]]);
    expect(r.byId["pro.monthly"]?.id).toBe("pro.monthly");
    expect(r.byId["pro.yearly"]?.id).toBe("pro.yearly");
  });

  test("an error then a good answer is a success", async () => {
    let n = 0;
    const r = await loadProducts(IDS, async (ids) => {
      if (n++ === 0) throw new Error("network");
      return ids.map(p);
    }, noSleep);
    expect(allProductsLoaded(r.byId)).toBe(true);
    expect(r.attempts).toBe(2);
  });

  test("gives up after the delays with nulls (no error) when StoreKit keeps answering empty", async () => {
    const r = await loadProducts(IDS, async () => [], noSleep);
    expect(r.attempts).toBe(4);
    expect(r.byId).toEqual({ "pro.monthly": null, "pro.yearly": null });
    expect(allProductsLoaded(r.byId)).toBe(false);
  });

  test("throws the last error when every attempt failed", async () => {
    let n = 0;
    await expect(loadProducts(IDS, async () => { throw new Error(`fail ${++n}`); }, noSleep)).rejects.toThrow("fail 4");
  });

  test("ignores products it did not ask for and nulls", async () => {
    const r = await loadProducts(IDS, async () => [p("other"), null, p("pro.monthly"), p("pro.yearly")], noSleep);
    expect(Object.keys(r.byId)).toEqual(["pro.monthly", "pro.yearly"]);
  });

  test("waits the given delays between attempts", async () => {
    const waits: number[] = [];
    await loadProducts(IDS, async () => [], { delaysMs: [10, 20], sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([10, 20]);
  });
});

test("allProductsLoaded", () => {
  expect(allProductsLoaded(undefined)).toBe(false);
  expect(allProductsLoaded({ monthly: p("a"), yearly: null })).toBe(false);
  expect(allProductsLoaded({ monthly: p("a"), yearly: p("b") })).toBe(true);
});
