import type { TestResult } from "@roomencore/client";

/** The one-line outcome of a test run. */
export function testLine(r: TestResult): string {
  if (!r.done) return "Test still running.";
  if (r.ok === false) return `Test failed: ${r.error ?? "unknown error"}`;
  return r.error ? `Test ran. ${r.error[0]!.toUpperCase()}${r.error.slice(1)}` : "Test ran.";
}

/** Whether the conditions would let it run right now; null when there are none. */
export function conditionsLine(r: TestResult): string | null {
  if (!r.conditions.length) return null;
  const unmet = r.conditions.find((c) => !c.met);
  return unmet ? `Wouldn't run now: ${unmet.label}` : "Conditions met now.";
}
