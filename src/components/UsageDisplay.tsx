import { calculateCost, formatCost } from "../costs";

export interface UsageData {
  inputTokens: number;
  outputTokens: number;
}

interface UsageDisplayProps {
  usage: UsageData;
  model: string;
  showCost?: boolean;
  compact?: boolean;
  className?: string;
}

export function UsageDisplay({
  usage,
  model,
  showCost = true,
  compact = false,
  className = ""
}: UsageDisplayProps) {
  const total = usage.inputTokens + usage.outputTokens;
  const cost = showCost
    ? calculateCost(model, usage.inputTokens, usage.outputTokens)
    : null;
  const costStr = cost ? formatCost(cost) : "";

  if (compact) {
    return (
      <span className={`text-xs text-gray-500 ${className}`}>
        {total.toLocaleString()} tokens
        {costStr && <span className="ml-1">({costStr})</span>}
      </span>
    );
  }

  return (
    <div className={`text-xs ${className}`}>
      <div className="flex items-center gap-2">
        <span className="text-gray-600 font-medium">
          {total.toLocaleString()} tokens
        </span>
        {costStr && <span className="text-gray-400">{costStr}</span>}
      </div>
      <div className="flex gap-3 text-gray-400 mt-0.5">
        <span>In: {usage.inputTokens.toLocaleString()}</span>
        <span>Out: {usage.outputTokens.toLocaleString()}</span>
      </div>
    </div>
  );
}

export default UsageDisplay;
