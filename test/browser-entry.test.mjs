// The "catzconnect/push" and "catzconnect/push-sw" entries must bundle for a
// browser / service worker / React Native app: no Node built-ins
// (node:crypto, Buffer) reachable from them. Run after `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PushDevicesApi, buildRegisterDevicePayload, pushTopics } from "../dist/push.mjs";
import * as main from "../dist/index.mjs";
import * as pushSw from "../dist/push-sw.mjs";
import * as push from "../dist/push.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

test("PushDevicesApi is exported from catzconnect/push and is the main entry's class", () => {
  assert.equal(typeof PushDevicesApi, "function");
  assert.equal(main.PushDevicesApi, PushDevicesApi);
  assert.equal(typeof buildRegisterDevicePayload, "function");
  assert.deepEqual(pushTopics(["news"]), ["news"]);
});

test("package.json maps ./push to the built files", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.exports["./push"].import, "./dist/push.mjs");
  assert.equal(pkg.exports["./push"].require, "./dist/push.js");
});

test("package.json maps ./push-sw to the built files", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.exports["./push-sw"].import, "./dist/push-sw.mjs");
  assert.equal(pkg.exports["./push-sw"].require, "./dist/push-sw.js");
  assert.equal(pkg.exports["./push-sw"].types, "./dist/push-sw.d.ts");
  assert.match(pkg.scripts.build, /src\/push-sw\.ts/);
});

test("catzconnect/push-sw exports the service worker API; catzconnect/push the page API", () => {
  assert.equal(typeof pushSw.catzPushServiceWorker, "function");
  assert.equal(typeof pushSw.CatzPushSW.handleData, "function");
  assert.equal(typeof pushSw.CatzPushSW.handlePush, "function");
  assert.equal(typeof pushSw.CatzPushSW.handleNotificationClick, "function");
  assert.equal(typeof pushSw.openPushPayload, "function");
  assert.equal(typeof push.CatzPush.init, "function");
  assert.equal(typeof push.CatzPush.show, "function");
  // One key store class for both sides.
  assert.equal(pushSw.CatzPushKeyStore, push.CatzPushKeyStore);
});

for (const entry of ["src/push.ts", "dist/push.mjs", "dist/push.js", "src/push-sw.ts", "dist/push-sw.mjs", "dist/push-sw.js"]) {
  test(`${entry} bundles for the browser without Node built-ins`, async () => {
    const res = await build({
      entryPoints: [entry],
      absWorkingDir: root,
      bundle: true,
      platform: "browser",
      format: "esm",
      write: false,
      metafile: true,
      logLevel: "silent",
      // The app brings its own copy; it is browser-safe.
      external: ["libsodium-wrappers-sumo"],
    });
    const out = res.outputFiles.map((f) => f.text).join("\n");
    assert.doesNotMatch(out, /["']node:/, "a node: import is reachable");
    assert.doesNotMatch(out, /\bBuffer\b/, "Buffer is reachable");
    const inputs = Object.keys(res.metafile.inputs).join("\n");
    assert.doesNotMatch(inputs, /core\/(crypto|webhook)\.ts/);
    if (entry.includes("push-sw")) {
      // The service worker bundle stays small: no API client, no device registry.
      assert.doesNotMatch(inputs, /core\/http|devices\.ts|chunk-.*http/);
      assert.doesNotMatch(out, /\bfetch\(/, "the service worker entry makes no requests");
      // Nothing at the top level touches window / document.
      assert.doesNotMatch(out, /\b(document|window|localStorage)\.[A-Za-z_$]/);
    }
  });
}
