/**
 * The web resolves a pod provider with the package's ONE resolver (`@onderling/oidc-session/issuers`), keeping only
 * its own default (the env-overridable one). Its former own resolver disagreed: a known provider typed with a trailing
 * slash became "custom", and the entry carried no capabilities.
 */
import { describe, it, expect } from 'vitest';
import * as podAuth from '../../src/web/podAuth.js';
import { resolveIssuer as packageResolve } from '@onderling/oidc-session/issuers';

describe("the web's provider resolver is the package's", () => {
  it('a known provider typed with a trailing slash resolves to the known entry', () => {
    expect(podAuth.resolveIssuer('https://solidcommunity.net/')?.id).toBe('solidcommunity');
  });
  it('gives the same entry as the package, capabilities included', () => {
    expect(podAuth.resolveIssuer('solidweb')).toEqual(packageResolve('solidweb'));
  });
  it('with nothing given it takes the default', () => {
    expect(podAuth.resolveIssuer()?.url).toBeTruthy();
  });
});
