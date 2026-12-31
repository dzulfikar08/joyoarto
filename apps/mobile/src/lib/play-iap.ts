// Joyo Pro in the Google Play build: Play Billing over expo-iap (as in JoyoRogo and JoyoFit). Nothing is granted here:
// the purchase token goes to the server, which has JoyoRogo check it with Google, credit the person's Joyo Pro and
// acknowledge it (packages/api services/billing.ts). A purchase the server never confirmed stays unacknowledged, is sent
// again at the next launch, and Play refunds it after 3 days.

import { useMutation, useQuery } from "@tanstack/react-query";
import type * as ExpoIap from "expo-iap";
import { useEffect } from "react";
import { Linking } from "react-native";

import { allProductsLoaded } from "@/src/lib/apple-products";
import { client } from "@/src/lib/orpc";
import { playStoreBuild } from "@/src/lib/platform";
import { PLAY_MANAGE_URL, PLAY_PRODUCT_ID, pickPlayOffer, type PlayOffer, type PlayPlan } from "@/src/lib/play-products";
import { queryClient } from "@/src/lib/query";

/** Loaded only in the Play build: autolinked on Android only (package.json `expo.autolinking.apple.exclude`). */
const iap: typeof ExpoIap | null = (() => {
  if (!playStoreBuild) return null;
  try {
    return require("expo-iap") as typeof ExpoIap;
  } catch {
    return null;
  }
})();

export const playIapAvailable = iap !== null;

const UNAVAILABLE = "Google Play purchases are not available on this device.";

let connection: Promise<unknown> | null = null;

/** One shared connection to Play; a failed attempt is retried by the next call. */
function connect(api: typeof ExpoIap): Promise<unknown> {
  connection ??= api.initConnection().catch((error: unknown) => {
    connection = null;
    throw error;
  });
  return connection;
}

type Offers = Record<PlayPlan, PlayOffer | null>;

async function loadOffers(): Promise<Offers> {
  if (!iap) throw new Error(UNAVAILABLE);
  await connect(iap);
  const products = ((await iap.fetchProducts({ skus: [PLAY_PRODUCT_ID], type: "subs" })) ?? []) as ExpoIap.ProductSubscription[];
  const offers = products.find((p) => p.id === PLAY_PRODUCT_ID)?.subscriptionOffers ?? [];
  return { monthly: pickPlayOffer(offers, "monthly"), yearly: pickPlayOffer(offers, "yearly") };
}

/** Play's localized prices for both plans; a plan is null while Play does not list it. */
export function usePlayProducts() {
  return useQuery({
    queryKey: ["play-pro-products"],
    queryFn: loadOffers,
    enabled: playIapAvailable,
    staleTime: (q) => (allProductsLoaded(q.state.data) ? 60 * 60 * 1000 : 0),
    retry: 2,
  });
}

/** The server will never credit this purchase (bad token, another account's subscription). */
function isDefinitive(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "BAD_REQUEST";
}

const redeem = (purchaseToken: string) => client.billing.googleRedeem({ purchaseToken });

/** Purchase tokens of the Joyo Pro subscriptions this Google account holds. */
async function ownedTokens(api: typeof ExpoIap): Promise<string[]> {
  await connect(api);
  return (await api.getAvailablePurchases()).flatMap((p) => (p.productId === PLAY_PRODUCT_ID && p.purchaseToken ? [p.purchaseToken] : []));
}

type Sheet = { status: "purchased" | "pending"; purchaseToken: string | null } | { status: "cancelled" };

/** Opens Play's purchase sheet and resolves with its outcome. */
function openSheet(api: typeof ExpoIap, offer: PlayOffer, accountId: string | null): Promise<Sheet> {
  return new Promise<Sheet>((resolve, reject) => {
    const listeners: { remove: () => void }[] = [];
    const settle = (finish: () => void) => {
      for (const l of listeners) l.remove();
      finish();
    };
    listeners.push(
      api.purchaseUpdatedListener((p) => {
        if (p.productId !== PLAY_PRODUCT_ID) return;
        settle(() => resolve({ status: p.purchaseState === "pending" ? "pending" : "purchased", purchaseToken: p.purchaseToken ?? null }));
      }),
      api.purchaseErrorListener((e) => {
        settle(() => {
          if (e.code === api.ErrorCode.UserCancelled) resolve({ status: "cancelled" });
          else if (e.code === api.ErrorCode.AlreadyOwned) reject(new Error("This Google account already has Joyo Pro. Tap Restore purchases."));
          else reject(new Error(e.message));
        });
      }),
    );
    api
      .requestPurchase({
        type: "subs",
        request: {
          google: {
            skus: [PLAY_PRODUCT_ID],
            subscriptionOffers: [{ sku: PLAY_PRODUCT_ID, offerToken: offer.offerToken }],
            ...(accountId ? { obfuscatedAccountId: accountId } : {}),
          },
        },
      })
      .catch((error: unknown) => settle(() => reject(error instanceof Error ? error : new Error(String(error)))));
  });
}

/** Buys a plan: Play's sheet, then the server credits it. */
export function usePlayPurchase() {
  return useMutation({
    mutationFn: async (plan: PlayPlan): Promise<"cancelled" | "bought"> => {
      if (!iap) throw new Error(UNAVAILABLE);
      // Both plans are one Play subscription: buying the other one on top would be a second purchase of the same product.
      if ((await ownedTokens(iap)).length > 0) throw new Error("This Google account already has Joyo Pro. Tap Restore purchases. To change plans, cancel in Manage subscription, then subscribe again when it ends.");
      const { accountId } = await client.billing.googleAccountId();
      const offer = (await loadOffers())[plan];
      if (!offer) throw new Error("Google Play did not answer with this plan. Try again.");
      const result = await openSheet(iap, offer, accountId);
      if (result.status === "cancelled") return "cancelled";
      if (!result.purchaseToken) throw new Error("Google Play sent no proof of the purchase. Tap Restore purchases.");
      // A pending purchase (cash, slow card) is linked now; Play's notification credits it once it is paid.
      const answer = await redeem(result.purchaseToken);
      if (result.status === "pending" || answer.status === "pending") throw new Error("The payment is still being processed. Joyo Pro turns on once Google Play confirms it.");
      if (!answer.pro) throw new Error("Google Play has not confirmed this subscription yet. Tap Restore purchases in a minute.");
      return "bought";
    },
    onSuccess: (r) => {
      if (r === "bought") void queryClient.invalidateQueries();
    },
  });
}

/** Sends every Joyo Pro subscription of this Google account to the server. */
async function syncOwned(): Promise<{ accepted: number; rejected: number }> {
  const summary = { accepted: 0, rejected: 0 };
  if (!iap) return summary;
  for (const token of await ownedTokens(iap)) {
    try {
      const { status } = await redeem(token);
      if (status === "granted" || status === "already") summary.accepted++;
    } catch (error) {
      if (!isDefinitive(error)) throw error;
      summary.rejected++;
    }
  }
  return summary;
}

export function usePlayRestore() {
  return useMutation({ mutationFn: syncOwned, onSuccess: () => void queryClient.invalidateQueries() });
}

/** At launch, signed in: credits purchases interrupted before the server confirmed them, and renewals. Failures wait for the next launch. */
export function usePlayReplay(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    void syncOwned()
      .then((s) => (s.accepted > 0 ? queryClient.invalidateQueries() : undefined))
      .catch(() => {});
  }, [enabled]);
}

export async function openPlaySubscriptions(): Promise<void> {
  await Linking.openURL(PLAY_MANAGE_URL);
}
