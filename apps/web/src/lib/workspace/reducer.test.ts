import { describe, expect, it } from "vitest";

import { demoConversations, demoDocuments, demoPrompts, demoPromptsFor } from "./demo-data";
import { askBlocker, chatScope, searchableDocuments, workspaceReducer, type WorkspaceState } from "./reducer";

function initialState(): WorkspaceState {
  return {
    documents: demoDocuments,
    conversations: demoConversations,
    activeConversationId: null,
    newChatScope: { kind: "all" },
    inspectedCitation: null,
  };
}

const ids = (n: number) => ({ conversation: `c${n}`, user: `u${n}`, assistant: `a${n}` });
const [marginsPrompt, terminationPrompt, notFoundPrompt] = demoPrompts;

function lastReply(state: WorkspaceState) {
  const conversation = state.conversations.find((c) => c.id === state.activeConversationId);
  return conversation?.messages.at(-1);
}

describe("which documents are searched", () => {
  it("is every ready document, and never a failed one", () => {
    expect(searchableDocuments(initialState()).map((d) => d.id)).toEqual(["doc-q4", "doc-msa", "doc-handbook"]);
  });

  it("includes new uploads once they are ready", () => {
    const added = workspaceReducer(initialState(), { type: "add_document", id: "doc-new", name: "notes.txt" });
    expect(searchableDocuments(added).map((d) => d.id)).not.toContain("doc-new");
    const ready = workspaceReducer(added, { type: "processing_finished", id: "doc-new", pageCount: 2, summary: "s" });
    expect(searchableDocuments(ready).map((d) => d.id)).toContain("doc-new");
  });
});

describe("deleting a document", () => {
  const withSource = workspaceReducer(initialState(), {
    type: "inspect_citation",
    citation: demoConversations[0]!.messages.flatMap((m) =>
      m.role === "assistant" && m.kind === "answer" ? m.citations : [],
    ).find((c) => c.documentId === "doc-msa")!,
  });
  const state = workspaceReducer(withSource, { type: "delete_document", id: "doc-msa" });

  it("removes it from the list", () => {
    expect(state.documents.map((d) => d.id)).not.toContain("doc-msa");
  });

  it("removes past answers that cited it, and keeps the others", () => {
    const review = state.conversations.find((c) => c.id === "conv-review")!;
    const kinds = review.messages.filter((m) => m.role === "assistant").map((m) => m.kind);
    // margins answer (Q4 report) stays, termination answer (MSA) is removed
    expect(kinds).toEqual(["answer", "removed", "not_found"]);
  });

  it("closes the source panel if it was showing that document", () => {
    expect(withSource.inspectedCitation).not.toBeNull();
    expect(state.inspectedCitation).toBeNull();
  });

  it("means later questions about it are not answered", () => {
    const asked = workspaceReducer(state, { type: "ask", question: terminationPrompt!.question, ids: ids(1) });
    expect(lastReply(asked)).toMatchObject({ kind: "not_found", searchedCount: 2 });
  });
});

describe("uploading a new version", () => {
  const uploading = workspaceReducer(initialState(), { type: "upload_new_version", id: "doc-q4" });

  it("bumps the version and stops searching the document straight away", () => {
    const doc = uploading.documents.find((d) => d.id === "doc-q4")!;
    expect(doc).toMatchObject({ version: 3, status: "processing" });
    expect(searchableDocuments(uploading).map((d) => d.id)).not.toContain("doc-q4");
  });

  it("never answers from the old version, during or after processing", () => {
    const during = workspaceReducer(uploading, { type: "ask", question: marginsPrompt!.question, ids: ids(1) });
    expect(lastReply(during)).toMatchObject({ kind: "not_found" });

    const ready = workspaceReducer(uploading, {
      type: "processing_finished",
      id: "doc-q4",
      pageCount: 44,
      summary: "New summary",
    });
    const after = workspaceReducer(ready, { type: "ask", question: marginsPrompt!.question, ids: ids(2) });
    // The demo answer cites v2, so it must not be shown for v3.
    expect(lastReply(after)).toMatchObject({ kind: "demo_notice", reason: "document_changed" });
  });
});

describe("asking", () => {
  it("starts a new conversation titled after the question", () => {
    const state = workspaceReducer(initialState(), {
      type: "ask",
      question: `  ${terminationPrompt!.question}  `,
      ids: ids(1),
    });
    expect(state.activeConversationId).toBe("c1");
    expect(state.conversations[0]).toMatchObject({ id: "c1", title: expect.stringMatching(/^What is the termination/) });
    expect(lastReply(state)).toMatchObject({ kind: "answer" });
  });

  it("says not found when the documents don't contain the answer", () => {
    const state = workspaceReducer(initialState(), { type: "ask", question: notFoundPrompt!.question, ids: ids(1) });
    expect(lastReply(state)).toMatchObject({ kind: "not_found", searchedCount: 3 });
  });

  it("appends to the open conversation", () => {
    const open = workspaceReducer(initialState(), { type: "open_conversation", id: "conv-leave" });
    const state = workspaceReducer(open, { type: "ask", question: "Anything else?", ids: ids(1) });
    const leave = state.conversations.find((c) => c.id === "conv-leave")!;
    expect(leave.messages).toHaveLength(4);
    expect(lastReply(state)).toMatchObject({ kind: "demo_notice", reason: "unknown_question" });
  });

  it("ignores blank questions", () => {
    const before = initialState();
    expect(workspaceReducer(before, { type: "ask", question: "   ", ids: ids(1) })).toBe(before);
  });
});

describe("switching chats", () => {
  it("closes the source panel so it never shows a passage from another chat", () => {
    const inspecting = workspaceReducer(initialState(), {
      type: "inspect_citation",
      citation: { id: "x", documentId: "doc-q4", documentName: "Q4", version: 2, page: 1, excerpt: "e" },
    });
    expect(workspaceReducer(inspecting, { type: "open_conversation", id: "conv-leave" }).inspectedCitation).toBeNull();
    expect(workspaceReducer(inspecting, { type: "new_chat" }).inspectedCitation).toBeNull();
  });
});

describe("chats limited to one document", () => {
  const leavePrompt = demoPrompts.find((p) => p.question.startsWith("How many days of annual leave"))!;
  const scoped = workspaceReducer(initialState(), { type: "new_chat", documentId: "doc-handbook" });

  it("searches only that document", () => {
    expect(chatScope(scoped)).toEqual({ kind: "document", documentId: "doc-handbook", documentName: "Employee_Handbook.pdf" });
    expect(searchableDocuments(scoped).map((d) => d.id)).toEqual(["doc-handbook"]);
  });

  it("answers from that document, and never from the others", () => {
    const answered = workspaceReducer(scoped, { type: "ask", question: leavePrompt.question, ids: ids(1) });
    expect(lastReply(answered)).toMatchObject({ kind: "answer" });

    // The margins answer lives in the Q4 report, which this chat must not use.
    const other = workspaceReducer(scoped, { type: "ask", question: marginsPrompt!.question, ids: ids(2) });
    expect(lastReply(other)).toMatchObject({ kind: "not_found", searchedCount: 1, documentName: "Employee_Handbook.pdf" });
  });

  it("keeps the scope on the chat, and the next new chat starts over all documents", () => {
    const asked = workspaceReducer(scoped, { type: "ask", question: leavePrompt.question, ids: ids(1) });
    expect(asked.conversations[0]).toMatchObject({ id: "c1", scope: { kind: "document", documentId: "doc-handbook" } });
    expect(asked.newChatScope).toEqual({ kind: "all" });
  });

  it("can be chosen on an empty chat, but is fixed after the first question", () => {
    const fresh = workspaceReducer(initialState(), { type: "set_new_chat_scope", documentId: "doc-msa" });
    expect(chatScope(fresh)).toMatchObject({ kind: "document", documentId: "doc-msa" });
    expect(chatScope(workspaceReducer(fresh, { type: "set_new_chat_scope", documentId: null }))).toEqual({ kind: "all" });

    const open = workspaceReducer(initialState(), { type: "open_conversation", id: "conv-leave" });
    expect(workspaceReducer(open, { type: "set_new_chat_scope", documentId: "doc-msa" })).toBe(open);
    expect(chatScope(open)).toMatchObject({ documentId: "doc-handbook" });
  });

  it("falls back to all documents for an unknown document", () => {
    expect(chatScope(workspaceReducer(initialState(), { type: "new_chat", documentId: "nope" }))).toEqual({ kind: "all" });
  });

  it("waits while the document is processing a new version, then uses the new version", () => {
    const uploading = workspaceReducer(scoped, { type: "upload_new_version", id: "doc-handbook" });
    expect(askBlocker(uploading)).toBe("processing");
    expect(workspaceReducer(uploading, { type: "ask", question: leavePrompt.question, ids: ids(1) })).toBe(uploading);

    const ready = workspaceReducer(uploading, { type: "processing_finished", id: "doc-handbook", pageCount: 70, summary: "s" });
    expect(askBlocker(ready)).toBeNull();
    const asked = workspaceReducer(ready, { type: "ask", question: leavePrompt.question, ids: ids(2) });
    // The demo answer cites v1, so it must not be shown for v2.
    expect(lastReply(asked)).toMatchObject({ kind: "demo_notice", reason: "document_changed" });
  });

  it("can't be asked once the document is deleted, and its answers are removed", () => {
    const open = workspaceReducer(initialState(), { type: "open_conversation", id: "conv-leave" });
    const deleted = workspaceReducer(open, { type: "delete_document", id: "doc-handbook" });
    expect(askBlocker(deleted)).toBe("deleted");
    expect(workspaceReducer(deleted, { type: "ask", question: leavePrompt.question, ids: ids(1) })).toBe(deleted);
    const leave = deleted.conversations.find((c) => c.id === "conv-leave")!;
    expect(leave.messages.at(-1)).toMatchObject({ kind: "removed" });
    expect(leave.scope).toMatchObject({ documentName: "Employee_Handbook.pdf" });
  });

  it("resets an empty new chat to all documents if its document is deleted", () => {
    expect(workspaceReducer(scoped, { type: "delete_document", id: "doc-handbook" }).newChatScope).toEqual({ kind: "all" });
  });

  it("can't be asked when the document failed to process", () => {
    const failed = workspaceReducer(initialState(), { type: "new_chat", documentId: "doc-invoices" });
    expect(askBlocker(failed)).toBe("failed");
  });

  it("offers only example questions that document can answer", () => {
    const questions = demoPromptsFor(chatScope(scoped)).map((p) => p.question);
    expect(questions).toEqual([leavePrompt.question]);
    expect(demoPromptsFor({ kind: "all" })).toHaveLength(4);
  });
});
