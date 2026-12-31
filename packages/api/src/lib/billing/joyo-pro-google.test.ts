import { describe, expect, test } from "bun:test";

import { JoyoProGoogleRefused, JoyoProUnauthorized, JoyoProUnavailable, fetchGoogleAccountId, redeemGooglePurchase } from "./joyo-pro";

const config = { apiUrl: "https://rogo.test", key: "k".repeat(64) };
const who = { googleSub: "g-1", email: "a@x.id", name: "Ani" };

function fake(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("Google Play via JoyoRogo", () => {
  test("account id: posts who the buyer is with the internal key", async () => {
    const f = fake(200, { accountId: "user-1" });
    expect(await fetchGoogleAccountId(config, who, f.impl)).toBe("user-1");
    expect(f.calls[0]!.url).toBe("https://rogo.test/api/internal/joyo-pro/google");
    expect((f.calls[0]!.init.headers as Record<string, string>)["x-joyo-internal-key"]).toBe(config.key);
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ googleSub: "g-1", email: "a@x.id", name: "Ani" });
  });

  test("redeem: posts the token and returns the new Joyo Pro status", async () => {
    const f = fake(200, { status: "granted", joyo: { pro: true, until: "2027-01-31T00:00:00.000Z", plan: "monthly", source: "google_play" } });
    const r = await redeemGooglePurchase(config, { googleSub: null, email: "a@x.id" }, "purchase-token", f.impl);
    expect(r).toEqual({ status: "granted", joyo: { pro: true, until: new Date("2027-01-31T00:00:00.000Z"), plan: "monthly", source: "google_play" } });
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ email: "a@x.id", purchaseToken: "purchase-token" });
  });

  test("a refusal for good is told apart from one worth retrying", async () => {
    const redeem = (status: number, body: unknown) => redeemGooglePurchase(config, who, "purchase-token", fake(status, body).impl);
    await expect(redeem(403, { error: "other-account" })).rejects.toThrow(/another Joyo account/);
    await expect(redeem(400, { error: "receipt_invalid" })).rejects.toBeInstanceOf(JoyoProGoogleRefused);
    await expect(redeem(401, { error: "unauthorized" })).rejects.toBeInstanceOf(JoyoProUnauthorized);
    for (const [status, error] of [[409, "busy"], [429, "rate_limited"], [502, "unreachable"], [404, "not_found"]] as const) {
      await expect(redeem(status, { error })).rejects.toBeInstanceOf(JoyoProUnavailable);
    }
  });
});
