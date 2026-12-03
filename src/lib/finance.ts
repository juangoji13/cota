import type { Bet, BetGroup, BetLeg } from '../types/cota';
import { safeDivide } from './format';

/**
 * Pure financial math rules for COTA (Section 7):
 * - Freebet: does not deduct real balance; net profit = (stake * total_odds) - stake
 * - Void leg: leg_odds becomes 1.00, recalculating total_odds & potential_payout
 * - Bet Builder: allows adjusting group_odds when a leg is voided
 * - Cash Out: closes ticket with actual_payout
 * - Division by zero: always returns 0, never NaN or Infinity
 */

export function calculatePotentialPayout(
  stake: number,
  totalOdds: number,
  isFreebet: boolean
): number {
  if (!Number.isFinite(stake) || !Number.isFinite(totalOdds) || stake < 0 || totalOdds < 1) {
    return 0;
  }
  if (isFreebet) {
    return Math.max(0, Math.round(stake * totalOdds - stake));
  }
  return Math.round(stake * totalOdds);
}

export function calculateTotalOdds(
  legs: Pick<BetLeg, 'status' | 'leg_odds' | 'group_id'>[],
  groups: Pick<BetGroup, 'id' | 'is_bet_builder' | 'group_odds'>[] = []
): number {
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const usedGroups = new Set<string>();
  let total = 1;

  for (const leg of legs) {
    if (leg.group_id && groupMap.has(leg.group_id)) {
      const grp = groupMap.get(leg.group_id)!;
      if (grp.is_bet_builder) {
        if (!usedGroups.has(grp.id)) {
          usedGroups.add(grp.id);
          const groupLegs = legs.filter((l) => l.group_id === grp.id);
          const allVoid = groupLegs.length > 0 && groupLegs.every((l) => l.status === 'void');
          const effectiveGroupOdds = allVoid ? 1 : Math.max(1, grp.group_odds);
          total *= effectiveGroupOdds;
        }
        continue;
      }
    }

    const effectiveOdds = leg.status === 'void' ? 1 : Math.max(1, leg.leg_odds);
    total *= effectiveOdds;
  }

  return Number(total.toFixed(4));
}

export function applyVoidToLeg(
  bet: Bet,
  legId: string,
  adjustedGroupOdds?: number
): Bet {
  const updatedLegs = bet.legs.map((leg) =>
    leg.id === legId ? { ...leg, status: 'void' as const, leg_odds: 1 } : leg
  );

  const targetLeg = bet.legs.find((l) => l.id === legId);
  const updatedGroups = (bet.groups ?? []).map((grp) => {
    if (
      targetLeg?.group_id === grp.id &&
      grp.is_bet_builder &&
      typeof adjustedGroupOdds === 'number' &&
      adjustedGroupOdds >= 1
    ) {
      return { ...grp, group_odds: adjustedGroupOdds };
    }
    return grp;
  });

  const newTotalOdds = calculateTotalOdds(updatedLegs, updatedGroups);
  const newPotentialPayout = calculatePotentialPayout(bet.stake, newTotalOdds, bet.is_freebet);

  const allVoid = updatedLegs.length > 0 && updatedLegs.every((l) => l.status === 'void');

  return {
    ...bet,
    legs: updatedLegs,
    groups: updatedGroups,
    total_odds: newTotalOdds,
    potential_payout: newPotentialPayout,
    status: allVoid ? 'void' : bet.status,
    actual_payout: allVoid && !bet.is_freebet ? bet.stake : bet.actual_payout,
    settled_at: allVoid ? new Date().toISOString() : bet.settled_at,
  };
}

export function applyCashOut(bet: Bet, cashoutAmount: number): Bet {
  const safeAmount = Number.isFinite(cashoutAmount) && cashoutAmount >= 0 ? cashoutAmount : 0;
  return {
    ...bet,
    status: 'cashout',
    actual_payout: safeAmount,
    settled_at: new Date().toISOString(),
  };
}

export function calculateYieldPct(netInPlay: number, realStaked: number): number {
  return safeDivide(netInPlay * 100, realStaked);
}

export function calculateRealStakeSum(bets: Pick<Bet, 'is_freebet' | 'stake'>[]): number {
  return bets
    .filter((b) => !b.is_freebet)
    .reduce((sum, b) => sum + (Number.isFinite(b.stake) ? b.stake : 0), 0);
}

export type GroupedLegItem =
  | { type: 'single'; leg: BetLeg }
  | {
      type: 'bet_builder';
      id: string;
      matchName: string;
      groupOdds: number;
      legs: BetLeg[];
    };

export function groupBetLegs(bet: Bet): GroupedLegItem[] {
  const groupMap = new Map((bet.groups ?? []).map((g) => [g.id, g]));
  const items: GroupedLegItem[] = [];
  const addedGroups = new Set<string>();

  // Check if all legs belong to a single match with <= 1.01 odds and no explicit groups
  const hasExplicitGroups = (bet.groups ?? []).some((g) => g.is_bet_builder);
  if (!hasExplicitGroups && bet.legs.length >= 2) {
    const uniqueMatches = new Set(bet.legs.map((l) => l.match_name.trim().toLowerCase()));
    if (uniqueMatches.size === 1 && bet.legs.every((l) => l.leg_odds <= 1.01)) {
      return [
        {
          type: 'bet_builder',
          id: `${bet.id}-bb-auto`,
          matchName: bet.legs[0].match_name,
          groupOdds: bet.total_odds,
          legs: bet.legs,
        },
      ];
    }
  }

  for (const leg of bet.legs) {
    if (leg.group_id && groupMap.has(leg.group_id)) {
      const grp = groupMap.get(leg.group_id)!;
      if (grp.is_bet_builder) {
        if (!addedGroups.has(grp.id)) {
          addedGroups.add(grp.id);
          items.push({
            type: 'bet_builder',
            id: grp.id,
            matchName: grp.match_name || leg.match_name,
            groupOdds: grp.group_odds,
            legs: bet.legs.filter((l) => l.group_id === grp.id),
          });
        }
        continue;
      }
    }
    items.push({ type: 'single', leg });
  }

  return items;
}
