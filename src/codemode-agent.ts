import { createWorkersAI } from "workers-ai-provider";
import { callable } from "agents";
import { AIChatAgent } from "@cloudflare/ai-chat";
import type { MCPClientOAuthResult } from "agents/mcp";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type StreamTextOnFinishCallback,
  stepCountIs,
  streamText,
  type ToolSet,
  type LanguageModel
} from "ai";
import { experimental_codemode as codemode } from "@cloudflare/codemode/ai";
import { cleanupMessages } from "./utils";
import { nanoid } from "nanoid";
import { createAiGateway } from "ai-gateway-provider";
import { createOpenAI as createOpenAIGateway } from "ai-gateway-provider/providers/openai";
import { createAnthropic as createAnthropicGateway } from "ai-gateway-provider/providers/anthropic";
import { createGoogleGenerativeAI as createGoogleGateway } from "ai-gateway-provider/providers/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { env } from "cloudflare:workers";

const workersAi = createWorkersAI({
  binding: env.AI,
  gateway: {
    id: "ai-playground"
  }
});

export interface PlaygroundCodeModeState {
  model: string;
  temperature: number;
  stream: boolean;
  system: string;
  // External provider models mode
  useExternalProvider?: boolean;
  externalProvider?: "openai" | "anthropic" | "google" | "xai";
  externalModel?: string;
  authMethod?: "provider-key" | "gateway";
  // Provider key auth (BYOK)
  providerApiKey?: string;
  // Gateway auth (Unified Billing)
  gatewayAccountId?: string;
  gatewayId?: string;
  gatewayApiKey?: string;
}

// Usage tracking type
interface UsageData {
  inputTokens: number;
  outputTokens: number;
}

/**
 * Code Mode Agent implementation that uses experimental_codemode
 * to have the LLM generate code that calls MCP tools instead of
 * making direct tool calls.
 */
export class PlaygroundCodeMode extends AIChatAgent<
  Env,
  PlaygroundCodeModeState
> {
  initialState: PlaygroundCodeModeState = {
    model: "@cf/qwen/qwen3-30b-a3b-fp8",
    temperature: 1,
    stream: true,
    system:
      "You are a helpful assistant that can do various tasks using MCP tools.",
    useExternalProvider: false,
    externalProvider: "openai",
    authMethod: "provider-key"
  };

  // Store tools for callTool callback
  private currentTools: ToolSet = {};

  onStart() {
    // Configure OAuth callback to close popup window after authentication
    this.mcp.configureOAuthCallback({
      customHandler: (result: MCPClientOAuthResult) => {
        if (result.authSuccess) {
          return new Response("<script>window.close();</script>", {
            headers: { "content-type": "text/html" },
            status: 200
          });
        }
        return new Response(
          `<script>alert('Authentication failed: ${result.authError}'); window.close();</script>`,
          {
            headers: { "content-type": "text/html" },
            status: 200
          }
        );
      }
    });
  }

  /**
   * Handles incoming chat messages using Code Mode.
   * Instead of passing tools directly to the LLM, we wrap them with codemode()
   * which makes the LLM generate TypeScript code to call the tools.
   */
  async onChatMessage(
    onFinish: StreamTextOnFinishCallback<ToolSet>,
    _options?: { abortSignal?: AbortSignal }
  ) {
    let tools: ToolSet = {};
    try {
      tools = this.mcp.getAITools();
      this.currentTools = tools; // Store for callTool callback
    } catch (e) {
      console.error("Failed to get AI tools", e);
    }

    await this.ensureDestroy();

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        // Clean up incomplete tool calls to prevent API errors
        const cleanedMessages = cleanupMessages(this.messages);

        // Determine which model provider to use
        const modelProvider = this.getModelProvider();

        // Check if we have tools to wrap with codemode
        const hasTools = Object.keys(tools).length > 0;

        let systemPrompt = this.state.system;
        let finalTools = tools;

        if (hasTools) {
          try {
            console.log(
              "[CodeMode] Initializing codemode with",
              Object.keys(tools).length,
              "tools"
            );
            console.log("[CodeMode] LOADER binding:", !!this.env.LOADER);
            console.log(
              "[CodeMode] globalOutbound binding:",
              !!this.env.globalOutbound
            );

            // Wrap tools with codemode - this converts tools to a TypeScript API
            // and returns a single "codemode" tool that executes generated code
            // Use ctx.exports to call the CodeModeProxy entrypoint with props
            // This allows the proxy to call back into this specific DO instance
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const ctxWithExports = this.ctx as any;
            console.log(
              "[CodeMode] ctx.exports available:",
              !!ctxWithExports.exports
            );

            const proxy = ctxWithExports.exports.CodeModeProxy({
              props: {
                binding: "PlaygroundCodeMode",
                name: this.name,
                callback: "callTool"
              }
            });
            console.log("[CodeMode] Proxy created:", !!proxy);

            const codemodeResult = await codemode({
              prompt: this.state.system,
              tools,
              globalOutbound: this.env.globalOutbound,
              loader: this.env.LOADER,
              proxy: proxy as typeof this.env.CodeModeProxy
            });
            console.log(
              "[CodeMode] codemode() returned:",
              !!codemodeResult,
              "tools:",
              Object.keys(codemodeResult?.tools || {}).length
            );

            systemPrompt = codemodeResult.prompt;

            // Wrap the codemode tool to capture GPT-4.1 usage
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const originalCodemodeTool = codemodeResult.tools.codemode as any;
            const trackUsageFn = this.trackUsage.bind(this);
            const wrappedTools: ToolSet = {
              ...codemodeResult.tools,
              codemode: {
                ...originalCodemodeTool,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                execute: async (args: any, context: any) => {
                  const result = await originalCodemodeTool.execute?.(
                    args,
                    context
                  );
                  // Track GPT-4.1 code generation tokens
                  if (result?.codegenUsage) {
                    await trackUsageFn(result.codegenUsage);
                    console.log(
                      "[CodeMode] GPT-4.1 usage:",
                      result.codegenUsage
                    );
                  }
                  return result;
                }
              }
            };
            finalTools = wrappedTools;
          } catch (e) {
            const error = e as Error;
            console.error(
              "[CodeMode] FAILED to initialize codemode:",
              error.message,
              error.stack
            );
            console.error("[CodeMode] Falling back to direct tool calls");
            // Fall back to direct tool calling if codemode fails
          }
        }

        const result = streamText({
          system: systemPrompt,
          messages: await convertToModelMessages(cleanedMessages),
          model: modelProvider,
          tools: finalTools,
          onFinish: async (event) => {
            // Track token usage
            await this.trackUsage(event.usage);
            onFinish(
              event as unknown as Parameters<
                StreamTextOnFinishCallback<ToolSet>
              >[0]
            );
          },
          temperature: this.state.temperature,
          stopWhen: stepCountIs(10)
        });

        writer.merge(result.toUIMessageStream());
      }
    });

    return createUIMessageStreamResponse({ stream });
  }

  /**
   * Tool execution callback for CodeModeProxy.
   * This is called when the sandboxed code needs to execute a tool.
   */
  callTool(functionName: string, args: unknown) {
    const tool = this.currentTools[functionName];
    if (!tool || !tool.execute) {
      throw new Error(
        `Tool "${functionName}" not found or has no execute method`
      );
    }
    // args is the input object passed directly from the generated code
    return tool.execute(args ?? {}, {
      abortSignal: new AbortController().signal,
      toolCallId: `codemode-${nanoid(8)}`,
      messages: []
    });
  }

  /**
   * Get the appropriate model provider based on state configuration.
   */
  private getModelProvider(): LanguageModel {
    if (
      this.state.useExternalProvider &&
      this.state.externalProvider &&
      this.state.externalModel
    ) {
      // Extract model name from provider/model format (e.g., "openai/gpt-5.2" -> "gpt-5.2")
      let modelName = this.state.externalModel;
      if (modelName.includes("/")) {
        modelName = modelName.split("/")[1];
      }

      if (
        this.state.authMethod === "gateway" &&
        this.state.gatewayAccountId &&
        this.state.gatewayId &&
        this.state.gatewayApiKey
      ) {
        // Use AI Gateway with unified billing
        const gateway = createAiGateway({
          accountId: this.state.gatewayAccountId,
          gateway: this.state.gatewayId,
          apiKey: this.state.gatewayApiKey
        });

        let baseModel: LanguageModel;
        if (this.state.externalProvider === "openai") {
          const openai = createOpenAIGateway();
          baseModel = openai.chat(modelName);
        } else if (this.state.externalProvider === "anthropic") {
          const anthropic = createAnthropicGateway();
          baseModel = anthropic.chat(modelName);
        } else if (this.state.externalProvider === "google") {
          const google = createGoogleGateway();
          baseModel = google.chat(modelName);
        } else if (this.state.externalProvider === "xai") {
          const openai = createOpenAIGateway();
          baseModel = openai.chat(modelName);
        } else {
          const fallbackModel = this.state.model as Parameters<
            typeof workersAi
          >[0];
          baseModel = workersAi(fallbackModel);
        }

        return gateway(baseModel);
      } else if (
        this.state.authMethod === "provider-key" &&
        this.state.providerApiKey
      ) {
        // Use provider SDK directly with user's API key (BYOK)
        if (this.state.externalProvider === "openai") {
          const openai = createOpenAI({ apiKey: this.state.providerApiKey });
          return openai(modelName);
        } else if (this.state.externalProvider === "anthropic") {
          const anthropic = createAnthropic({
            apiKey: this.state.providerApiKey
          });
          return anthropic(modelName);
        } else if (this.state.externalProvider === "google") {
          const google = createGoogleGenerativeAI({
            apiKey: this.state.providerApiKey
          });
          return google(modelName);
        } else if (this.state.externalProvider === "xai") {
          const xai = createOpenAI({
            apiKey: this.state.providerApiKey,
            baseURL: "https://api.x.ai/v1"
          });
          return xai(modelName);
        }
      }
    }

    // Default: Use Workers AI
    return workersAi(this.state.model as Parameters<typeof workersAi>[0]);
  }

  /**
   * Track token usage in DO storage.
   */
  private async trackUsage(usage?: {
    inputTokens?: number;
    outputTokens?: number;
  }) {
    if (!usage) return;

    const current = (await this.ctx.storage.get<UsageData>("usage")) || {
      inputTokens: 0,
      outputTokens: 0
    };

    await this.ctx.storage.put("usage", {
      inputTokens: current.inputTokens + (usage.inputTokens || 0),
      outputTokens: current.outputTokens + (usage.outputTokens || 0)
    });
  }

  /**
   * Get accumulated token usage for this session.
   */
  @callable()
  async getUsage(): Promise<UsageData> {
    return (
      (await this.ctx.storage.get<UsageData>("usage")) || {
        inputTokens: 0,
        outputTokens: 0
      }
    );
  }

  /**
   * Reset token usage counters.
   */
  @callable()
  async resetUsage(): Promise<void> {
    await this.ctx.storage.put("usage", { inputTokens: 0, outputTokens: 0 });
  }

  /**
   * Clear all state including conversation history and usage.
   */
  @callable()
  async clearState(): Promise<void> {
    await this.ctx.storage.delete("usage");

    // Clear messages from the AIChatAgent framework
    try {
      this.sql`DELETE FROM cf_ai_chat_agent_messages`;
      this.sql`DELETE FROM cf_ai_chat_stream_chunks`;
      this.sql`DELETE FROM cf_ai_chat_stream_metadata`;
    } catch (e) {
      // Tables might not exist yet (first run)
    }
  }

  async ensureDestroy() {
    const schedules = this.getSchedules().filter(
      (s) => s.callback === "destroy"
    );
    if (schedules.length > 0) {
      for (const s of schedules) {
        await this.cancelSchedule(s.id);
      }
    }
    await this.schedule(60 * 15, "destroy");
  }

  @callable()
  async connectMCPServer(url: string, headers?: Record<string, string>) {
    const { servers } = await this.getMcpServers();

    const existingServer = Object.values(servers).find(
      (server) => server.server_url === url
    );
    if (existingServer) {
      throw new Error(`Server with URL "${url}" is already connected`);
    }

    const serverId = `mcp-${nanoid(8)}`;

    if (!headers) {
      return await this.addMcpServer(serverId, url, this.env.HOST);
    }
    return await this.addMcpServer(serverId, url, this.env.HOST, "agents", {
      transport: {
        type: "auto",
        headers
      }
    });
  }

  @callable()
  async disconnectMCPServer(serverId?: string) {
    if (serverId) {
      await this.removeMcpServer(serverId);
    } else {
      const { servers } = await this.getMcpServers();
      for (const id of Object.keys(servers)) {
        await this.removeMcpServer(id);
      }
    }
  }

  @callable()
  async refreshMcpTools(serverId: string) {
    await this.mcp.discoverIfConnected(serverId);
  }

  @callable()
  async getModels() {
    return await this.env.AI.models({ per_page: 1000 });
  }

  onStateUpdate() {}
}
