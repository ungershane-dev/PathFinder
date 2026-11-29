import { afterEach, describe, expect, it, vi } from "vitest";
import { canSignIn, isAdmin, isNdEmail } from "./db";
import { cleanAnonId, cleanProps } from "./events";

describe("who can sign in", () => {
  it("accepts only @nd.edu addresses", () => {
    expect(isNdEmail("admin@nd.edu")).toBe(true);
    expect(isNdEmail("ADMIN@ND.EDU")).toBe(true);
    expect(isNdEmail("someone@gmail.com")).toBe(false);
    expect(isNdEmail("x@nd.edu.evil.com")).toBe(false);
    expect(isNdEmail("x@saintmarys.edu")).toBe(false);
    expect(isNdEmail("")).toBe(false);
    expect(isNdEmail(null)).toBe(false);
  });
});

describe("admin check", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("only lets listed emails see stats", () => {
    vi.stubEnv("ADMIN_EMAILS", "admin@nd.edu, other@nd.edu");
    expect(isAdmin("admin@nd.edu")).toBe(true);
    expect(isAdmin("Other@nd.edu")).toBe(true);
    expect(isAdmin("random@nd.edu")).toBe(false);
    vi.stubEnv("ADMIN_EMAILS", "");
    expect(isAdmin("admin@nd.edu")).toBe(false);
  });
});

describe("event scrubbing", () => {
  it("keeps only small scalar values", () => {
    const out = cleanProps({
      options: 3,
      used_ai: true,
      where: "schedule",
      typed_text: "I want two econ electives and also my whole life story here",
      courses: ["ECON 10010"],
      nested: { a: 1 },
      "Bad Key": 1,
    });
    expect(out).toEqual({ options: 3, used_ai: true, where: "schedule" });
  });
  it("rejects odd anonymous ids", () => {
    expect(cleanAnonId("3f1c2a9e-1111-4c2b-9d3e-123456789abc")).toMatch(/^3f1c/);
    expect(cleanAnonId("<script>")).toBe("unknown");
    expect(cleanAnonId(42)).toBe("unknown");
  });
});

describe("who may sign in", () => {
  it("lets ND students in, plus admins with a personal email, and no one else", () => {
    const before = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "admin@nd.edu, Admin.Personal@example.com";
    expect(canSignIn("student@nd.edu")).toBe(true);
    expect(canSignIn("admin.personal@example.com")).toBe(true);
    expect(canSignIn("stranger@gmail.com")).toBe(false);
    process.env.ADMIN_EMAILS = before;
  });
});
