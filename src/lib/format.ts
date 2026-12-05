/**
 * Strict editorial formatting for COTA.
 * Rule: NEVER display COP, USD, or any currency code/symbol text in UI.
 * Uses thousands separator (e.g. 1.240.000) and safe zero-division guards.
 */

const intFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
});

const oddsFormatter = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatAmount(value: number, privacyMode = false): string {
  if (privacyMode) return '••••••';
  if (!Number.isFinite(value)) return '0';
  return intFormatter.format(Math.round(value));
}

export function formatSignedAmount(value: number, privacyMode = false): string {
  if (privacyMode) return '••••••';
  if (!Number.isFinite(value) || value === 0) return '0';
  const rounded = Math.round(value);
  const abs = intFormatter.format(Math.abs(rounded));
  return rounded > 0 ? `+${abs}` : `-${abs}`;
}

export function formatOdds(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '1.00';
  return oddsFormatter.format(value);
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  return `${Math.round(value)}%`;
}

export function safeDivide(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : 0;
}

export function parseColombianMoneyInput(raw: string): number {
  const digitsOnly = raw.replace(/\D/g, '');
  if (!digitsOnly) return 0;
  const val = Number(digitsOnly);
  return Number.isFinite(val) ? val : 0;
}

export function parseOddsInput(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  const val = Number(normalized);
  if (!Number.isFinite(val) || val < 1) return 1;
  return val;
}
