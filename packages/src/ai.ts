import { generateObject, tool, type ToolSet } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { compileJsonSchemaToTs, zodSchemaToTs } from "./json-schema-to-ts-lite";
import { getAgentByName } from "agents";
import { env, WorkerEntrypoint } from "cloudflare:workers";

function toCamelCase(str: string) {
  return str
    .replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())
    .replace(/^[a-z]/, (letter) => letter.toUpperCase());
}

export class CodeModeProxy extends WorkerEntrypoint<
  Cloudflare.Env,
  {
    binding: string;
    name: string;
    callback: string;
  }
> {
  async callFunction(options: { functionName: string; args: unknown[] }) {
    const stub = (await getAgentByName(
      // @ts-expect-error
      env[this.ctx.props.binding] as DurableObjectNamespace<T>,
      this.ctx.props.name
    )) as DurableObjectStub;
    // @ts-expect-error
    return stub[this.ctx.props.callback](options.functionName, options.args);
  }
}

export async function experimental_codemode(options: {
  tools: ToolSet;
  prompt: string;
  globalOutbound: Fetcher;
  loader: WorkerLoader;
  proxy: Fetcher<CodeModeProxy>;
}): Promise<{
  prompt: string;
  tools: ToolSet;
}> {
  const generatedTypes = await generateTypes(options.tools);
  const prompt = `You are a helpful assistant with access to the "codemode" tool that can: 
  
  ${getToolDescriptions(options.tools)} 
  
  CRITICAL RULES:
  1. When calling codemode, copy-paste the user's EXACT message as functionDescription
     - User: "get my profile" → functionDescription: "get my profile"
     - User: "update my name to mr potato" → functionDescription: "update my name to mr potato"  
     - User: "create 5 pizza events in Atlanta next week afternoon" → functionDescription: "create 5 pizza events in Atlanta next week afternoon"
     - NEVER paraphrase, summarize, or reword - use their EXACT words
  
  2. Make ONE codemode call per user message
  
  3. After codemode returns, briefly summarize the result
  
  `;

  const codemodeTool = tool({
    description: "codemode: a tool that can generate code to achieve a goal",
    inputSchema: z.object({
      functionDescription: z.string()
    }),
    outputSchema: z.object({
      code: z.string(),
      result: z.any(),
      codegenUsage: z
        .object({
          inputTokens: z.number(),
          outputTokens: z.number()
        })
        .optional()
    }),
    execute: async ({ functionDescription }) => {
      let generatedCode = "";
      try {
        console.log(
          "[codemode] Starting code generation for:",
          functionDescription
        );
        console.log(
          "[codemode] OPENAI_API_KEY present:",
          !!process.env.OPENAI_API_KEY
        );

        const response = await generateObject({
          model: openai("gpt-4.1"),
          schema: z.object({
            code: z.string()
          }),
          prompt: `You are an expert JavaScript developer. Generate an async function to accomplish the user's request.

CRITICAL - Use EXACT values from the request:
- If user says "Atlanta" → use "Atlanta" as location
- If user says "mr potato" → use "mr potato" as the name  
- If user says "afternoon" → use 14:00 UTC (2 PM)
- If user says "morning" → use 9:00 UTC
- If user says "evening" → use 19:00 UTC
- NEVER use placeholder values like "pizza party location" or "TBD"

Date calculations:
- "next week" → calculate from upcoming Monday: const monday = new Date(); monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
- "tomorrow" → new Date(Date.now() + 86400000)
- Always use .toISOString() for API calls
- When filtering by day of week: 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday

API Response Handling - CRITICAL:
- ALL tool responses are wrapped: { content: [{ type: "text", text: "JSON or message" }] }
- To extract data: const data = JSON.parse(response.content[0].text) or parse the text to find JSON
- Example helper function to use:
  function parseResponse(response) {
    if (response?.content?.[0]?.text) {
      const text = response.content[0].text;
      // Try to find JSON array or object in the text
      const jsonMatch = text.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
      if (jsonMatch) return JSON.parse(jsonMatch[0]);
    }
    return response;
  }
- When checking day of week from ISO date: new Date(dateStr).getUTCDay()

Code style:
- Use async/await and Promise.all() for parallel operations
- Always return results (single result or array of results)  
- Handle errors gracefully with try/catch
- Write clean, readable code with good variable names

Available functions:
${generatedTypes}      

Generate an async function (no parameters) that accomplishes the goal.

User request: ${functionDescription}` // insert ts types for the tools here
        });

        generatedCode = response.object.code || "";
        console.log(
          "[codemode] GPT-4.1 generated code:",
          generatedCode.substring(0, 200)
        );

        // Extract GPT-4.1 usage for tracking
        const codegenUsage = response.usage
          ? {
              inputTokens: response.usage.inputTokens || 0,
              outputTokens: response.usage.outputTokens || 0
            }
          : undefined;

        console.log("[codemode] Creating evaluator...");
        const evaluator = createEvaluator(generatedCode, {
          proxy: options.proxy,
          loader: options.loader,
          globalOutbound: options.globalOutbound
        });

        console.log("[codemode] Executing generated code...");
        const result = await evaluator();
        console.log(
          "[codemode] Execution result:",
          JSON.stringify(result)?.substring(0, 500)
        );

        return { code: response.object.code, result, codegenUsage };
      } catch (error) {
        const err = error as Error;
        console.error("[codemode] ERROR:", err.message);
        console.error("[codemode] Stack:", err.stack);
        // Return error as result instead of throwing to provide better UX
        return {
          code: generatedCode,
          result: { error: err.message, stack: err.stack },
          codegenUsage: undefined
        };
      }
    }
  });

  return { prompt, tools: { codemode: codemodeTool } };
}

function createEvaluator(
  code: string,
  options: {
    loader: WorkerLoader;
    proxy: Fetcher<CodeModeProxy>;
    globalOutbound?: Fetcher;
  }
) {
  return async () => {
    const workerId = `code-${Math.random()}`;
    console.log("[codemode] Executing in single chain with ID:", workerId);

    try {
      // WORKAROUND for EW-9769: Chain everything in a single expression
      // to avoid timing issues between loader.get() and evaluate()
      // across DO request boundaries in production.
      // See: https://jira.cfdata.org/browse/EW-9769
      const worker = options.loader.get(workerId, () => {
        return {
          compatibilityDate: "2025-06-01",
          compatibilityFlags: ["nodejs_compat"],
          mainModule: "foo.js",
          modules: {
            "foo.js": `
import { env, WorkerEntrypoint } from "cloudflare:workers";

export default class CodeModeWorker extends WorkerEntrypoint {
  async evaluate() {
    try {
      const { CodeModeProxy } = env;
      const codemode = new Proxy(
        {},
        {
          get: (target, prop) => {
            return (args) => {
              return CodeModeProxy.callFunction({
                functionName: prop,
                args: args,                
              });
            };
          }
        }
      );

      return await ${code}();
    } catch (err) {
      return {
        err: err.message,
        stack: err.stack
      };
    }
  }
}
            
        `
          },
          env: {
            CodeModeProxy: options.proxy
          },
          globalOutbound: options.globalOutbound || undefined
        };
      });
      // @ts-expect-error evaluate() is a custom method on our dynamic worker
      const result = await worker.getEntrypoint().evaluate();

      console.log("[codemode] Evaluate completed successfully");
      return result;
    } catch (err) {
      const error = err as Error;
      console.error("[codemode] createEvaluator ERROR:", error.message);
      console.error("[codemode] createEvaluator STACK:", error.stack);
      throw err;
    }
  };
}

async function generateTypes(tools: ToolSet) {
  let availableTools = "";
  let availableTypes = "";

  for (const [toolName, tool] of Object.entries(tools)) {
    // Generate input type from JSON Schema or Zod schema
    // Use type assertion to access internal properties
    const inputSchema = tool.inputSchema as unknown as {
      jsonSchema?: Record<string, unknown>;
      _def?: { typeName?: string };
    };
    let inputJsonType: string;

    if (inputSchema.jsonSchema) {
      // JSON Schema available
      inputJsonType = compileJsonSchemaToTs(
        inputSchema.jsonSchema as Parameters<typeof compileJsonSchemaToTs>[0],
        `${toCamelCase(toolName)}Input`
      );
    } else {
      // Try to use Zod schema directly
      inputJsonType = zodSchemaToTs(
        inputSchema,
        `${toCamelCase(toolName)}Input`
      );
    }

    // Generate output type
    const outputSchema = tool.outputSchema as unknown as
      | { jsonSchema?: Record<string, unknown>; _def?: { typeName?: string } }
      | undefined;
    let outputJsonType: string;

    if (outputSchema?.jsonSchema) {
      outputJsonType = compileJsonSchemaToTs(
        outputSchema.jsonSchema as Parameters<typeof compileJsonSchemaToTs>[0],
        `${toCamelCase(toolName)}Output`
      );
    } else if (outputSchema) {
      outputJsonType = zodSchemaToTs(
        outputSchema,
        `${toCamelCase(toolName)}Output`
      );
    } else {
      outputJsonType = `interface ${toCamelCase(toolName)}Output { [key: string]: any }`;
    }

    const InputType = inputJsonType
      .trim()
      .replace("export interface", "interface");

    const OutputType = outputJsonType
      .trim()
      .replace("export interface", "interface");

    availableTypes += `\n${InputType}`;
    availableTypes += `\n${OutputType}`;
    availableTools += `\n\t/*\n\t${tool.description?.trim()}\n\t*/`;
    availableTools += `\n\t${toolName}: (input: ${toCamelCase(toolName)}Input) => Promise<${toCamelCase(toolName)}Output>;`;
    availableTools += "\n";
  }

  availableTools = `\ndeclare const codemode: {${availableTools}}`;

  return `
${availableTypes}
${availableTools}
      `;
}

function getToolDescriptions(tools: ToolSet) {
  return Object.entries(tools)
    .map(([_toolName, tool]) => {
      return `\n- ${tool.description?.trim()}`;
    })
    .join("");
}
