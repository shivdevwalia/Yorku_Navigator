import { describe, expect, it } from 'vitest';
import {
  blankLinkParams,
  buildDeepLinkSearch,
  findBuildingByQuery,
  notFoundMessage,
  parseDeepLink,
  removeLinkParams,
} from './deeplink';

describe('parseDeepLink', () => {
  it('reads to / from / stepfree', () => {
    expect(parseDeepLink('?to=VH&from=SCL&stepfree=1')).toEqual({
      to: 'VH',
      from: 'SCL',
      class: null,
      stepFree: true,
    });
  });
  it('handles names and empties', () => {
    expect(parseDeepLink('?to=Scott%20Library').to).toBe('Scott Library');
    expect(parseDeepLink('?to=%20&from=').to).toBeNull();
    expect(parseDeepLink('')).toEqual({ to: null, from: null, class: null, stepFree: false });
    expect(parseDeepLink('?stepfree=0').stepFree).toBe(false);
  });
});

describe('class links', () => {
  it('parses ?class=', () => {
    expect(parseDeepLink('?class=CLH%20110').class).toBe('CLH 110');
    expect(parseDeepLink('?class=CLH+110').class).toBe('CLH 110');
  });
  it('writes ?class= for a room destination and drops ?to=', () => {
    const s = buildDeepLinkSearch('?to=VH&debug=1', { id: 'x', code: 'CLH', room: '110' }, false);
    expect(s).toBe('?debug=1&class=CLH%20110');
    expect(parseDeepLink(s).to).toBeNull();
  });
});

describe('buildDeepLinkSearch', () => {
  it('sets to and keeps other params', () => {
    expect(buildDeepLinkSearch('?debug', { code: 'VH', id: 'w1' }, false)).toBe('?debug=&to=VH');
  });
  it('falls back to the id and adds stepfree', () => {
    expect(buildDeepLinkSearch('', { code: null, id: 'w9' }, true)).toBe('?to=w9&stepfree=1');
  });
  it('sets, keeps and removes from', () => {
    expect(
      buildDeepLinkSearch('', { code: 'VH', id: 'w1' }, false, 'york-university-station'),
    ).toBe('?from=york-university-station&to=VH');
    expect(buildDeepLinkSearch('?from=SCL', { code: 'VH', id: 'w1' }, false)).toBe(
      '?from=SCL&to=VH',
    );
    expect(buildDeepLinkSearch('?from=SCL&to=VH', null, false, null)).toBe('');
  });
  it('clears the destination', () => {
    expect(buildDeepLinkSearch('?to=VH&stepfree=1&from=SCL', null, false)).toBe('?from=SCL');
    expect(buildDeepLinkSearch('?to=VH', null, false)).toBe('');
  });
});

describe('findBuildingByQuery', () => {
  const list = [
    { id: 'w1', name: 'Vari Hall', code: 'VH' },
    { id: 'w2', name: 'Scott Library', code: null },
  ];
  it('matches code, id and name case-insensitively', () => {
    expect(findBuildingByQuery(list, 'vh')?.id).toBe('w1');
    expect(findBuildingByQuery(list, 'W2')?.id).toBe('w2');
    expect(findBuildingByQuery(list, 'scott  library')?.id).toBe('w2');
    expect(findBuildingByQuery(list, 'nope')).toBeNull();
  });
});

describe('invalid deep links (NAV-12)', () => {
  it('finds blank link parameters', () => {
    expect(blankLinkParams('?to=&class=%20&from=VH&debug')).toEqual(['to', 'class']);
    expect(blankLinkParams('?to=VH')).toEqual([]);
  });

  it('removes the bad parameters and keeps the rest', () => {
    expect(removeLinkParams('?to=zzzz&debug=1', ['to'])).toBe('?debug=1');
    expect(removeLinkParams('?to=zzzz&stepfree=1', ['to'])).toBe('');
    expect(removeLinkParams('?from=ZZZ&to=VH&stepfree=1', ['from'])).toBe('?to=VH&stepfree=1');
  });

  it('words the notice', () => {
    expect(notFoundMessage(['zzzz'])).toBe("Couldn't find “zzzz”.");
    expect(notFoundMessage(['zzzz', 'ZZZ'])).toBe("Couldn't find “zzzz” or “ZZZ”.");
    expect(notFoundMessage(['x'.repeat(100)]).length).toBeLessThan(60);
  });
});
