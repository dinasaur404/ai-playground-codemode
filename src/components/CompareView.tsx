import { isToolUIPart, type UIMessage } from "ai";
import { ReasoningCard } from "./ReasoningCard";
import { ToolCallCard } from "./ToolCallCard";
import { Streamdown } from "streamdown";

interface CompareViewProps {
  codemodeMessages: UIMessage[];
  toolcallMessages: UIMessage[];
  codemodeLoading: boolean;
  toolcallLoading: boolean;
  codemodeStreaming: boolean;
  toolcallStreaming: boolean;
}

function MessageList({
  messages,
  loading,
  streaming,
  label,
  color
}: {
  messages: UIMessage[];
  loading: boolean;
  streaming: boolean;
  label: string;
  color: "orange" | "green";
}) {
  const bgColor = color === "orange" ? "bg-orange-100" : "bg-green-100";
  const borderColor =
    color === "orange" ? "border-orange-200" : "border-green-200";
  const textColor = color === "orange" ? "text-orange-700" : "text-green-700";

  return (
    <div
      className={`flex-1 overflow-auto border ${borderColor} rounded-lg bg-white min-w-0`}
    >
      {/* Header */}
      <div
        className={`sticky top-0 ${bgColor} px-3 py-2 border-b ${borderColor} z-10`}
      >
        <span className={`font-semibold text-sm ${textColor}`}>{label}</span>
      </div>

      {/* Messages */}
      <ul className="p-3 space-y-3">
        {messages.map((message) => {
          if (message.role === "user") {
            return (
              <li
                key={message.id}
                className="flex items-start border-b border-b-gray-100 pb-2"
              >
                <div className="mr-2 flex-shrink-0">
                  <span className="px-2 py-1 bg-violet-100 rounded text-xs text-violet-700">
                    User
                  </span>
                </div>
                <div className="text-sm text-gray-700 break-words min-w-0">
                  {message.parts
                    .filter((part) => part.type === "text")
                    .map((part, i) => (
                      <span key={i}>{(part as { text: string }).text}</span>
                    ))}
                </div>
              </li>
            );
          }

          const renderedParts = message.parts
            .map((part, i) => {
              if (part.type === "text") {
                const textPart = part as { text: string };
                if (!textPart.text || textPart.text.trim() === "") return null;
                return (
                  <li key={i} className="text-sm">
                    <Streamdown className="prose prose-sm max-w-none">
                      {textPart.text}
                    </Streamdown>
                  </li>
                );
              }

              if (part.type === "reasoning") {
                const reasoningPart = part as {
                  type: "reasoning";
                  text: string;
                  state?: "streaming" | "done";
                };
                if (!reasoningPart.text || reasoningPart.text.trim() === "")
                  return null;
                return (
                  <li key={i}>
                    <ReasoningCard part={reasoningPart} />
                  </li>
                );
              }

              if (isToolUIPart(part)) {
                return (
                  <li key={i}>
                    <ToolCallCard
                      part={
                        part as {
                          type: string;
                          state?: string;
                          input: unknown;
                          output?: unknown;
                        }
                      }
                    />
                  </li>
                );
              }

              return null;
            })
            .filter(Boolean);

          if (renderedParts.length === 0) return null;

          return (
            <div key={message.id} className="space-y-2">
              {renderedParts}
            </div>
          );
        })}

        {/* Loading indicator */}
        {(loading || streaming) &&
          (messages.length === 0 ||
            messages[messages.length - 1]?.role !== "assistant" ||
            messages[messages.length - 1]?.parts.length === 0) && (
            <li className="flex items-center gap-1 py-2">
              <div
                className="size-1.5 rounded-full bg-gray-400 animate-bounce"
                style={{ animationDelay: "0s" }}
              />
              <div
                className="size-1.5 rounded-full bg-gray-400 animate-bounce"
                style={{ animationDelay: "0.1s" }}
              />
              <div
                className="size-1.5 rounded-full bg-gray-400 animate-bounce"
                style={{ animationDelay: "0.2s" }}
              />
            </li>
          )}

        {/* Empty state */}
        {messages.length === 0 && !loading && !streaming && (
          <li className="text-gray-400 text-sm text-center py-4">
            No messages yet
          </li>
        )}
      </ul>
    </div>
  );
}

export function CompareView({
  codemodeMessages,
  toolcallMessages,
  codemodeLoading,
  toolcallLoading,
  codemodeStreaming,
  toolcallStreaming
}: CompareViewProps) {
  return (
    <div className="flex gap-3 h-full overflow-hidden p-3">
      <MessageList
        messages={codemodeMessages}
        loading={codemodeLoading}
        streaming={codemodeStreaming}
        label="Code Mode"
        color="orange"
      />
      <MessageList
        messages={toolcallMessages}
        loading={toolcallLoading}
        streaming={toolcallStreaming}
        label="Tool Call"
        color="green"
      />
    </div>
  );
}

export default CompareView;
