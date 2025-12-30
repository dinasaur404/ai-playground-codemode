export type ViewMode = "codemode" | "toolcall" | "compare";

interface ViewModeToggleProps {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
  disabled?: boolean;
}

export function ViewModeToggle({
  mode,
  onChange,
  disabled
}: ViewModeToggleProps) {
  return (
    <div className="flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
          mode === "codemode"
            ? "bg-orange-100 text-orange-700 shadow-sm"
            : "text-gray-600 hover:text-gray-800 hover:bg-gray-100"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        onClick={() => !disabled && onChange("codemode")}
        disabled={disabled}
        title="Code Mode: LLM generates TypeScript code to call tools"
      >
        Code Mode
      </button>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
          mode === "toolcall"
            ? "bg-green-100 text-green-700 shadow-sm"
            : "text-gray-600 hover:text-gray-800 hover:bg-gray-100"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        onClick={() => !disabled && onChange("toolcall")}
        disabled={disabled}
        title="Tool Call: LLM calls tools directly (traditional)"
      >
        Tool Call
      </button>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
          mode === "compare"
            ? "bg-purple-100 text-purple-700 shadow-sm"
            : "text-gray-600 hover:text-gray-800 hover:bg-gray-100"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        onClick={() => !disabled && onChange("compare")}
        disabled={disabled}
        title="Compare: Side-by-side comparison of both approaches"
      >
        Compare
      </button>
    </div>
  );
}

export default ViewModeToggle;
