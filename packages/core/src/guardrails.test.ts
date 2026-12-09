import { describe, expect, it } from 'vitest';
import { decidePublishing, decideSpendChange, guardrailsSchema } from './guardrails';

const g = guardrailsSchema.parse({});

describe('guardrails', () => {
  it('lets anyone pause right away by default', () => {
    expect(decideSpendChange(g, 'api_key', { kind: 'campaign.pause', currentBudgetUsd: 50 }).outcome).toBe('execute');
    expect(decideSpendChange({ ...g, autoApprovePause: false }, 'api_key', { kind: 'campaign.pause', currentBudgetUsd: 50 }).outcome).toBe('pending');
  });

  it('queues agent spend increases and lets owners act directly', () => {
    const up = { kind: 'campaign.set_budget' as const, currentBudgetUsd: 100, newBudgetUsd: 120 };
    expect(decideSpendChange(g, 'api_key', up).outcome).toBe('pending');
    expect(decideSpendChange(g, 'system', up).outcome).toBe('pending');
    expect(decideSpendChange(g, 'user', up).outcome).toBe('execute');
    expect(decideSpendChange({ ...g, agentAutoApproveIncreaseUsd: 25 }, 'api_key', up).outcome).toBe('execute');
  });

  it('enforces hard caps for everyone', () => {
    expect(decideSpendChange(g, 'user', { kind: 'campaign.set_budget', currentBudgetUsd: 100, newBudgetUsd: 151 }).outcome).toBe('reject');
    expect(decideSpendChange(g, 'user', { kind: 'campaign.set_budget', currentBudgetUsd: 100, newBudgetUsd: 150 }).outcome).toBe('execute');
    expect(decideSpendChange(g, 'user', { kind: 'campaign.set_budget', currentBudgetUsd: 900, newBudgetUsd: 1001 }).outcome).toBe('reject');
    expect(decideSpendChange(g, 'user', { kind: 'campaign.resume', currentBudgetUsd: 5000 }).outcome).toBe('reject');
  });

  it('runs budget cuts right away and queues unknown baselines for agents', () => {
    expect(decideSpendChange(g, 'api_key', { kind: 'campaign.set_budget', currentBudgetUsd: 100, newBudgetUsd: 40 }).outcome).toBe('execute');
    expect(decideSpendChange(g, 'api_key', { kind: 'campaign.set_budget', currentBudgetUsd: null, newBudgetUsd: 40 }).outcome).toBe('pending');
  });

  it('gates publishing for agents', () => {
    expect(decidePublishing(g, 'api_key').outcome).toBe('pending');
    expect(decidePublishing(g, 'user').outcome).toBe('execute');
  });
});
