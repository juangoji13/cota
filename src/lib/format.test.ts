import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  formatOdds,
  formatSignedAmount,
  parseColombianMoneyInput,
  safeDivide,
} from './format';

describe('format utilities (no currency text, safe division)', () => {
  it('formats thousands with dot separator and zero currency labels', () => {
    const out = formatAmount(1240000);
    expect(out).toBe('1.240.000');
    expect(out).not.toMatch(/COP|USD|\$/i);
  });

  it('masks amounts in privacy mode', () => {
    expect(formatAmount(540000, true)).toBe('••••••');
    expect(formatSignedAmount(-80000, true)).toBe('••••••');
  });

  it('returns 0 on division by zero and never NaN or Infinity', () => {
    expect(safeDivide(100, 0)).toBe(0);
    expect(safeDivide(0, 0)).toBe(0);
    expect(Number.isNaN(safeDivide(10, 0))).toBe(false);
    expect(Number.isFinite(safeDivide(10, 0))).toBe(true);
  });

  it('formats odds with two decimals even >= 1000', () => {
    expect(formatOdds(4.85)).toBe('4.85');
    expect(formatOdds(1250.5)).toBe('1250.50');
    expect(formatOdds(0)).toBe('1.00');
  });

  it('parses Colombian thousands-separated money strings as integer pesos', () => {
    expect(parseColombianMoneyInput('20.212')).toBe(20212);
    expect(parseColombianMoneyInput('$133.399')).toBe(133399);
    expect(parseColombianMoneyInput('15,000')).toBe(15000);
    expect(parseColombianMoneyInput('')).toBe(0);
  });
});
