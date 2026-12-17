import { vi } from "vitest";

// These database suites own only their local CallOnGo fixtures. Browser tests
// exercise real grants, revocation, and RLS visibility in a separate WAG database.
vi.mock("@/lib/wag-access", () => ({
  wagCallEmails: async (emails: string[]) =>
    new Set(emails.filter(email => email.endsWith(".test") || email.endsWith("@test.example"))),
}));
