import { describe, expect, it } from 'vitest';
import { QUALITY_SETTINGS, initialQuality, parseQuality, useQualityStore } from './quality';

describe('quality', () => {
  it('parses ?quality=', () => {
    expect(parseQuality('low')).toBe('low');
    expect(parseQuality('high')).toBe('high');
    expect(parseQuality('ultra')).toBeNull();
    expect(parseQuality(null)).toBeNull();
  });

  it('the URL pins the quality, whatever the core count', () => {
    expect(initialQuality('?quality=high', 2)).toEqual({ quality: 'high', pinned: true });
    expect(initialQuality('?quality=low', 16)).toEqual({ quality: 'low', pinned: true });
  });

  it('starts Low on machines with few cores, High otherwise or when unknown', () => {
    expect(initialQuality('', 4)).toEqual({ quality: 'low', pinned: false });
    expect(initialQuality('', 8)).toEqual({ quality: 'high', pinned: false });
    expect(initialQuality('?debug', undefined)).toEqual({ quality: 'high', pinned: false });
  });

  it('Low has a smaller pixel budget than High', () => {
    expect(QUALITY_SETTINGS.low.maxPixels).toBeLessThan(QUALITY_SETTINGS.high.maxPixels);
  });

  it('a quality change or explicit pick resets the auto resolution step', () => {
    const st = useQualityStore.getState();
    st.setQuality('high', false);
    useQualityStore.getState().setDprStep(2, 'slow');
    useQualityStore.getState().setQuality('high', false);
    expect(useQualityStore.getState().dprStep).toBe(2); // same level, auto: kept
    useQualityStore.getState().setQuality('low', false);
    expect(useQualityStore.getState().dprStep).toBe(0);
    useQualityStore.getState().setDprStep(1);
    useQualityStore.getState().setQuality('low', true);
    expect(useQualityStore.getState()).toMatchObject({ quality: 'low', pinned: true, dprStep: 0 });
  });
});
