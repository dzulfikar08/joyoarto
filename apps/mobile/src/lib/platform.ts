import Constants from "expo-constants";
import { Platform } from "react-native";

/** A Google Play build (app.config.ts `extra.playStore`), not the sideloaded APK, which Play cannot bill. */
export const playStoreBuild = Platform.OS === "android" && (Constants.expoConfig?.extra as { playStore?: unknown } | undefined)?.playStore === true;

/**
 * Store builds (App Store, Google Play) sell Joyo Pro inside the app and never point to buying it elsewhere (App Review
 * 3.1.1 / 3.1.3, Google Play's Payments policy): the server's "Joyo Pro ... bought in JoyoRogo" limit messages are
 * replaced (docs/ios-release.md). The sideloaded APK still sends people to JoyoRogo.
 */
export const storeSafe = Platform.OS === "ios" || playStoreBuild;

/** Links to the web app and to tools that need it (API tokens). Not on iOS: the web app sells Joyo Pro (3.1.1). */
export const webLinks = Platform.OS !== "ios";
