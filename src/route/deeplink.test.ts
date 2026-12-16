import { describe, expect, it } from 'vitest';
import { buildDeepLinkSearch, findBuildingByQuery, parseDeepLink } from './deeplink';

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
