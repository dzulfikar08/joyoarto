import { expect, test } from "bun:test";

import { PLAY_MANAGE_URL, pickPlayOffer, type PlayOfferLike } from "./play-products";

const offer = (plan: string, token: string | null, ...prices: string[]): PlayOfferLike => ({
  basePlanIdAndroid: plan,
  offerTokenAndroid: token,
  displayPrice: prices[0],
  pricingPhasesAndroid: { pricingPhaseList: prices.map((formattedPrice) => ({ formattedPrice })) },
});

test("picks the plan's own base plan and its recurring price", () => {
  const offers = [offer("monthly", "m-trial", "Free", "Rp29.000"), offer("monthly", "m", "Rp29.000"), offer("yearly", "y", "Rp199.000")];
  expect(pickPlayOffer(offers, "monthly")).toEqual({ displayPrice: "Rp29.000", offerToken: "m" });
  expect(pickPlayOffer(offers, "yearly")).toEqual({ displayPrice: "Rp199.000", offerToken: "y" });
  expect(pickPlayOffer([offers[0]!], "monthly")).toEqual({ displayPrice: "Rp29.000", offerToken: "m-trial" });
});

test("null when Play lists nothing that can be bought", () => {
  expect(pickPlayOffer([], "monthly")).toBeNull();
  expect(pickPlayOffer([offer("yearly", "y", "Rp199.000")], "monthly")).toBeNull();
  expect(pickPlayOffer([offer("monthly", null, "Rp29.000")], "monthly")).toBeNull();
});

test("manage link opens this app's subscription", () => {
  expect(PLAY_MANAGE_URL).toBe("https://play.google.com/store/account/subscriptions?sku=pro&package=com.joyodigitama.joyoarto");
});
