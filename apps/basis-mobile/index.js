// The bundle's first moment, before anything else evaluates (src/bootFirst.js: it imports nothing, so it may precede
// the polyfills below).
import './src/bootFirst.js';

// CRITICAL: polyfills MUST be the first import that reaches any other module (Hermes resolves crypto
// at module-load time; later imports that need crypto.getRandomValues,
// globalThis.Buffer, Blob.arrayBuffer / .text, or Blob constructor for
// ArrayBuffer parts will crash silently if this lands second).  Same
// substrate as pinboard-mobile + folio-mobile + tasks-mobile (see
// the retired pinboard-mobile app's entry, now in the archive tag).
import '@onderling/react-native/platform/polyfills';

// @expo/metro-runtime adds the fast-refresh + web-only runtime hooks
// required by metro-web (Phase A). Native bundles ignore it.
import '@expo/metro-runtime';

import 'expo-dev-client';
import { registerRootComponent } from 'expo';

import App from './App.js';
import { attachTestBuildLogMirror, bootMark, startStallWatch } from '@onderling-app/basis';
import { bundleStartAt } from './src/bootFirst.js';

// A test APK built with EXPO_PUBLIC_TEST_BUILD=1 mirrors the logger's PII-safe lines to logcat; any other
// build attaches nothing (the flag is in no committed env or config).
if (attachTestBuildLogMirror(process.env.EXPO_PUBLIC_TEST_BUILD)) startStallWatch();
// the timeline starts where the bundle did: js.start's dt is then the static import graph's evaluation
bootMark('bundle.start', {}, bundleStartAt());
bootMark('js.start');

// Background-fetch task definition — MUST be at JS-bundle load time per Expo's
// TaskManager API (salvaged from tasks-mobile at its retirement). The task body
// calls `bgRunOnce()` from the substrate's module-level singleton; the chat shell
// wires the actual runOnce (the pod/peer catch-ups) via `wireBackgroundSync` once
// the agent bundle is up. When the OS fires this before that point, `bgRunOnce`
// resolves null and the task reports NoData — a safe miss, retried next interval.
export const BASIS_BG_TASK_NAME = 'basis-mobile-sync-background';

// Guarded, lazy, AND probed: a dev client built BEFORE expo-task-manager was added has no native module
// for it, and Expo modules can throw at IMPORT time — so both the import and the definition sit behind
// the guard. The try/catch is not enough on its own: a missing native module is reported by the NATIVE
// layer, so the JS catch runs (its warn is in logcat) and the dev client STILL shows a full-screen redbox
// on every launch. `requireOptionalNativeModule` answers null instead of throwing, and nothing is
// reported — which is what "degrades to a no-op" was always meant to mean. Foreground sync is unaffected;
// a dev-client rebuild enables the OS schedule. Expo registers bundle-load tasks before any headless
// launch uses them, and this IIFE runs in the same tick, so the "define at bundle load" contract holds.
(async () => {
  try {
    const { requireOptionalNativeModule } = await import('expo-modules-core');
    if (!requireOptionalNativeModule('ExpoTaskManager')) {
      console.log('[bg-fetch] task definition skipped (native module absent — rebuild the dev client to enable)');
      return;
    }
    const TaskManager = await import('expo-task-manager');
    const { defineBackgroundTask, bgRunOnce } = await import('@onderling/sync-engine-rn');
    defineBackgroundTask({ TaskManager, taskName: BASIS_BG_TASK_NAME, runOnce: bgRunOnce });
  } catch (e) {
    console.warn('[bg-fetch] task definition skipped (native module absent — rebuild the dev client to enable):', e?.message ?? e);
  }
})();

registerRootComponent(App);
