import { calculateCost, formatCost, calculateSavingsPercent } from "../costs";
import type { UsageData } from "./UsageDisplay";

interface SessionSummaryModalProps {
  visible: boolean;
  onClose: () => void;
  onNewSession: () => void;
  codemodeUsage: UsageData;
  toolcallUsage: UsageData;
  model: string;
  isCompareMode: boolean;
}

export function SessionSummaryModal({
  visible,
  onClose,
  onNewSession,
  codemodeUsage,
  toolcallUsage,
  model,
  isCompareMode
}: SessionSummaryModalProps) {
  if (!visible) return null;

  const codemodeTotal = codemodeUsage.inputTokens + codemodeUsage.outputTokens;
  const toolcallTotal = toolcallUsage.inputTokens + toolcallUsage.outputTokens;

  const codemodeCost = calculateCost(
    model,
    codemodeUsage.inputTokens,
    codemodeUsage.outputTokens
  );
  const toolcallCost = calculateCost(
    model,
    toolcallUsage.inputTokens,
    toolcallUsage.outputTokens
  );

  const savingsPercent = calculateSavingsPercent(codemodeTotal, toolcallTotal);
  const winner =
    codemodeTotal < toolcallTotal
      ? "codemode"
      : codemodeTotal > toolcallTotal
        ? "toolcall"
        : "tie";

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-xl p-6 max-w-md w-full mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold mb-4">Session Summary</h3>

        <div className="space-y-4 mb-6">
          {/* Code Mode Stats */}
          <div
            className={`p-4 rounded-lg ${winner === "codemode" ? "bg-orange-50 border border-orange-200" : "bg-gray-50"}`}
          >
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-orange-700">
                  Code Mode
                </span>
                {winner === "codemode" && (
                  <span className="text-xs px-1.5 py-0.5 bg-orange-200 text-orange-800 rounded">
                    Winner
                  </span>
                )}
              </div>
              <span className="text-sm font-mono">
                {codemodeTotal.toLocaleString()} tokens
              </span>
            </div>
            <div className="flex justify-between text-xs text-gray-500 mt-1">
              <span>Input: {codemodeUsage.inputTokens.toLocaleString()}</span>
              <span>Output: {codemodeUsage.outputTokens.toLocaleString()}</span>
            </div>
            {formatCost(codemodeCost) && (
              <div className="text-xs text-gray-400 mt-1">
                Est. cost: {formatCost(codemodeCost)}
              </div>
            )}
          </div>

          {/* Tool Call Stats - only show in compare mode */}
          {isCompareMode && (
            <div
              className={`p-4 rounded-lg ${winner === "toolcall" ? "bg-green-50 border border-green-200" : "bg-gray-50"}`}
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-green-700">
                    Tool Call
                  </span>
                  {winner === "toolcall" && (
                    <span className="text-xs px-1.5 py-0.5 bg-green-200 text-green-800 rounded">
                      Winner
                    </span>
                  )}
                </div>
                <span className="text-sm font-mono">
                  {toolcallTotal.toLocaleString()} tokens
                </span>
              </div>
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>Input: {toolcallUsage.inputTokens.toLocaleString()}</span>
                <span>
                  Output: {toolcallUsage.outputTokens.toLocaleString()}
                </span>
              </div>
              {formatCost(toolcallCost) && (
                <div className="text-xs text-gray-400 mt-1">
                  Est. cost: {formatCost(toolcallCost)}
                </div>
              )}
            </div>
          )}

          {/* Comparison Result - only show in compare mode */}
          {isCompareMode && codemodeTotal > 0 && toolcallTotal > 0 && (
            <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
              <div className="text-sm text-purple-800">
                {winner === "tie" ? (
                  <span className="font-medium">It's a tie!</span>
                ) : winner === "codemode" ? (
                  <>
                    <span className="font-semibold text-orange-700">
                      Code Mode
                    </span>{" "}
                    used{" "}
                    <span className="font-semibold">
                      {savingsPercent}% fewer
                    </span>{" "}
                    tokens
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-green-700">
                      Tool Call
                    </span>{" "}
                    used{" "}
                    <span className="font-semibold">
                      {savingsPercent}% fewer
                    </span>{" "}
                    tokens
                  </>
                )}
              </div>
              {savingsPercent > 0 && winner !== "tie" && (
                <div className="text-xs text-purple-600 mt-1">
                  Saved{" "}
                  {Math.abs(codemodeTotal - toolcallTotal).toLocaleString()}{" "}
                  tokens
                </div>
              )}
            </div>
          )}

          {/* No usage message */}
          {codemodeTotal === 0 && toolcallTotal === 0 && (
            <div className="p-4 bg-gray-50 rounded-lg text-center text-gray-500 text-sm">
              No messages sent yet
            </div>
          )}
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            onClick={onNewSession}
            className="flex-1 px-4 py-2 bg-orange-500 text-white rounded-lg text-sm hover:bg-orange-600 transition-colors"
          >
            New Session
          </button>
        </div>
      </div>
    </div>
  );
}

export default SessionSummaryModal;
