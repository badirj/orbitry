import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { AppError } from './errors';

export interface AiRequest<T> {
  /** Stable instructions (cached by the API across calls). */
  system: string;
  /** The task, with any untrusted text already wrapped in tags. */
  prompt: string;
  schema: z.ZodType<T>;
  effort?: 'low' | 'medium' | 'high';
}

/** What the assistant needs from a model. Tests plug in a fake; production uses Claude. */
export interface AiProvider {
  model: string;
  generate<T>(req: AiRequest<T>): Promise<T>;
}

export const DEFAULT_AI_MODEL = 'claude-opus-5-5';

/**
 * Claude through the official SDK: structured output validated against the zod schema, and
 * server-side fallbacks so a false-positive refusal is retried on a fallback model instead of failing.
 */
export function anthropicProvider(opts: { apiKey?: string; model?: string; client?: Anthropic } = {}): AiProvider {
  const client = opts.client ?? new Anthropic(opts.apiKey ? { apiKey: opts.apiKey } : {});
  const model = opts.model || DEFAULT_AI_MODEL;
  return {
    model,
    async generate<T>(req: AiRequest<T>): Promise<T> {
      let res;
      try {
        res = await client.beta.messages.parse({
          model,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: req.prompt }],
          output_config: { effort: req.effort ?? 'medium', format: betaZodOutputFormat(req.schema as z.ZodType<T>) },
        });
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) throw new AppError('upstream_error', 'AI is not set up: the Anthropic API key was rejected');
        if (err instanceof Anthropic.RateLimitError) throw new AppError('upstream_error', 'AI is busy (rate limited). Try again in a minute.');
        if (err instanceof Anthropic.APIError) throw new AppError('upstream_error', `AI request failed (${err.status ?? 'network'})`);
        throw err;
      }
      if (res.stop_reason === 'refusal') throw new AppError('bad_request', 'The AI declined this request. Rephrase the brief and try again.');
      if (res.stop_reason === 'max_tokens' || !res.parsed_output) throw new AppError('upstream_error', 'The AI returned an incomplete answer. Try again.');
      return res.parsed_output as T;
    },
  };
}

/** AI is on when an Anthropic credential is configured. ORBITRY_AI=off turns it off anyway. */
export function aiFromEnv(env: Record<string, string | undefined> = process.env): AiProvider | null {
  if (env.ORBITRY_AI === 'off') return null;
  if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) return null;
  return anthropicProvider({ model: env.ORBITRY_AI_MODEL });
}
