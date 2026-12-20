import { describe, expect, it } from 'vitest';
import { clockText, dayPhase, nightness, sunHeight } from '@/core/time';

describe('game time', () => {
  const day = 60 * 60 * 1000;

  it('day phase is cyclic', () => {
    expect(dayPhase(0, day)).toBe(0);
    expect(dayPhase(day / 2, day)).toBe(0.5);
    expect(dayPhase(day * 5 + day / 4, day)).toBeCloseTo(0.25);
  });

  it('noon is day, midnight is night', () => {
    expect(sunHeight(0.5)).toBeCloseTo(1);
    expect(nightness(0.5)).toBe(0);
    expect(nightness(0)).toBe(1);
  });

  it('clock', () => {
    expect(clockText(0)).toBe('00:00');
    expect(clockText(0.5)).toBe('12:00');
    expect(clockText(0.75 + 5 / (24 * 60))).toBe('18:05');
  });
});
