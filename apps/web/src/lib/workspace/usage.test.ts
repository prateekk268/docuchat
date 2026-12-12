import { describe, expect, it } from "vitest";

import type { UsageDto } from "@/lib/api/usage";

import { documentsNote, questionsLeft, questionsNote } from "./usage";

const now = new Date("2026-12-12T10:00:00Z");
const inHours = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();

function usage(overrides: Partial<UsageDto> = {}): UsageDto {
  return {
    documents: { used: 4, limit: 25 },
    uploads: { used: 3, limit: 20, resetsAt: inHours(5) },
    questions: { used: 12, limit: 100, resetsAt: inHours(3) },
    ...overrides,
  };
}

describe("questionsNote", () => {
  it("stays quiet until questions run low", () => {
    expect(questionsNote(null, now)).toBeNull();
    expect(questionsNote(usage(), now)).toBeNull();
    expect(questionsNote(usage({ questions: { used: 90, limit: 100, resetsAt: inHours(3) } }), now)).toBe(
      "10 questions left today.",
    );
    expect(questionsNote(usage({ questions: { used: 99, limit: 100, resetsAt: inHours(3) } }), now)).toBe(
      "1 question left today.",
    );
  });

  it("says when the user can ask again once none are left", () => {
    const spent = usage({ questions: { used: 100, limit: 100, resetsAt: inHours(3) } });
    expect(questionsLeft(spent)).toBe(0);
    expect(questionsNote(spent, now)).toBe("You've used today's 100 questions. You can ask again in about 3 hours.");
  });
});

describe("documentsNote", () => {
  it("shows documents kept and uploads left", () => {
    expect(documentsNote(usage(), now)).toBe("4 of 25 documents · 17 of 20 uploads left today");
  });

  it("says when uploads come back once none are left", () => {
    const spent = usage({ uploads: { used: 20, limit: 20, resetsAt: inHours(0.5) } });
    expect(documentsNote(spent, now)).toBe("4 of 25 documents · No uploads left today; more in 30 minutes");
  });
});
