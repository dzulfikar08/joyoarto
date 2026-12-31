// Joyo Pro through the store this build came from: the App Store (apple-iap.ts) or Google Play (play-iap.ts), behind one
// set of names for the screens. Which one never changes while the app runs, so picking the hooks here is safe.

import { Platform } from "react-native";

import { APPLE_EULA_URL, appleIapAvailable, openManageSubscriptions, useAppleProducts, useApplePurchase, useAppleReplay, useAppleRestore } from "@/src/lib/apple-iap";
import { openPlaySubscriptions, playIapAvailable, usePlayProducts, usePlayPurchase, usePlayReplay, usePlayRestore } from "@/src/lib/play-iap";

const ios = Platform.OS === "ios";

export type StorePlan = "monthly" | "yearly";

/** This build can sell Joyo Pro inside the app. */
export const storeIapAvailable = ios ? appleIapAvailable : playIapAvailable;

export const useStoreProducts = ios ? useAppleProducts : usePlayProducts;
export const useStorePurchase = ios ? useApplePurchase : usePlayPurchase;
export const useStoreRestore = ios ? useAppleRestore : usePlayRestore;
export const useStoreReplay = ios ? useAppleReplay : usePlayReplay;
export const openStoreSubscriptions = ios ? openManageSubscriptions : openPlaySubscriptions;

export const STORE_COPY = ios
  ? {
      store: "the App Store",
      account: "Apple ID",
      terms:
        "Payment is charged to your Apple ID when you confirm. The subscription renews automatically at the same price for the same period unless you cancel at least 24 hours before the period ends. Manage or cancel it in Settings → your name → Subscriptions.",
      termsUrl: APPLE_EULA_URL,
      demo: "Subscribing below still runs a real App Store purchase (in Apple's Sandbox when testing), and Restore purchases works the same way.",
    }
  : {
      store: "Google Play",
      account: "Google account",
      terms:
        "Payment is charged to your Google Play account when you confirm. The subscription renews automatically for the same period until you cancel. Manage or cancel it in Google Play → Payments & subscriptions → Subscriptions.",
      termsUrl: "https://arto.joyorogo.com/syarat",
      demo: "The prices below are Google Play's. A purchase made with the demo account is not credited, and Google Play refunds it.",
    };
