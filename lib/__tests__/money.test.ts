import { describe, expect, it } from 'vitest';
import {
  bpsToPercent,
  currencyFactor,
  currencyMinorDigits,
  fromMinorUnits,
  milliToQuantity,
  percentToBps,
  quantityToMilli,
  toMinorUnits,
} from '../server/money';

describe('money helpers', () => {
  it('converts standard 2-decimal currencies (USD/EUR/INR) cleanly including float edge cases', () => {
    expect(currencyMinorDigits('USD')).toBe(2);
    expect(currencyFactor('EUR')).toBe(100);
    expect(toMinorUnits(19.99, 'USD')).toBe(1999);
    expect(fromMinorUnits(1999, 'USD')).toBe(19.99);

    // Classic IEEE-754 float drift: 0.1 + 0.2 = 0.30000000000000004
    expect(toMinorUnits(0.1 + 0.2, 'EUR')).toBe(30);
    expect(fromMinorUnits(30, 'EUR')).toBe(0.3);

    expect(toMinorUnits(1234.56, 'INR')).toBe(123456);
    expect(fromMinorUnits(123456, 'INR')).toBe(1234.56);
    expect(toMinorUnits(0, 'USD')).toBe(0);
  });

  it('handles 0-decimal currencies (JPY, KRW) without multiplying by 100', () => {
    expect(currencyMinorDigits('JPY')).toBe(0);
    expect(currencyFactor('JPY')).toBe(1);
    expect(toMinorUnits(5000, 'JPY')).toBe(5000);
    expect(fromMinorUnits(5000, 'JPY')).toBe(5000);

    expect(currencyMinorDigits('krw')).toBe(0);
    expect(toMinorUnits(12500, 'KRW')).toBe(12500);
    expect(fromMinorUnits(12500, 'KRW')).toBe(12500);
  });

  it('handles 3-decimal currencies (KWD, BHD) accurately', () => {
    expect(currencyMinorDigits('KWD')).toBe(3);
    expect(currencyFactor('KWD')).toBe(1000);
    expect(toMinorUnits(12.345, 'KWD')).toBe(12345);
    expect(fromMinorUnits(12345, 'KWD')).toBe(12.345);
  });

  it('converts percentages to basis points and rejects out-of-range inputs', () => {
    expect(percentToBps(0)).toBe(0);
    expect(percentToBps(8.25)).toBe(825);
    expect(bpsToPercent(825)).toBe(8.25);
    expect(percentToBps(100)).toBe(10000);
    expect(bpsToPercent(10000)).toBe(100);

    expect(() => percentToBps(-1)).toThrow(RangeError);
    expect(() => percentToBps(101)).toThrow(RangeError);
    expect(() => percentToBps(Number.NaN)).toThrow(RangeError);
  });

  it('converts quantities to milli-units accurately', () => {
    expect(quantityToMilli(1.5)).toBe(1500);
    expect(milliToQuantity(1500)).toBe(1.5);
    expect(quantityToMilli(0.333)).toBe(333);
    expect(milliToQuantity(333)).toBe(0.333);
    expect(quantityToMilli(0)).toBe(0);

    expect(() => quantityToMilli(-0.5)).toThrow(RangeError);
    expect(() => quantityToMilli(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('rejects NaN, Infinity, negative amounts, and unsafe integers', () => {
    expect(() => toMinorUnits(Number.NaN, 'USD')).toThrow(RangeError);
    expect(() => toMinorUnits(Number.POSITIVE_INFINITY, 'USD')).toThrow(RangeError);
    expect(() => toMinorUnits(-1, 'USD')).toThrow(RangeError);
    expect(() => toMinorUnits(Number.MAX_SAFE_INTEGER, 'USD')).toThrow(RangeError);
    expect(() => fromMinorUnits(1.5, 'USD')).toThrow(RangeError);
    expect(() => fromMinorUnits(Number.MAX_SAFE_INTEGER + 10, 'USD')).toThrow(RangeError);
  });
});
