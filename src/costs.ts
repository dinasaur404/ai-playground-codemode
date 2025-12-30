/**
 * Cost estimation utilities for token usage tracking.
 *
 * Workers AI uses "neurons" as the billing unit.
 * External providers use dollars per 1K tokens.
 */

// Workers AI neuron costs (neurons per 1K tokens)
// Source: https://developers.cloudflare.com/workers-ai/platform/pricing/
export const WORKERS_AI_COSTS: Record<
  string,
  { input: number; output: number }
> = {
  // Llama models
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { input: 0.37, output: 0.52 },
  "@cf/meta/llama-3.1-70b-instruct": { input: 0.74, output: 0.99 },
  "@cf/meta/llama-3.1-8b-instruct": { input: 0.04, output: 0.06 },
  "@cf/meta/llama-3-8b-instruct": { input: 0.04, output: 0.06 },
  "@cf/meta/llama-4-scout-17b-16e-instruct": { input: 0.1, output: 0.2 },

  // Qwen models
  "@cf/qwen/qwen3-30b-a3b-fp8": { input: 0.15, output: 0.3 },
  "@cf/qwen/qwen2.5-72b-instruct": { input: 0.74, output: 0.99 },
  "@cf/qwen/qwen2.5-coder-32b-instruct": { input: 0.37, output: 0.52 },

  // Mistral models
  "@cf/mistral/mistral-7b-instruct-v0.1": { input: 0.04, output: 0.06 },
  "@cf/mistral/mistral-7b-instruct-v0.2": { input: 0.04, output: 0.06 },

  // DeepSeek models
  "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b": { input: 0.37, output: 0.52 },

  // Google models
  "@cf/google/gemma-7b-it": { input: 0.04, output: 0.06 },
  "@cf/google/gemma-2b-it": { input: 0.02, output: 0.03 }
};

// External provider costs ($ per 1K tokens)
// Sources: OpenAI, Anthropic, Google AI pricing pages
export const PROVIDER_COSTS: Record<string, { input: number; output: number }> =
  {
    // OpenAI models
    "openai/gpt-4o": { input: 0.0025, output: 0.01 },
    "openai/gpt-4o-mini": { input: 0.00015, output: 0.0006 },
    "openai/gpt-4-turbo": { input: 0.01, output: 0.03 },
    "openai/gpt-4": { input: 0.03, output: 0.06 },
    "openai/gpt-3.5-turbo": { input: 0.0005, output: 0.0015 },
    "openai/o1": { input: 0.015, output: 0.06 },
    "openai/o1-mini": { input: 0.003, output: 0.012 },
    "gpt-4o": { input: 0.0025, output: 0.01 },
    "gpt-4o-mini": { input: 0.00015, output: 0.0006 },
    "gpt-5.2": { input: 0.0025, output: 0.01 }, // Assuming similar to gpt-4o

    // Anthropic models
    "anthropic/claude-3-5-sonnet-20241022": { input: 0.003, output: 0.015 },
    "anthropic/claude-sonnet-4-5-20250929": { input: 0.003, output: 0.015 },
    "anthropic/claude-3-5-haiku-20241022": { input: 0.0008, output: 0.004 },
    "anthropic/claude-3-opus-20240229": { input: 0.015, output: 0.075 },
    "anthropic/claude-3-sonnet-20240229": { input: 0.003, output: 0.015 },
    "anthropic/claude-3-haiku-20240307": { input: 0.00025, output: 0.00125 },
    "claude-3-5-sonnet-20241022": { input: 0.003, output: 0.015 },
    "claude-sonnet-4-5-20250929": { input: 0.003, output: 0.015 },

    // Google models
    "google/gemini-2.0-flash": { input: 0.0001, output: 0.0004 },
    "google/gemini-1.5-pro": { input: 0.00125, output: 0.005 },
    "google/gemini-1.5-flash": { input: 0.000075, output: 0.0003 },
    "google-ai-studio/gemini-3-pro-preview": { input: 0.00125, output: 0.005 },
    "gemini-2.0-flash": { input: 0.0001, output: 0.0004 },

    // xAI models
    "xai/grok-2": { input: 0.002, output: 0.01 },
    "xai/grok-4-1-fast-reasoning": { input: 0.003, output: 0.015 },
    "grok-2": { input: 0.002, output: 0.01 }
  };

export interface CostResult {
  neurons?: number;
  dollars?: number;
  isWorkersAI: boolean;
}

/**
 * Calculate the cost for a given model and token usage.
 */
export function calculateCost(
  model: string,
  inputTokens: number,
  outputTokens: number
): CostResult {
  // Check Workers AI models first
  if (model.startsWith("@cf/")) {
    const costs = WORKERS_AI_COSTS[model];
    if (costs) {
      const neurons =
        (inputTokens / 1000) * costs.input +
        (outputTokens / 1000) * costs.output;
      return { neurons, isWorkersAI: true };
    }
    // Default Workers AI cost if model not found
    return {
      neurons: (inputTokens / 1000) * 0.1 + (outputTokens / 1000) * 0.2,
      isWorkersAI: true
    };
  }

  // Check external provider models
  const costs = PROVIDER_COSTS[model];
  if (costs) {
    const dollars =
      (inputTokens / 1000) * costs.input + (outputTokens / 1000) * costs.output;
    return { dollars, isWorkersAI: false };
  }

  // Try to match by model name without provider prefix
  for (const [key, value] of Object.entries(PROVIDER_COSTS)) {
    if (model.includes(key) || key.includes(model)) {
      const dollars =
        (inputTokens / 1000) * value.input +
        (outputTokens / 1000) * value.output;
      return { dollars, isWorkersAI: false };
    }
  }

  // Unknown model - return no cost estimate
  return { isWorkersAI: false };
}

// Workers AI neuron to dollar conversion rate
// Source: https://developers.cloudflare.com/workers-ai/platform/pricing/
// $0.011 per 1,000 neurons
const NEURONS_TO_DOLLARS = 0.011 / 1000;

/**
 * Format a cost result for display.
 * Returns empty string for very small costs (< $0.01)
 */
export function formatCost(cost: CostResult): string {
  let dollars: number | undefined;

  if (cost.neurons !== undefined) {
    dollars = cost.neurons * NEURONS_TO_DOLLARS;
  } else if (cost.dollars !== undefined) {
    dollars = cost.dollars;
  }

  // Don't show cost if it's less than a cent
  if (dollars === undefined || dollars < 0.01) {
    return "";
  }

  return `~$${dollars.toFixed(2)}`;
}

/**
 * Calculate the percentage difference between two token counts.
 */
export function calculateSavingsPercent(
  tokenCount1: number,
  tokenCount2: number
): number {
  if (tokenCount1 === 0 && tokenCount2 === 0) return 0;
  const max = Math.max(tokenCount1, tokenCount2);
  const diff = Math.abs(tokenCount1 - tokenCount2);
  return Math.round((diff / max) * 100);
}
