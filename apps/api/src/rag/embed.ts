import OpenAI from "openai";

/** Fixed by the chunks.embedding column (vector(1536)). */
export const EMBEDDING_DIMENSIONS = 1536;
/** Chunks per embeddings request. */
export const EMBED_BATCH_SIZE = 64;

export interface Embedder {
  /** One vector per input, in the same order. */
  embed(inputs: string[]): Promise<number[][]>;
}

export function createOpenAIEmbedder(apiKey: string, model: string): Embedder {
  // The SDK retries 429s and 5xx with backoff; anything left fails the job, which pg-boss retries.
  const client = new OpenAI({ apiKey, maxRetries: 4, timeout: 60_000 });
  return {
    async embed(inputs) {
      const response = await client.embeddings.create({ model, input: inputs, dimensions: EMBEDDING_DIMENSIONS });
      const vectors = [...response.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
      if (vectors.length !== inputs.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
        throw new Error("Embeddings response did not match the request");
      }
      return vectors;
    },
  };
}

/** What gets embedded: the heading path and context situate the chunk; the content is the passage. */
export function embeddingInput(chunk: { heading: string | null; context: string | null; content: string }): string {
  return [chunk.heading, chunk.context, chunk.content].filter(Boolean).join("\n\n");
}

/** pgvector's text format. */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}
