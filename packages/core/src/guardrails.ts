import { z } from 'zod';

/**
 * Guardrails decide what happens to a requested write before anything reaches a platform.
 * Hard limits reject outright; everything that adds spend from an agent waits for a human
 * by default. Pure functions: easy to test, easy to reason about.
 */
export const guardrailsSchema = z.object({
  /** Hard cap: no campaign may be set above this daily budget (USD). */
  maxDailyBudgetUsd: z.number().positive().default(1000),
  /** Hard cap: one change may raise a budget by at most this percent. */
  maxIncreasePct: z.number().positive().default(50),
  /** Agent (API key) writes that add spend need a human approval. */
  requireApprovalForAgents: z.boolean().default(true),
  /** Agents may raise a budget by up to this many USD without approval (0 = never). */
  agentAutoApproveIncreaseUsd: z.number().min(0).default(0),
  /** Pausing only lowers spend: let agents and rules do it right away. */
  autoApprovePause: z.boolean().default(true),
  /** Rule-triggered writes that add spend need approval too. */
  requireApprovalForRules: z.boolean().default(true),
  /** Writes by owners/admins in the dashboard still go through the queue. */
  requireApprovalForUsers: z.boolean().default(false),
  /** Content and review replies posted by agents need approval. */
  requireApprovalForPublishing: z.boolean().default(true),
  /** Pending requests expire after this many hours. */
  pendingTtlHours: z.number().int().min(1).max(24 * 30).default(72),
});
export type Guardrails = z.infer<typeof guardrailsSchema>;

export type Requester = 'user' | 'api_key' | 'system';
export type Decision = { outcome: 'execute' | 'pending' | 'reject'; notes: string[] };

export interface SpendChange {
  kind: 'campaign.pause' | 'campaign.resume' | 'campaign.set_budget';
  /** Current daily budget in USD, if known. */
  currentBudgetUsd: number | null;
  /** Requested daily budget in USD (set_budget only). */
  newBudgetUsd?: number;
}

const needsApproval = (g: Guardrails, by: Requester) =>
  by === 'api_key' ? g.requireApprovalForAgents : by === 'system' ? g.requireApprovalForRules : g.requireApprovalForUsers;

export function decideSpendChange(g: Guardrails, by: Requester, change: SpendChange): Decision {
  const notes: string[] = [];
  if (change.kind === 'campaign.pause') {
    if (g.autoApprovePause) return { outcome: 'execute', notes: ['Pausing lowers spend: allowed without approval'] };
    return needsApproval(g, by)
      ? { outcome: 'pending', notes: ['Pauses need approval in this workspace'] }
      : { outcome: 'execute', notes };
  }

  if (change.kind === 'campaign.resume') {
    if (change.currentBudgetUsd !== null && change.currentBudgetUsd > g.maxDailyBudgetUsd) {
      return { outcome: 'reject', notes: [`Daily budget $${change.currentBudgetUsd} is above the $${g.maxDailyBudgetUsd} cap`] };
    }
    return needsApproval(g, by)
      ? { outcome: 'pending', notes: ['Resuming adds spend: needs approval'] }
      : { outcome: 'execute', notes: ['Allowed for this requester'] };
  }

  const next = change.newBudgetUsd!;
  const cur = change.currentBudgetUsd;
  if (!(next > 0)) return { outcome: 'reject', notes: ['Budget must be positive'] };
  if (next > g.maxDailyBudgetUsd) {
    return { outcome: 'reject', notes: [`$${next}/day is above the $${g.maxDailyBudgetUsd}/day cap`] };
  }
  if (cur === null) {
    notes.push('Current budget unknown (sync first?)');
    return needsApproval(g, by) ? { outcome: 'pending', notes } : { outcome: 'execute', notes };
  }
  const delta = next - cur;
  if (delta > 0) {
    const pct = (delta / cur) * 100;
    if (pct > g.maxIncreasePct + 1e-9) {
      return { outcome: 'reject', notes: [`+${pct.toFixed(0)}% is above the ${g.maxIncreasePct}% per-change cap`] };
    }
    if (by === 'api_key' && delta <= g.agentAutoApproveIncreaseUsd) {
      return { outcome: 'execute', notes: [`+$${delta.toFixed(2)} is within the agent auto-approve allowance`] };
    }
    return needsApproval(g, by)
      ? { outcome: 'pending', notes: [`+$${delta.toFixed(2)}/day (+${pct.toFixed(0)}%) needs approval`] }
      : { outcome: 'execute', notes };
  }
  // Lowering a budget lowers spend.
  return { outcome: 'execute', notes: [`-$${(-delta).toFixed(2)}/day lowers spend`] };
}

/** New campaigns are created paused, but they are real objects with a budget: cap it and gate non-owners. */
export function decideNewCampaign(g: Guardrails, by: Requester, dailyBudgetUsd: number): Decision {
  if (!(dailyBudgetUsd > 0)) return { outcome: 'reject', notes: ['Budget must be positive'] };
  if (dailyBudgetUsd > g.maxDailyBudgetUsd) {
    return { outcome: 'reject', notes: [`$${dailyBudgetUsd}/day is above the $${g.maxDailyBudgetUsd}/day cap`] };
  }
  const notes = ['Created paused; resuming is a separate request'];
  return needsApproval(g, by) ? { outcome: 'pending', notes: ['Creating campaigns needs approval', ...notes] } : { outcome: 'execute', notes };
}

export function decidePublishing(g: Guardrails, by: Requester): Decision {
  if (by === 'user') return g.requireApprovalForUsers ? { outcome: 'pending', notes: ['Users need approval in this workspace'] } : { outcome: 'execute', notes: [] };
  return g.requireApprovalForPublishing
    ? { outcome: 'pending', notes: ['Publishing on your behalf needs approval'] }
    : { outcome: 'execute', notes: ['Publishing approval is off'] };
}
