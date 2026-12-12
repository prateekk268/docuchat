import OpenAI from "openai";
import { z } from "zod";

import {
  ANSWER_INSTRUCTIONS,
  answerInput,
  GRADE_INSTRUCTIONS,
  gradeInput,
  ROUTE_INSTRUCTIONS,
  routeInput,
  type HistoryTurn,
} from "./prompts.js";
import type { Candidate } from "./retrieve.js";

export type Grade = { id: string; score: number };

export const INTENTS = ["document_question", "overview", "conversation"] as const;
export type Intent = (typeof INTENTS)[number];
export type Route = { intent: Intent; searchQuery: string; reply: string };

export type RouteInput = {
  question: string;
  history: HistoryTurn[];
  documentNames: string[];
  scope: "all" | "document";
};

/** The model calls behind a question. Faked in tests. */
export interface AgentModels {
  /**
   * Input guardrail: what the message is (a document question, a request for an
   * overview, or conversation), the message rewritten to be searched on its own, and
   * for conversation a friendly reply that contains nothing from the documents.
   */
  route(input: RouteInput, signal: AbortSignal): Promise<Route>;
  /** A 0–3 usefulness score per candidate, by grade id (P1, P2, …). `previous` is the last turn. */
  grade(question: string, candidates: Candidate[], previous: HistoryTurn | null, signal: AbortSignal): Promise<Grade[]>;
  /** The answer's text as it is written. */
  streamAnswer(
    question: string,
    standalone: string,
    passages: Candidate[],
    options: { overview: boolean; previous: HistoryTurn | null },
    signal: AbortSignal,
  ): AsyncIterable<string>;
}

export type AgentModelNames = { fast: string; answer: string };

const routeSchema = z.object({ intent: z.enum(INTENTS), search_query: z.string(), reply: z.string() });
const gradesSchema = z.object({
  grades: z.array(z.object({ id: z.string(), score: z.number().int().min(0).max(3) })),
});

/** JSON Schemas for OpenAI structured outputs (strict mode). */
const ROUTE_FORMAT = {
  type: "json_schema",
  name: "route",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["intent", "search_query", "reply"],
    properties: {
      intent: { type: "string", enum: [...INTENTS] },
      search_query: { type: "string" },
      reply: { type: "string" },
    },
  },
} as const;

const GRADE_FORMAT = {
  type: "json_schema",
  name: "passage_grades",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["grades"],
    properties: {
      grades: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "score"],
          properties: { id: { type: "string" }, score: { type: "integer", enum: [0, 1, 2, 3] } },
        },
      },
    },
  },
} as const;

/**
 * OpenAI models for the question-answering steps. `store: false` on every call, so
 * questions and passages are not kept by OpenAI beyond processing the request.
 */
export function createOpenAIAgent(apiKey: string, models: AgentModelNames): AgentModels {
  const client = new OpenAI({ apiKey, maxRetries: 2, timeout: 45_000 });

  async function structured<T>(
    model: string,
    instructions: string,
    input: string,
    format: typeof ROUTE_FORMAT | typeof GRADE_FORMAT,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const response = await client.responses.create(
      { model, instructions, input, store: false, reasoning: { effort: "none" }, text: { format } },
      { signal },
    );
    return schema.parse(JSON.parse(response.output_text));
  }

  return {
    async route({ question, history, documentNames, scope }, signal) {
      const route = await structured(
        models.fast,
        ROUTE_INSTRUCTIONS,
        routeInput(question, history, documentNames, scope),
        ROUTE_FORMAT,
        routeSchema,
        signal,
      );
      return { intent: route.intent, searchQuery: route.search_query.trim() || question, reply: route.reply.trim() };
    },

    async grade(question, candidates, previous, signal) {
      const { grades } = await structured(
        models.fast,
        GRADE_INSTRUCTIONS,
        gradeInput(question, candidates, previous),
        GRADE_FORMAT,
        gradesSchema,
        signal,
      );
      return grades;
    },

    async *streamAnswer(question, standalone, passages, { overview, previous }, signal) {
      const stream = await client.responses.create(
        {
          model: models.answer,
          instructions: ANSWER_INSTRUCTIONS,
          input: answerInput(question, standalone, passages, overview, previous),
          store: false,
          reasoning: { effort: "low" },
          max_output_tokens: 2000,
          stream: true,
        },
        { signal },
      );
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") yield event.delta;
        else if (event.type === "error") throw new Error(`Answer stream failed: ${event.code ?? "unknown"}`);
      }
    },
  };
}
