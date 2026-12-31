// Google Play's subscription product for Joyo Pro and how to pick what to sell from it. Pure, unit-tested.

export const PLAY_PACKAGE = "com.joyodigitama.joyoarto";
/** One subscription in Play Console, with a base plan per period. */
export const PLAY_PRODUCT_ID = "pro";
export const PLAY_PLANS = ["monthly", "yearly"] as const;
export type PlayPlan = (typeof PLAY_PLANS)[number];

/** The part of an expo-iap subscription offer this reads. */
export type PlayOfferLike = {
  basePlanIdAndroid?: string | null;
  offerTokenAndroid?: string | null;
  displayPrice?: string;
  pricingPhasesAndroid?: { pricingPhaseList?: readonly { formattedPrice?: string }[] } | null;
};

export type PlayOffer = { displayPrice: string; offerToken: string };

/** The plain base-plan offer (fewest pricing phases; promotions add phases) with its recurring price; null when Play lists none. */
export function pickPlayOffer(offers: readonly PlayOfferLike[], plan: PlayPlan): PlayOffer | null {
  let best: { phases: number; offer: PlayOffer } | null = null;
  for (const o of offers) {
    if (o.basePlanIdAndroid !== plan || !o.offerTokenAndroid) continue;
    const phases = o.pricingPhasesAndroid?.pricingPhaseList ?? [];
    const displayPrice = phases[phases.length - 1]?.formattedPrice ?? o.displayPrice;
    if (!displayPrice || (best && best.phases <= phases.length)) continue;
    best = { phases: phases.length, offer: { displayPrice, offerToken: o.offerTokenAndroid } };
  }
  return best?.offer ?? null;
}

/** Play's page for this app's subscription: cancel, payment method, next charge. */
export const PLAY_MANAGE_URL = `https://play.google.com/store/account/subscriptions?sku=${PLAY_PRODUCT_ID}&package=${PLAY_PACKAGE}`;
