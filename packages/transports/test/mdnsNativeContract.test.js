// @reads-source: the transport source and the phone module's Kotlin, to compare their native method names
/**
 * THE NATIVE CONTRACT IS ONE SET OF NAMES. MdnsTransport drives a native module: on a phone the Android `MdnsModule`
 * (its `@ReactMethod`s), in Node the `mdnsNodeBackend`. Two phones, 2026-12-24: going into hiding called
 * `native.close(connId)`, a name only the Node backend had, through `?.`: on the phone nothing closed, the JS forgot the
 * link and the other phone kept listing a hidden device. Every native call the transport makes must exist on the phone's
 * module, and the Node backend must offer the same name, so a test over it crosses the same seam a phone does.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMdnsNodeBackend, createLoopbackDiscovery } from '../src/mdnsNodeBackend.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const transportCalls = [...new Set([...read('../src/MdnsTransport.js').matchAll(/this\.#native\.([A-Za-z]+)/g)].map((m) => m[1]))];
const kotlinMethods = new Set([...read('../../react-native/android/src/main/java/com/canopy/mdns/MdnsModule.kt')
  .matchAll(/@ReactMethod\s+fun\s+([A-Za-z]+)/g)].map((m) => m[1]));

describe('the mDNS native contract', () => {
  it('reads both sides (the guard is not empty)', () => {
    expect(transportCalls.length).toBeGreaterThan(5);
    expect(kotlinMethods.size).toBeGreaterThan(5);
  });

  it('every native call the transport makes is a method of the phone\'s module', () => {
    expect(transportCalls.filter((name) => !kotlinMethods.has(name)), 'called by MdnsTransport, absent on the phone').toEqual([]);
  });

  it('the Node backend closes a connection under the phone\'s name', () => {
    const { native } = createMdnsNodeBackend({ discovery: createLoopbackDiscovery(), host: '127.0.0.1' });
    expect(typeof native.disconnect).toBe('function');
    expect(native.close, 'no second name for the same act').toBeUndefined();
  });
});
