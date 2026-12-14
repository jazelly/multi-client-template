import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { streamText } from 'ai';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { Outcome, Usage } from './audit.js';

const apiKey = process.env.AI_API_KEY?.trim();
export const chatModel = apiKey ? process.env.AI_MODEL?.trim() || null : null;
const provider = createOpenAICompatible({
  name: 'chat',
  includeUsage: true,
  apiKey,
  baseURL: process.env.AI_BASE_URL?.trim() || 'https://api.openai.com/v1',
});

// Only text crosses this boundary. The client cannot set the system prompt, tools or provider.
const input = z.strictObject({
  messages: z.array(z.strictObject({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1),
  })).min(1).max(20),
});

const rate = z.coerce.number().nonnegative().optional();
const inputPrice = rate.parse(process.env.AI_INPUT_USD_PER_MILLION || undefined);
const outputPrice = rate.parse(process.env.AI_OUTPUT_USD_PER_MILLION || undefined);

export function chat(body: unknown, abortSignal: AbortSignal, log: (outcome: Outcome, usage: Usage) => Promise<void>) {
  if (!chatModel) throw new HTTPException(503, { message: 'AI chat is not configured.' });
  const parsed = input.safeParse(body);
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== 'user') {
    throw new HTTPException(400, { message: 'Send a conversation ending in a user message.' });
  }
  const model = chatModel;
  let logged = false;
  async function finish(outcome: Outcome, inputTokens?: number, outputTokens?: number) {
    if (logged) return;
    logged = true;
    const costUsd = inputPrice != null && outputPrice != null && inputTokens != null && outputTokens != null
      ? (inputTokens * inputPrice + outputTokens * outputPrice) / 1_000_000 : null;
    await log(outcome, { model, inputTokens: inputTokens ?? null, outputTokens: outputTokens ?? null, costUsd });
  }
  return streamText({
    model: provider.chatModel(chatModel),
    system: 'Help the user draft and edit notes. You only see this conversation and cannot access their workspace.',
    messages: parsed.data.messages,
    maxOutputTokens: 2048,
    maxRetries: 0,
    abortSignal,
    // Provider errors can contain the request, including personal text and credentials.
    onFinish: ({ totalUsage, finishReason }) => finish(finishReason === 'error' ? 'failed' : 'success',
      totalUsage.inputTokens, totalUsage.outputTokens),
    onAbort: () => finish('cancelled'),
    onError: () => finish('failed'),
  }).toUIMessageStreamResponse({
    sendReasoning: false,
    onError: () => 'The model could not answer. Check the server configuration.',
    headers: { 'Cache-Control': 'no-store, no-transform' },
  });
}
