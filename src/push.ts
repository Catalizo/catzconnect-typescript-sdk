/**
 * "catzconnect/push": device-side helpers for end-to-end encrypted push.
 * Browser and React Native safe (no Node built-ins).
 *
 * - The sealed box: `generateDeviceKeys`, `isSealedPush`, `openPushPayload`.
 * - Web pages: `CatzPush` (keys, taps, foreground display) and
 *   `CatzPushKeyStore` (IndexedDB, shared with the service worker).
 * - The service worker side lives in "catzconnect/push-sw".
 */
export { generateDeviceKeys, isSealedPush, openPushPayload } from "./sealed";
export type { DeviceKeys, PushContent } from "./sealed";

// Web push on the page (2.1.0); the service worker part is "catzconnect/push-sw".
export { CatzPush } from "./webpush/page";
export type { CatzPushInitOptions, CatzServiceWorkerContainer } from "./webpush/page";
export { CatzPushKeyStore } from "./webpush/key-store";
export type { CatzPushKeyStoreOptions } from "./webpush/key-store";
export { catzPushData, CATZ_PUSH_TAP_MESSAGE } from "./webpush/shared";
export type { CatzPushWebOptions, CatzPushTap, CatzPushTapMessage, CatzNotificationOptions } from "./webpush/shared";

// Device registry (register / unregister / topics / opened) with the
// project's publishable key — no Node built-ins, safe in the app itself.
export { PushDevicesApi, buildRegisterDevicePayload, pushTopics } from "./devices";
export type { PushPlatform, RegisterDeviceInput, PushDevicesOptions } from "./devices";
