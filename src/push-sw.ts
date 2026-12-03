/**
 * "catzconnect/push-sw": sealed (end-to-end encrypted) Catz Connect push in
 * a web service worker — shown even when no tab of the site is open.
 *
 * ```js
 * // sw.js (bundle it as a classic script)
 * import { catzPushServiceWorker } from "catzconnect/push-sw";
 * catzPushServiceWorker({ options: { icon: "/icon-192.png" }, onTapUrl: "/inbox" });
 * ```
 *
 * Browser safe: no Node built-ins (no node:crypto, no Buffer).
 */
export { catzPushServiceWorker, CatzPushSW } from "./webpush/sw";
export type {
  CatzPushServiceWorkerConfig,
  CatzServiceWorkerScope,
  CatzSWPushEvent,
  CatzSWNotificationEvent,
  CatzSWWindowClient,
} from "./webpush/sw";
export { CatzPushKeyStore } from "./webpush/key-store";
export type { CatzPushKeyStoreOptions } from "./webpush/key-store";
export { catzPushData, safeLink, CATZ_PUSH_TAP_MESSAGE, DEFAULT_FALLBACK_TITLE } from "./webpush/shared";
export type {
  CatzPushWebOptions,
  CatzPushTap,
  CatzPushTapMessage,
  CatzNotificationData,
  CatzNotificationOptions,
} from "./webpush/shared";
export { isSealedPush, openPushPayload } from "./sealed";
export type { DeviceKeys, PushContent } from "./sealed";
