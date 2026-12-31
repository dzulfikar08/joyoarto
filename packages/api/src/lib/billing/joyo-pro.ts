// Joyo Pro lives on JoyoRogo's server: one subscription per account, shared by JoyoRogo, JoyoFit and JoyoArto. This is
// the client for the calls JoyoArto makes, plus the pure rules for caching the answer.
//
//   POST {JOYOROGO_API_URL}/api/internal/joyo-pro/status   header x-joyo-internal-key: <JOYO_INTERNAL_KEY>
//        body { googleSub?, email }  ->  { pro, until, plan, source }   (401 = wrong key)
//   POST {JOYOROGO_API_URL}/api/internal/joyo-pro/apple    same header; iOS In-App Purchase of JoyoArto's own products
//        body { googleSub?, email, name? }                     ->  { appAccountToken }       (before StoreKit's purchase)
//        body { googleSub?, email, signedTransaction }         ->  { status, sandbox, joyo }  (after it: credits Joyo Pro)
//   POST {JOYOROGO_API_URL}/api/internal/joyo-pro/google   same header; Google Play subscription of JoyoArto's own Play app
//        body { googleSub?, email, name? }                     ->  { accountId }             (before Play's purchase)
//        body { googleSub?, email, purchaseToken }             ->  { status, joyo }           (after it: credits Joyo Pro)
//   GET  {JOYOROGO_API_URL}/api/config                       public: the current prices, so they never drift
//
// Both apps sign in with the same Google OAuth client, so the Google account id (better-auth account.accountId for
// providerId "google") identifies the person; the verified email is the fallback.

import { z } from "zod";

import type { JoyoProConfig } from "./config";

export const JOYO_PRO_STATUS_PATH = "/api/internal/joyo-pro/status";
export const JOYO_INTERNAL_KEY_HEADER = "x-joyo-internal-key";
const TIMEOUT_MS = 3_000;

/** How long an answer is trusted before asking again. */
export const PRO_CACHE_MS = 10 * 60_000;
export const FREE_CACHE_MS = 2 * 60_000;
/** While JoyoRogo is unreachable, a user stays Pro this long past the last end it confirmed. Never for a never-Pro user. */
export const FAIL_OPEN_MS = 24 * 60 * 60_000;

export const JOYO_PRO_PLANS = ["monthly", "yearly", "lifetime"] as const;
export type JoyoProPlan = (typeof JOYO_PRO_PLANS)[number];

export type JoyoProAnswer = { pro: boolean; until: Date | null; plan: JoyoProPlan | null; source: string | null };

/** JoyoRogo refused the key (401): a configuration problem, never the user's fault. */
export class JoyoProUnauthorized extends Error {
  constructor() {
    super("JoyoRogo refused JOYO_INTERNAL_KEY (401): set the same secret on both servers");
  }
}

/** Timeout, network error, 5xx or an unreadable answer. */
export class JoyoProUnavailable extends Error {}

const answerSchema = z.object({
  pro: z.boolean(),
  until: z.string().nullish(),
  plan: z.string().nullish(),
  source: z.string().nullish(),
});

/** Asks JoyoRogo whether this person has Joyo Pro. Throws JoyoProUnauthorized or JoyoProUnavailable. */
export async function fetchJoyoPro(
  config: JoyoProConfig,
  who: { googleSub: string | null; email: string },
  fetchImpl: typeof fetch = fetch,
): Promise<JoyoProAnswer> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.apiUrl}${JOYO_PRO_STATUS_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", [JOYO_INTERNAL_KEY_HEADER]: config.key },
      body: JSON.stringify({ ...(who.googleSub ? { googleSub: who.googleSub } : {}), email: who.email }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new JoyoProUnavailable(`joyo-pro status: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (res.status === 401 || res.status === 403) throw new JoyoProUnauthorized();
  if (!res.ok) throw new JoyoProUnavailable(`joyo-pro status: HTTP ${res.status}`);
  const parsed = answerSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new JoyoProUnavailable("joyo-pro status: unreadable answer");
  const until = parsed.data.until ? new Date(parsed.data.until) : null;
  if (until && Number.isNaN(until.getTime())) throw new JoyoProUnavailable("joyo-pro status: bad until");
  const plan = JOYO_PRO_PLANS.find((p) => p === parsed.data.plan) ?? null;
  return { pro: parsed.data.pro, until, plan, source: parsed.data.source ?? null };
}

// ------------------------------------------------------------------------------------------------ App Store

export const JOYO_PRO_APPLE_PATH = "/api/internal/joyo-pro/apple";
const APPLE_TIMEOUT_MS = 10_000;

/** JoyoRogo refused an App Store transaction: the message the buyer sees. */
export class JoyoProAppleRefused extends Error {
  constructor(
    readonly reason: "receipt_invalid" | "other-account" | "wrong-product" | "busy" | "no_user" | "unknown",
    message: string,
  ) {
    super(message);
  }
}

const REFUSALS: Record<string, string> = {
  receipt_invalid: "The App Store purchase could not be verified. Try Restore purchases.",
  "wrong-product": "The App Store purchase could not be verified. Try Restore purchases.",
  "other-account": "This App Store subscription already belongs to another Joyo account. Sign in with that account to use it.",
  busy: "The purchase is still being processed. Try Restore purchases in a minute.",
  no_user: "This account has no email to attach Joyo Pro to.",
};

const appleAnswerSchema = z.object({
  status: z.enum(["granted", "already", "inactive"]),
  sandbox: z.boolean().optional(),
  joyo: answerSchema,
});

type StoreCall = { path: string; label: string; refused: (code: string) => Error };

const APPLE_CALL: StoreCall = {
  path: JOYO_PRO_APPLE_PATH,
  label: "joyo-pro apple",
  refused: (code) => new JoyoProAppleRefused((code in REFUSALS ? code : "unknown") as JoyoProAppleRefused["reason"], REFUSALS[code] ?? "The App Store purchase could not be applied."),
};

async function postStore(call: StoreCall, config: JoyoProConfig, body: Record<string, unknown>, fetchImpl: typeof fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.apiUrl}${call.path}`, {
      method: "POST",
      headers: { "content-type": "application/json", [JOYO_INTERNAL_KEY_HEADER]: config.key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(APPLE_TIMEOUT_MS),
    });
  } catch (error) {
    throw new JoyoProUnavailable(`${call.label}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (res.status === 401) throw new JoyoProUnauthorized();
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (res.status >= 400 && res.status < 500 && json?.error && json.error !== "not_found" && json.error !== "invalid_body") {
    throw call.refused(json.error);
  }
  if (!res.ok) throw new JoyoProUnavailable(`${call.label}: HTTP ${res.status}`);
  return json;
}

type StoreWho = { googleSub: string | null; email: string; name?: string | null };
const whoBody = (who: StoreWho) => ({ ...(who.googleSub ? { googleSub: who.googleSub } : {}), email: who.email, ...(who.name ? { name: who.name } : {}) });

/** The UUID to pass to StoreKit as appAccountToken: ties the purchase and its renewals to this person's Joyo Pro. */
export async function fetchAppleAccountToken(config: JoyoProConfig, who: StoreWho, fetchImpl: typeof fetch = fetch): Promise<string> {
  const json = await postStore(APPLE_CALL, config, whoBody(who), fetchImpl);
  const parsed = z.object({ appAccountToken: z.string().uuid() }).safeParse(json);
  if (!parsed.success) throw new JoyoProUnavailable("joyo-pro apple: unreadable token");
  return parsed.data.appAccountToken;
}

/** Credits a verified StoreKit 2 transaction (JWS) to this person's Joyo Pro; returns the new status. */
export async function redeemAppleTransaction(
  config: JoyoProConfig,
  who: StoreWho,
  signedTransaction: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: "granted" | "already" | "inactive"; sandbox: boolean; joyo: JoyoProAnswer }> {
  const json = await postStore(APPLE_CALL, config, { ...whoBody(who), signedTransaction }, fetchImpl);
  const parsed = appleAnswerSchema.safeParse(json);
  if (!parsed.success) throw new JoyoProUnavailable("joyo-pro apple: unreadable answer");
  return { status: parsed.data.status, sandbox: parsed.data.sandbox ?? false, joyo: storeAnswer(parsed.data.joyo) };
}

/** The Joyo Pro status a store call answers with. */
function storeAnswer(j: z.infer<typeof answerSchema>): JoyoProAnswer {
  const until = j.until ? new Date(j.until) : null;
  return { pro: j.pro, until: until && !Number.isNaN(until.getTime()) ? until : null, plan: JOYO_PRO_PLANS.find((p) => p === j.plan) ?? null, source: j.source ?? null };
}

// ------------------------------------------------------------------------------------------------ Google Play

export const JOYO_PRO_GOOGLE_PATH = "/api/internal/joyo-pro/google";

/** JoyoRogo refused a Google Play purchase for good: the message the buyer sees. */
export class JoyoProGoogleRefused extends Error {
  constructor(
    readonly reason: "receipt_invalid" | "other-account" | "wrong-product" | "no_user" | "unknown",
    message: string,
  ) {
    super(message);
  }
}

const GOOGLE_REFUSALS: Record<string, string> = {
  receipt_invalid: "The Google Play purchase could not be verified. Try Restore purchases.",
  "wrong-product": "The Google Play purchase could not be verified. Try Restore purchases.",
  "other-account": "This Google Play subscription already belongs to another Joyo account. Sign in with that account to use it.",
  no_user: "This account has no email to attach Joyo Pro to.",
};

const GOOGLE_CALL: StoreCall = {
  path: JOYO_PRO_GOOGLE_PATH,
  label: "joyo-pro google",
  refused: (code) =>
    // Another request is crediting the same purchase, or too many calls: worth trying again, never a refusal.
    code === "busy" || code === "rate_limited"
      ? new JoyoProUnavailable(`joyo-pro google: ${code}`)
      : new JoyoProGoogleRefused((code in GOOGLE_REFUSALS ? code : "unknown") as JoyoProGoogleRefused["reason"], GOOGLE_REFUSALS[code] ?? "The Google Play purchase could not be applied."),
};

/** The id to pass to Play as obfuscatedAccountId: ties the purchase to this person's Joyo Pro. */
export async function fetchGoogleAccountId(config: JoyoProConfig, who: StoreWho, fetchImpl: typeof fetch = fetch): Promise<string> {
  const parsed = z.object({ accountId: z.string().min(1).max(64) }).safeParse(await postStore(GOOGLE_CALL, config, whoBody(who), fetchImpl));
  if (!parsed.success) throw new JoyoProUnavailable("joyo-pro google: unreadable account id");
  return parsed.data.accountId;
}

export type GoogleRedeemStatus = "granted" | "already" | "pending" | "inactive";

const googleAnswerSchema = z.object({ status: z.enum(["granted", "already", "pending", "inactive"]), joyo: answerSchema });

/** Has JoyoRogo check a Play purchase token, credit it to this person's Joyo Pro and acknowledge it. */
export async function redeemGooglePurchase(
  config: JoyoProConfig,
  who: StoreWho,
  purchaseToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: GoogleRedeemStatus; joyo: JoyoProAnswer }> {
  const parsed = googleAnswerSchema.safeParse(await postStore(GOOGLE_CALL, config, { ...whoBody(who), purchaseToken }, fetchImpl));
  if (!parsed.success) throw new JoyoProUnavailable("joyo-pro google: unreadable answer");
  return { status: parsed.data.status, joyo: storeAnswer(parsed.data.joyo) };
}

// ------------------------------------------------------------------------------------------------ cache rules

/** The cached row (joyo_pro_status), as far as these rules need it. */
export type CachedJoyoPro = {
  pro: boolean;
  until: Date | null;
  plan: string | null;
  source: string | null;
  checkedAt: Date;
  expiresAt: Date;
  lastProUntil: Date | null;
  lastProLifetime: boolean;
};

/** Pro right now according to an answer: a Pro answer whose end has passed is not Pro any more. */
export function answerIsPro(a: { pro: boolean; until: Date | null }, now: Date): boolean {
  return a.pro && (a.until === null || a.until.getTime() > now.getTime());
}

/** The row to store for a fresh answer. Keeps the latest Pro end ever confirmed, for the fail-open window. */
export function cacheRow(answer: JoyoProAnswer, previous: Pick<CachedJoyoPro, "lastProUntil" | "lastProLifetime"> | undefined, now: Date): CachedJoyoPro {
  const pro = answerIsPro(answer, now);
  let lastProUntil = previous?.lastProUntil ?? null;
  if (pro && answer.until && (!lastProUntil || answer.until.getTime() > lastProUntil.getTime())) lastProUntil = answer.until;
  return {
    pro: answer.pro,
    until: answer.until,
    plan: answer.plan,
    source: answer.source,
    checkedAt: now,
    expiresAt: new Date(now.getTime() + (pro ? PRO_CACHE_MS : FREE_CACHE_MS)),
    lastProUntil,
    // A not-Pro answer ends a lifetime grant (revoked): fail-open must not bring it back.
    lastProLifetime: pro && answer.until === null ? true : pro ? (previous?.lastProLifetime ?? false) : false,
  };
}

/**
 * JoyoRogo did not answer: Pro only for someone it once confirmed, and at most 24 h past the last end it confirmed (a
 * lifetime grant stays). Someone who was never Pro gets nothing.
 */
export function failOpen(cached: CachedJoyoPro | undefined, now: Date): { pro: boolean; until: Date | null } {
  if (!cached) return { pro: false, until: null };
  if (cached.lastProLifetime) return { pro: true, until: null };
  if (cached.lastProUntil && now.getTime() < cached.lastProUntil.getTime() + FAIL_OPEN_MS) return { pro: true, until: cached.lastProUntil };
  return { pro: false, until: null };
}

// ------------------------------------------------------------------------------------------------ prices

/** JoyoRogo's current Joyo Pro prices, from its public /api/config. Whole rupiah; cents/sen for the card prices. */
export type JoyoPricing = {
  idr: { monthly: number; yearly: number };
  /** "X slots left at this price, then Rp Y"; null once the ladder's open step is reached. */
  promo: { slots: number; taken: number; nextPriceIdr: number | null } | null;
  usdCents: { monthly: number; yearly: number } | null;
  myrSen: { monthly: number; yearly: number } | null;
  sgdCents: { monthly: number; yearly: number } | null;
};

const positive = z.number().int().positive();
const configSchema = z.object({
  founderPriceIdr: positive,
  founderYearlyPriceIdr: positive,
  promo: z.object({ slots: positive, taken: z.number().int().min(0), nextPriceIdr: positive.nullish() }).nullish(),
  usd: z.object({ monthlyCents: positive, yearlyCents: positive }).nullish(),
  myr: z.object({ monthlySen: positive, yearlySen: positive }).nullish(),
  sgd: z.object({ monthlyCents: positive, yearlyCents: positive }).nullish(),
});

/** Reads JoyoRogo's public prices. Throws JoyoProUnavailable. */
export async function fetchJoyoPricing(apiUrl: string, fetchImpl: typeof fetch = fetch): Promise<JoyoPricing> {
  let res: Response;
  try {
    res = await fetchImpl(`${apiUrl}/api/config`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new JoyoProUnavailable(`joyorogo config: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!res.ok) throw new JoyoProUnavailable(`joyorogo config: HTTP ${res.status}`);
  const parsed = configSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new JoyoProUnavailable("joyorogo config: no prices in the answer");
  const c = parsed.data;
  return {
    idr: { monthly: c.founderPriceIdr, yearly: c.founderYearlyPriceIdr },
    promo: c.promo && c.promo.slots > c.promo.taken ? { slots: c.promo.slots, taken: c.promo.taken, nextPriceIdr: c.promo.nextPriceIdr ?? null } : null,
    usdCents: c.usd ? { monthly: c.usd.monthlyCents, yearly: c.usd.yearlyCents } : null,
    myrSen: c.myr ? { monthly: c.myr.monthlySen, yearly: c.myr.yearlySen } : null,
    sgdCents: c.sgd ? { monthly: c.sgd.monthlyCents, yearly: c.sgd.yearlyCents } : null,
  };
}
