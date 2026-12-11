import type {
  AssistantMessage,
  ChatScope,
  Citation,
  Conversation,
  ExtractedTable,
  WorkspaceDocument,
} from "./types";

/**
 * Demo content for the dashboard until upload and chat are connected to the API.
 * Everything here is invented. Remove this file once real data flows.
 */

export const demoDocuments: WorkspaceDocument[] = [
  {
    id: "doc-q4",
    name: "Q4_Financial_Report.pdf",
    version: 2,
    status: "ready",
    pageCount: 42,
    summary:
      "Quarterly financial report for Q4 FY25. Covers revenue, margins and operating costs, with tables comparing Q3 and Q4.",
  },
  {
    id: "doc-msa",
    name: "Vendor_MSA_2025.pdf",
    version: 1,
    status: "ready",
    pageCount: 18,
    summary:
      "Master services agreement with a cloud vendor. Covers the contract term, termination rights and fees, service levels, payment terms and data protection.",
  },
  {
    id: "doc-handbook",
    name: "Employee_Handbook.pdf",
    version: 1,
    status: "ready",
    pageCount: 64,
    summary: "Company policies for employees: leave, expenses, working hours, conduct and benefits.",
  },
  {
    id: "doc-invoices",
    name: "Scanned_Invoices_2024.pdf",
    version: 1,
    status: "failed",
    pageCount: 12,
    summary: null,
    failureReason:
      "This PDF is a scanned image with no text in it. Reading text from images (OCR) isn't supported yet.",
  },
];

const marginTable: ExtractedTable = {
  caption: "Table 4.2 — Quarterly revenue and margin summary",
  columns: ["Metric", "Q3 FY25", "Q4 FY25", "QoQ change"],
  rows: [
    ["Total revenue", "$42.4M", "$48.6M", "+14.6%"],
    ["Gross margin", "74.1%", "77.8%", "+370 bps"],
    ["Operating income", "$8.1M", "$11.4M", "+40.7%"],
    ["Net margin", "18.2%", "21.4%", "+320 bps"],
  ],
};

const citations = {
  q4Margins: {
    id: "cit-q4-14",
    documentId: "doc-q4",
    documentName: "Q4_Financial_Report.pdf",
    version: 2,
    page: 14,
    excerpt:
      "Table 4.2 — Quarterly Revenue & Margin Summary (in $ millions). Q4 FY25 total revenue reached $48.6M (+14.6% QoQ) with net margin expanding 320 bps to 21.4%, driven by cloud infrastructure optimisation.",
    table: marginTable,
  },
  q4Costs: {
    id: "cit-q4-16",
    documentId: "doc-q4",
    documentName: "Q4_Financial_Report.pdf",
    version: 2,
    page: 16,
    excerpt:
      "Unit compute costs fell 22% quarter on quarter after inference workloads moved to reserved cloud capacity in October.",
  },
  msaTermination: {
    id: "cit-msa-9",
    documentId: "doc-msa",
    documentName: "Vendor_MSA_2025.pdf",
    version: 1,
    page: 9,
    excerpt:
      "11.2 Termination for Convenience. Either party may terminate this Agreement for convenience on thirty (30) days' prior written notice. If Customer terminates before the end of the Initial Term, Customer shall pay an early termination fee equal to fifteen percent (15%) of the remaining contracted fees.",
  },
  msaUptime: {
    id: "cit-msa-4",
    documentId: "doc-msa",
    documentName: "Vendor_MSA_2025.pdf",
    version: 1,
    page: 4,
    excerpt:
      "4.1 Availability. Vendor shall make the Services available 99.9% of the time in each calendar month, excluding scheduled maintenance.",
  },
  msaBreach: {
    id: "cit-msa-12",
    documentId: "doc-msa",
    documentName: "Vendor_MSA_2025.pdf",
    version: 1,
    page: 12,
    excerpt:
      "14.3 Security Incidents. Vendor shall notify Customer without undue delay, and in any event within seventy-two (72) hours, after becoming aware of a Security Incident affecting Customer Data.",
  },
  msaPayment: {
    id: "cit-msa-6",
    documentId: "doc-msa",
    documentName: "Vendor_MSA_2025.pdf",
    version: 1,
    page: 6,
    excerpt: "6.2 Payment Terms. Customer shall pay each undisputed invoice within thirty (30) days of the invoice date.",
  },
  leaveDays: {
    id: "cit-hb-23",
    documentId: "doc-handbook",
    documentName: "Employee_Handbook.pdf",
    version: 1,
    page: 23,
    excerpt:
      "5.1 Annual Leave. Full-time employees accrue twenty (20) days of paid annual leave per year, credited monthly from the start date.",
  },
  leaveCarryOver: {
    id: "cit-hb-24",
    documentId: "doc-handbook",
    documentName: "Employee_Handbook.pdf",
    version: 1,
    page: 24,
    excerpt: "5.3 Carry-over. Up to five (5) days of unused annual leave may be carried over into the following leave year.",
  },
} satisfies Record<string, Citation>;

type CannedAnswer = Omit<Extract<AssistantMessage, { kind: "answer" }>, "id">;

const answers = {
  margins: {
    role: "assistant",
    kind: "answer",
    parts: [
      "In Q4 FY25, total revenue grew ",
      { bold: "14.6% QoQ" },
      " to ",
      { bold: "$48.6M" },
      " (up from $42.4M in Q3), while net margin expanded by ",
      { bold: "320 bps" },
      " to ",
      { bold: "21.4%" },
      " ",
      { cite: 1 },
      ". The margin expansion was largely driven by a 22% fall in unit compute costs after inference workloads moved to reserved cloud capacity ",
      { cite: 2 },
      ".",
    ],
    table: marginTable,
    citations: [citations.q4Margins, citations.q4Costs],
  },
  termination: {
    role: "assistant",
    kind: "answer",
    parts: [
      "Under Section 11.2 of the Vendor MSA, either party may terminate for convenience with ",
      { bold: "30 days' prior written notice" },
      ". Terminating before the end of the initial term incurs an early termination fee of ",
      { bold: "15% of the remaining contracted fees" },
      " ",
      { cite: 1 },
      ".",
    ],
    citations: [citations.msaTermination],
  },
  obligations: {
    role: "assistant",
    kind: "answer",
    parts: [
      "The vendor must keep the service available ",
      { bold: "99.9% of each month" },
      " ",
      { cite: 1 },
      " and report any security incident affecting your data within ",
      { bold: "72 hours" },
      " ",
      { cite: 2 },
      ". Your main obligation is to pay undisputed invoices within ",
      { bold: "30 days" },
      " ",
      { cite: 3 },
      ".",
    ],
    citations: [citations.msaUptime, citations.msaBreach, citations.msaPayment],
  },
  leave: {
    role: "assistant",
    kind: "answer",
    parts: [
      "Full-time employees get ",
      { bold: "20 days of paid annual leave" },
      " a year, credited monthly from their start date ",
      { cite: 1 },
      ". Up to ",
      { bold: "5 unused days" },
      " can be carried over into the next year ",
      { cite: 2 },
      ".",
    ],
    citations: [citations.leaveDays, citations.leaveCarryOver],
  },
} satisfies Record<string, CannedAnswer>;

export type DemoPrompt = {
  question: string;
  hint: string;
  /** Shown on a new chat over all documents. One-document chats show the prompts for that document. */
  featured: boolean;
  /** `null` means the documents don't contain the answer. */
  answer: CannedAnswer | null;
};

/** Example questions shown on an empty chat. Each has a canned demo reply. */
export const demoPrompts: DemoPrompt[] = [
  {
    question: "Compare Q4 net margins with Q3 from the financial table",
    hint: "Tables · Q4_Financial_Report.pdf",
    featured: true,
    answer: answers.margins,
  },
  {
    question: "What is the termination notice period and fee in the Vendor MSA?",
    hint: "Clauses · Vendor_MSA_2025.pdf",
    featured: true,
    answer: answers.termination,
  },
  {
    question: "What is our company's crypto reimbursement policy?",
    hint: "Shows what happens when the answer isn't there",
    featured: true,
    answer: null,
  },
  {
    question: "Summarise the key obligations in Vendor_MSA_2025.pdf",
    hint: "Overview · Vendor_MSA_2025.pdf",
    featured: true,
    answer: answers.obligations,
  },
  {
    question: "How many days of annual leave do new employees get?",
    hint: "Policies · Employee_Handbook.pdf",
    featured: false,
    answer: answers.leave,
  },
];

/** The example questions to offer on an empty chat with this scope. */
export function demoPromptsFor(scope: ChatScope): DemoPrompt[] {
  if (scope.kind === "all") return demoPrompts.filter((p) => p.featured);
  return demoPrompts.filter((p) => p.answer?.citations.every((c) => c.documentId === scope.documentId));
}

export const demoConversations: Conversation[] = [
  {
    id: "conv-review",
    title: "Contract & Q4 margin review",
    scope: { kind: "all" },
    messages: [
      { id: "m1", role: "user", text: "Compare Q4 revenue and net margins against Q3 from the financial report." },
      { id: "m2", ...answers.margins },
      { id: "m3", role: "user", text: "What is the early termination notice period and fee in the Vendor MSA?" },
      { id: "m4", ...answers.termination },
      { id: "m5", role: "user", text: "What is the CEO's personal phone number or bonus target for 2027?" },
      { id: "m6", role: "assistant", kind: "not_found", searchedCount: 3 },
    ],
  },
  {
    id: "conv-leave",
    title: "Employee leave policy",
    scope: { kind: "document", documentId: "doc-handbook", documentName: "Employee_Handbook.pdf" },
    messages: [
      { id: "m7", role: "user", text: "How many days of annual leave do new employees get?" },
      { id: "m8", ...answers.leave },
    ],
  },
];
