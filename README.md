# AI Playground with Code Mode

A Workers AI playground that supports two approaches for tool execution:

1. **Tool Call Mode** - Traditional LLM tool calling
2. **Code Mode** - LLM generates TypeScript code that executes tools programmatically

## Features

- Connect to remote MCP servers
- Compare mode to see both approaches side-by-side
- Support for Workers AI models and external providers (OpenAI, Anthropic, Google, xAI) via AI Gateway
- Usage tracking and session summaries

## Setup

```bash
npm install
npm run dev
```

## Deploy

```bash
npm run build
npx wrangler deploy
```

## Architecture

- `src/server.ts` - Main worker with Playground Durable Object (tool call mode)
- `src/codemode-agent.ts` - PlaygroundCodeMode Durable Object (code mode)
- `packages/codemode/` - Code generation and execution logic using `worker_loaders`
