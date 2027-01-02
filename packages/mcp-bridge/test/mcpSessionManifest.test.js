/**
 * mcpSessionManifest.test.js — deny by default: the session and the stdio server refuse to start without a manifest,
 * the list of tools the client may call.
 */
import { describe, it, expect } from 'vitest';
import { createMcpSession, createStdioMcpServer, createDuplexLoopback } from '../src/index.js';

describe('createMcpSession / createStdioMcpServer — no manifest, no session', () => {
  it('createMcpSession throws without a manifest', () => {
    expect(() => createMcpSession({ agent: {} })).toThrow(/manifest/);
    expect(() => createMcpSession({ agent: {}, manifest: { operations: 'x' } })).toThrow(/manifest/);
  });
  it('createStdioMcpServer throws without a manifest', () => {
    const { b } = createDuplexLoopback();
    expect(() => createStdioMcpServer({ agent: {}, input: b, output: b })).toThrow(/manifest/);
  });
});
