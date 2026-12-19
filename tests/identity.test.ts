import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, PLATFORM_ID, PLATFORM_VERSION, WORKSPACES } from '../src/core/identity';
import { isNavigationItemVisible } from '../src/app/navigation';

describe('platform identity', () => {
  it('uses stable product identity and semantic version', () => {
    expect(PLATFORM_ID).toBe('engineering-office-pro');
    expect(PLATFORM_VERSION).toBe('2.9.0');
    expect(DEFAULT_LOCALE).toBe('ru-RU');
  });
  it('defines the two agreed engineering workspaces', () => {
    expect(WORKSPACES).toEqual(['constructor', 'pto']);
  });
});

describe('workspace navigation', () => {
  it('shows shared sections in both workspaces', () => {
    expect(isNavigationItemVisible('constructor', {})).toBe(true);
    expect(isNavigationItemVisible('pto', {})).toBe(true);
  });
  it('limits restricted sections to their configured workspace', () => {
    const constructorOnly = { workspaces: ['constructor'] as const };
    expect(isNavigationItemVisible('constructor', constructorOnly)).toBe(true);
    expect(isNavigationItemVisible('pto', constructorOnly)).toBe(false);
  });
});
