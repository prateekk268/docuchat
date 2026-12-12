import type { Embedder } from "../embed.js";

import type { AgentModels, Route } from "./agent.js";
import { gradeId, NOT_FOUND, type HistoryTurn } from "./prompts.js";
import { MAX_CANDIDATES, type Candidate, type Retriever } from "./retrieve.js";

/** Passages scoring at least this (0–3) can be used in an answer. */
export const MIN_GRADE = 2;
/** Most passages sent to the answer model. */
export const MAX_PASSAGES = 6;
/** Passages read for an overview ("what is this document about?"). */
export const MAX_OVERVIEW_PASSAGES = 8;

export type AskStage = "searching" | "reading" | "writing";

export type AskInput = {
  userId: string;
  /** The chat's document, or `null` for all of the user's documents. Set by the server. */
  documentId: string | null;
  /** Names of the ready documents in scope, for the router (it never sees their text). */
  documentNames: string[];
  question: string;
  history: HistoryTurn[];
};

export type AskCallbacks = {
  /** Sent once the message is known to need the documents; until then the UI says "Thinking…". */
  stage(stage: AskStage): void;
  /** Answer text as it arrives. Citation markers still use the passage numbers. */
  delta(text: string): void;
};

export type CitedPassage = Candidate & { n: number };

export type AskResult =
  | { kind: "answer"; text: string; citations: CitedPassage[] }
  | { kind: "not_found" }
  /** A friendly conversational reply ("Hi!"). Contains nothing from the documents. */
  | { kind: "reply"; text: string };

export type Asker = (input: AskInput, callbacks: AskCallbacks, signal: AbortSignal) => Promise<AskResult>;

export type AskerDeps = { embedder: Embedder; retriever: Retriever; models: AgentModels };

/**
 * Answers one message from the user's documents, or reports that the answer isn't
 * there. "A wrong answer is worse than no answer": every step can end in not_found,
 * and an answer is only returned if it cites passages that were actually provided.
 *
 * 1. Route (input guardrail): document question, overview, or conversation. The
 *    search starts at the same time, so routing adds no wait: a first message is
 *    searched as typed; a follow-up both as typed and joined to the previous question,
 *    and the results are merged (the router's rewrite is then used for grading).
 * 2. Conversation gets the router's friendly reply, which never saw document text.
 * 3. Overview reads passages spread across the document(s).
 * 4. A document question is graded (rerank + abstain).
 * 5. The answer streams, and its citations are checked (output guardrail).
 */
export function createAsker({ embedder, retriever, models }: AskerDeps): Asker {
  return async ({ userId, documentId, documentNames, question, history }, callbacks, signal) => {
    const scope = { userId, documentId };

    /** Searches each query (one embeddings call, searches in parallel) and merges the results. */
    const searchAll = async (queries: string[]): Promise<Candidate[]> => {
      const embeddings = await embedder.embed(queries);
      if (embeddings.length !== queries.length) throw new Error("Embeddings did not match the queries");
      const lists = await Promise.all(
        queries.map((query, i) => retriever.search({ ...scope, query, embedding: embeddings[i]! })),
      );
      return mergeCandidates(lists);
    };

    const routing = models
      .route({ question, history, documentNames, scope: documentId ? "document" : "all" }, signal)
      .catch((err: unknown): Route => {
        // Without a route, treat it as a document question: the safe default.
        if (signal.aborted) throw err;
        return { intent: "document_question", searchQuery: question, reply: "" };
      });
    const previousTurn = history.at(-1) ?? null;
    const previous = previousTurn?.question;
    const searching = searchAll(previous ? [question, `${previous}\n${question}`] : [question]);
    searching.catch(() => undefined); // Not needed if the message is conversation.
    const route = await routing;

    if (route.intent === "conversation" && route.reply) {
      callbacks.delta(route.reply);
      return { kind: "reply", text: route.reply };
    }

    const write = async (passages: Candidate[], standalone: string, overview: boolean): Promise<AskResult> => {
      callbacks.stage("writing");
      // A NOT_FOUND reply is held back, never shown.
      const held = new HoldBack(NOT_FOUND, callbacks.delta);
      const options = { overview, previous: previousTurn };
      for await (const text of models.streamAnswer(question, standalone, passages, options, signal)) {
        held.push(text);
      }
      held.end();
      return finalizeAnswer(held.text, passages);
    };

    if (route.intent === "overview") {
      callbacks.stage("reading");
      const passages = await retriever.overview({ ...scope, limit: MAX_OVERVIEW_PASSAGES });
      if (passages.length === 0) return { kind: "not_found" };
      return write(passages, route.searchQuery, true);
    }

    callbacks.stage("searching");
    const candidates = await searching;
    if (candidates.length === 0) return { kind: "not_found" };

    // A follow-up is graded with the router's rewrite and the previous turn, so
    // "the second one" is understood even if the rewrite left it vague.
    const standalone = previous ? route.searchQuery : question;
    callbacks.stage("reading");
    const grades = await models.grade(standalone, candidates, previousTurn, signal);
    const passages = selectPassages(candidates, grades);
    if (passages.length === 0) return { kind: "not_found" };
    return write(passages, standalone, false);
  };
}

/** Takes the lists' items in turn (1st of each, then 2nd of each…), without duplicates, up to the cap. */
export function mergeCandidates(lists: Candidate[][], cap = MAX_CANDIDATES): Candidate[] {
  const merged = new Map<string, Candidate>();
  for (let rank = 0; merged.size < cap && lists.some((list) => rank < list.length); rank++) {
    for (const list of lists) {
      const candidate = list[rank];
      if (candidate && merged.size < cap && !merged.has(candidate.chunkId)) merged.set(candidate.chunkId, candidate);
    }
  }
  return [...merged.values()];
}

export function selectPassages(candidates: Candidate[], grades: { id: string; score: number }[]): Candidate[] {
  const scoreById = new Map(grades.map((g) => [g.id, g.score]));
  return candidates
    .map((candidate, rank) => ({ candidate, rank, score: scoreById.get(gradeId(rank)) ?? 0 }))
    .filter((c) => c.score >= MIN_GRADE)
    .sort((a, b) => b.score - a.score || a.rank - b.rank)
    .slice(0, MAX_PASSAGES)
    .map((c) => c.candidate);
}

/**
 * Passes text through, except while it could still turn out to be `sentinel`:
 * that prefix is held back, so the user never sees "NOT_FO…" flash on screen.
 */
export class HoldBack {
  text = "";
  private flushed = 0;
  private open = false;

  constructor(
    private readonly sentinel: string,
    private readonly emit: (text: string) => void,
  ) {}

  push(chunk: string): void {
    this.text += chunk;
    if (!this.open) {
      const start = this.text.trimStart();
      if (start.length === 0 || this.sentinel.startsWith(start) || start.startsWith(this.sentinel)) return;
      this.open = true;
    }
    this.emit(this.text.slice(this.flushed));
    this.flushed = this.text.length;
  }

  /** Releases held text unless it was the sentinel. */
  end(): void {
    if (!this.open && this.text.trim() !== "" && !this.text.trim().startsWith(this.sentinel)) {
      this.emit(this.text.slice(this.flushed));
      this.flushed = this.text.length;
    }
  }
}

const MARKERS = /(\s*)\[(\d+(?:\s*,\s*\d+)*)\]/g;

/**
 * Checks the model's citations against the passages it was given. Markers that point
 * at no passage are dropped; the rest are renumbered 1, 2, … in order of first use, so
 * the answer's [n] matches its nth citation. An answer with no valid citation is
 * treated as not found.
 */
export function finalizeAnswer(raw: string, passages: Candidate[]): AskResult {
  const text = raw.trim();
  if (text === "" || text.startsWith(NOT_FOUND)) return { kind: "not_found" };

  const citations: CitedPassage[] = [];
  const numberFor = new Map<number, number>();

  const body = text.replace(MARKERS, (_match, space: string, list: string) => {
    const seen = new Set<number>();
    for (const part of list.split(",")) {
      const index = Number(part.trim()) - 1;
      const passage = passages[index];
      if (!passage) continue;
      let n = numberFor.get(index);
      if (n === undefined) {
        n = citations.length + 1;
        numberFor.set(index, n);
        citations.push({ ...passage, n });
      }
      seen.add(n);
    }
    return seen.size === 0 ? "" : space + [...seen].map((n) => `[${n}]`).join("");
  });

  if (citations.length === 0) return { kind: "not_found" };
  // Repeated markers next to each other ("[1][1]") read as one.
  const cleaned = body.replace(/(\[\d+\])(?:\1)+/g, "$1").replace(/[ \t]+$/gm, "");
  return { kind: "answer", text: cleaned, citations };
}
