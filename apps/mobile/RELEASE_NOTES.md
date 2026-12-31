# JoyoArto phone app: release notes

Newest first. Every change that ships in a store build or an OTA update gets an entry (iOS build numbers are
`YYYYMMDDHHMM` UTC, set by `scripts/ios/build-ios.sh`; the build number is filled in after the upload).

## Android 1.1.0: Joyo Pro in the app

- The Google Play build sells Joyo Pro (monthly, yearly) with Play Billing on the Joyo Pro screen: subscribe, restore,
  manage. It no longer sends people to JoyoRogo's web checkout. The sideloaded APK still does.
- Server first: JoyoRogo `/api/internal/joyo-pro/google` and JoyoArto `billing.googleAccountId` / `billing.googleRedeem`.
- expo-iap is a new native dependency (Android only), so OTA updates for older binaries do not reach this one.

## 1.0.0 (202612220611), 22 Dec 2026: Joyo Pro In-App Purchase for App Review 2.1(b)

App Review (21 Dec 2026, iPad Air 11" M3, build 202612200503) could not find the Joyo Pro Monthly and Yearly products.

- Joyo Pro screen: both products are asked for in one StoreKit request, and the ones still missing are asked for again
  (after 0.7 s, 1.5 s and 3 s) before the screen gives up. A missing plan shows "Try again" instead of a disabled
  "Unavailable" button, and an incomplete answer is not cached, so opening the screen again asks the App Store again.
- The demo account (already Pro) says on the Joyo Pro screen that subscribing still runs a real App Store (Sandbox)
  purchase.
- More: a Joyo Pro card at the top of the page ("See Joyo Pro plans") on iOS, besides the row further down.
- Purchases bind the App Store sheet to the active window scene (iOS 17+), for iPads and iPhone apps running on an iPad.
- Restore purchases also credits a purchase that was interrupted before the server confirmed it.
