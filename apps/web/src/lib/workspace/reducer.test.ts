import { describe, expect, it } from "vitest";

import { pagesLabel, parseAnswer, toChatMessage, toConversation, toWorkspaceDocument } from "./from-api";
import {
  askBlocker,
  chatScope,
  isAnswering,
  searchableDocuments,
  workspaceReducer,
  type WorkspaceState,
} from "./reducer";
import { fixtureConversations, fixtureDocuments } from "./test-fixtures";
import type { WorkspaceDocument } from "./types";

function initialState(): WorkspaceState {
  return {
    documents: fixtureDocuments,
    conversations: fixtureConversations,
    activeConversationId: null,
    newChatScope: { kind: "all" },
    inspectedCitation: null,
  };
}

const ids = (n: number) => ({ conversation: `c${n}`, user: `u${n}`, assistant: `a${n}` });
const doc = (state: WorkspaceState, id: string) => state.documents.find((d) => d.id === id)!;
const processing = (d: WorkspaceDocument): WorkspaceDocument => ({
  ...d,
  version: d.version + 1,
  status: "processing",
  stage: "queued",
  progress: 0,
});

function lastReply(state: WorkspaceState) {
  const conversation = state.conversations.find((c) => c.id === state.activeConversationId);
  return conversation?.messages.at(-1);
}

describe("which documents are searched", () => {
  it("is every ready document, and never a failed one", () => {
    expect(searchableDocuments(initialState()).map((d) => d.id)).toEqual(["doc-q4", "doc-msa", "doc-handbook"]);
  });

  it("drops a document as soon as a new version starts processing, and adds it back when ready", () => {
    const uploading = workspaceReducer(initialState(), {
      type: "document_upserted",
      document: processing(doc(initialState(), "doc-q4")),
    });
    expect(searchableDocuments(uploading).map((d) => d.id)).not.toContain("doc-q4");

    const ready = workspaceReducer(uploading, {
      type: "document_upserted",
      document: { ...doc(uploading, "doc-q4"), status: "ready", stage: null, progress: 100 },
    });
    expect(doc(ready, "doc-q4")).toMatchObject({ version: 3, status: "ready" });
    expect(searchableDocuments(ready).map((d) => d.id)).toContain("doc-q4");
  });
});

describe("documents from the server", () => {
  it("adds new documents at the top", () => {
    const added = workspaceReducer(initialState(), {
      type: "document_upserted",
      document: { ...fixtureDocuments[0]!, id: "doc-new", name: "notes.txt" },
    });
    expect(added.documents[0]!.id).toBe("doc-new");
    expect(added.documents).toHaveLength(fixtureDocuments.length + 1);
  });

  it("treats documents missing from a reload as deleted, removing answers that cited them", () => {
    const reloaded = workspaceReducer(initialState(), {
      type: "documents_loaded",
      documents: fixtureDocuments.filter((d) => d.id !== "doc-msa"),
    });
    expect(reloaded.documents.map((d) => d.id)).not.toContain("doc-msa");
    const review = reloaded.conversations.find((c) => c.id === "conv-review")!;
    expect(review.messages.filter((m) => m.role === "assistant").map((m) => m.kind)).toEqual([
      "answer",
      "removed",
      "not_found",
    ]);
  });

  it("maps the API's pipeline stages onto processing", () => {
    const dto = {
      id: "d1",
      name: "a.pdf",
      version: 2,
      progress: 40,
      pageCount: 12,
      failureReason: null,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:00:00Z",
    };
    expect(toWorkspaceDocument({ ...dto, status: "embedding" })).toMatchObject({
      status: "processing",
      stage: "embedding",
      progress: 40,
    });
    expect(toWorkspaceDocument({ ...dto, status: "ready" })).toMatchObject({ status: "ready", stage: null });
    expect(toWorkspaceDocument({ ...dto, status: "failed", failureReason: "Scanned" })).toMatchObject({
      status: "failed",
      failureReason: "Scanned",
    });
  });
});

describe("deleting a document", () => {
  const msaCitation = fixtureConversations[0]!.messages
    .flatMap((m) => (m.role === "assistant" && m.kind === "answer" ? m.citations : []))
    .find((c) => c.documentId === "doc-msa")!;
  const withSource = workspaceReducer(initialState(), { type: "inspect_citation", citation: msaCitation });
  const state = workspaceReducer(withSource, { type: "delete_document", id: "doc-msa" });

  it("removes it from the list", () => {
    expect(state.documents.map((d) => d.id)).not.toContain("doc-msa");
  });

  it("removes past answers that cited it, and keeps the others", () => {
    const review = state.conversations.find((c) => c.id === "conv-review")!;
    const kinds = review.messages.filter((m) => m.role === "assistant").map((m) => m.kind);
    expect(kinds).toEqual(["answer", "removed", "not_found"]);
  });

  it("closes the source panel if it was showing that document", () => {
    expect(withSource.inspectedCitation).not.toBeNull();
    expect(state.inspectedCitation).toBeNull();
  });

  it("is safe to repeat (the event stream may report a delete this tab already made)", () => {
    expect(workspaceReducer(state, { type: "delete_document", id: "doc-msa" })).toEqual(state);
  });
});

describe("asking", () => {
  it("starts a new conversation titled after the question", () => {
    const state = workspaceReducer(initialState(), {
      type: "ask",
      question: "  What is the termination notice period?  ",
      ids: ids(1),
    });
    expect(state.activeConversationId).toBe("c1");
    expect(state.conversations[0]).toMatchObject({ id: "c1", title: "What is the termination notice period?" });
  });

  it("shows a pending answer, then its stages and streamed text, then the checked answer", () => {
    const target = { conversationId: "c1", messageId: "a1" };
    let state = workspaceReducer(initialState(), { type: "ask", question: "Notice period?", ids: ids(1) });
    expect(lastReply(state)).toMatchObject({ kind: "pending", stage: null, text: "" });

    state = workspaceReducer(state, { type: "answer_stage", ...target, stage: "reading" });
    state = workspaceReducer(state, { type: "answer_delta", ...target, text: "Sixty days " });
    state = workspaceReducer(state, { type: "answer_delta", ...target, text: "[1]." });
    expect(lastReply(state)).toMatchObject({ kind: "pending", stage: "writing", text: "Sixty days [1]." });

    const answer = toChatMessage(
      {
        id: "server-id",
        kind: "answer",
        text: "Sixty days [1].",
        citations: [
          {
            n: 1,
            documentId: "doc-msa",
            documentName: "Vendor_MSA_2025.pdf",
            version: 1,
            heading: "Termination",
            pageStart: 9,
            pageEnd: 9,
            excerpt: "Either party may terminate with sixty (60) days' notice.",
          },
        ],
      },
      { kind: "all" },
    );
    if (answer.role !== "assistant") throw new Error("expected an answer");
    state = workspaceReducer(state, { type: "answer_finished", ...target, message: { ...answer, id: "a1" } });
    expect(lastReply(state)).toMatchObject({ kind: "answer", parts: ["Sixty days ", { cite: 1 }, "."] });
    expect(isAnswering(state.conversations[0]!)).toBe(false);
  });

  it("replaces the pending answer with the error when answering fails", () => {
    const state = workspaceReducer(
      workspaceReducer(initialState(), { type: "ask", question: "Notice period?", ids: ids(1) }),
      { type: "answer_failed", conversationId: "c1", messageId: "a1", error: "Couldn't answer right now." },
    );
    expect(lastReply(state)).toMatchObject({ kind: "error", error: "Couldn't answer right now." });
  });

  it("takes one question at a time per chat", () => {
    const asked = workspaceReducer(initialState(), { type: "ask", question: "First?", ids: ids(1) });
    expect(isAnswering(asked.conversations[0]!)).toBe(true);
    expect(workspaceReducer(asked, { type: "ask", question: "Second?", ids: ids(2) })).toBe(asked);
  });

  it("appends to the open conversation", () => {
    const open = workspaceReducer(initialState(), { type: "open_conversation", id: "conv-leave" });
    const state = workspaceReducer(open, { type: "ask", question: "Anything else?", ids: ids(1) });
    expect(state.conversations.find((c) => c.id === "conv-leave")!.messages).toHaveLength(4);
  });

  it("ignores blank questions", () => {
    const before = initialState();
    expect(workspaceReducer(before, { type: "ask", question: "   ", ids: ids(1) })).toBe(before);
  });

  it("is refused when no document is ready", () => {
    const empty = { ...initialState(), documents: [] };
    expect(askBlocker(empty)).toBe("no_documents");
    expect(workspaceReducer(empty, { type: "ask", question: "Hi", ids: ids(1) })).toBe(empty);
  });
});

describe("saved chats", () => {
  it("load from the server, keeping a chat whose answer is still arriving", () => {
    const asking = workspaceReducer(
      { ...initialState(), conversations: [] },
      { type: "ask", question: "Pending?", ids: ids(1) },
    );
    const loaded = toConversation({
      id: "saved",
      title: "Saved chat",
      scope: { kind: "document", documentId: null, documentName: "Old.pdf" },
      messages: [
        { id: "q", kind: "question", text: "Hi?" },
        { id: "n", kind: "not_found", searchedCount: 1 },
        { id: "r", kind: "removed" },
        { id: "h", kind: "reply", text: "Hi! Ask me about Old.pdf." },
      ],
      createdAt: "",
      updatedAt: "",
    });
    const state = workspaceReducer(asking, { type: "conversations_loaded", conversations: [loaded] });
    expect(state.conversations.map((c) => c.id)).toEqual(["c1", "saved"]);
    expect(loaded.messages[1]).toMatchObject({ kind: "not_found", documentName: "Old.pdf" });
    expect(loaded.messages[3]).toEqual({ id: "h", role: "assistant", kind: "reply", text: "Hi! Ask me about Old.pdf." });
    // The chat's document was deleted on the server: it can't take more questions.
    expect(askBlocker(state, loaded.scope)).toBe("deleted");
  });

  it("parses answer text into text, bold and citation parts", () => {
    expect(parseAnswer("Rent is **$1,850** [1].\n- Due on the 1st [2]")).toEqual([
      "Rent is ",
      { bold: "$1,850" },
      " ",
      { cite: 1 },
      ".\n- Due on the 1st ",
      { cite: 2 },
    ]);
  });

  it("labels pages, and leaves them out for formats without pages", () => {
    expect(pagesLabel({ pageStart: 4, pageEnd: 4 })).toBe("p. 4");
    expect(pagesLabel({ pageStart: 4, pageEnd: 5 })).toBe("pp. 4–5");
    expect(pagesLabel({ pageStart: null, pageEnd: null })).toBeNull();
  });
});

describe("switching chats", () => {
  it("closes the source panel so it never shows a passage from another chat", () => {
    const inspecting = workspaceReducer(initialState(), {
      type: "inspect_citation",
      citation: { id: "x", documentId: "doc-q4", documentName: "Q4", version: 2, heading: null, pageStart: 1, pageEnd: 1, excerpt: "e" },
    });
    expect(workspaceReducer(inspecting, { type: "open_conversation", id: "conv-leave" }).inspectedCitation).toBeNull();
    expect(workspaceReducer(inspecting, { type: "new_chat" }).inspectedCitation).toBeNull();
  });
});

describe("chats limited to one document", () => {
  const scoped = workspaceReducer(initialState(), { type: "new_chat", documentId: "doc-handbook" });

  it("searches only that document", () => {
    expect(chatScope(scoped)).toEqual({
      kind: "document",
      documentId: "doc-handbook",
      documentName: "Employee_Handbook.pdf",
    });
    expect(searchableDocuments(scoped).map((d) => d.id)).toEqual(["doc-handbook"]);
  });

  it("keeps the scope on the chat, and the next new chat starts over all documents", () => {
    const asked = workspaceReducer(scoped, { type: "ask", question: "Leave?", ids: ids(1) });
    expect(asked.conversations[0]).toMatchObject({ id: "c1", scope: { kind: "document", documentId: "doc-handbook" } });
    expect(asked.newChatScope).toEqual({ kind: "all" });
  });

  it("can be chosen on an empty chat, but is fixed after the first question", () => {
    const fresh = workspaceReducer(initialState(), { type: "set_new_chat_scope", documentId: "doc-msa" });
    expect(chatScope(fresh)).toMatchObject({ kind: "document", documentId: "doc-msa" });
    expect(chatScope(workspaceReducer(fresh, { type: "set_new_chat_scope", documentId: null }))).toEqual({
      kind: "all",
    });

    const open = workspaceReducer(initialState(), { type: "open_conversation", id: "conv-leave" });
    expect(workspaceReducer(open, { type: "set_new_chat_scope", documentId: "doc-msa" })).toBe(open);
    expect(chatScope(open)).toMatchObject({ documentId: "doc-handbook" });
  });

  it("falls back to all documents for an unknown document", () => {
    expect(chatScope(workspaceReducer(initialState(), { type: "new_chat", documentId: "nope" }))).toEqual({
      kind: "all",
    });
  });

  it("waits while the document is processing a new version", () => {
    const uploading = workspaceReducer(scoped, {
      type: "document_upserted",
      document: processing(doc(scoped, "doc-handbook")),
    });
    expect(askBlocker(uploading)).toBe("processing");
    expect(workspaceReducer(uploading, { type: "ask", question: "Leave?", ids: ids(1) })).toBe(uploading);
  });

  it("can't be asked once the document is deleted, and its answers are removed", () => {
    const open = workspaceReducer(initialState(), { type: "open_conversation", id: "conv-leave" });
    const deleted = workspaceReducer(open, { type: "delete_document", id: "doc-handbook" });
    expect(askBlocker(deleted)).toBe("deleted");
    expect(workspaceReducer(deleted, { type: "ask", question: "Leave?", ids: ids(1) })).toBe(deleted);
    const leave = deleted.conversations.find((c) => c.id === "conv-leave")!;
    expect(leave.messages.at(-1)).toMatchObject({ kind: "removed" });
    expect(leave.scope).toMatchObject({ documentName: "Employee_Handbook.pdf" });
  });

  it("resets an empty new chat to all documents if its document is deleted", () => {
    expect(workspaceReducer(scoped, { type: "delete_document", id: "doc-handbook" }).newChatScope).toEqual({
      kind: "all",
    });
  });

  it("can't be asked when the document failed to process", () => {
    const failed = workspaceReducer(initialState(), { type: "new_chat", documentId: "doc-invoices" });
    expect(askBlocker(failed)).toBe("failed");
  });
});
