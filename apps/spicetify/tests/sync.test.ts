import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findActiveLineIndex, formatTimestamp } from "../src/features/lyrics/sync.ts";
import type { LyricLine } from "../src/features/lyrics/types.ts";

const TIMED_LINES: LyricLine[] = [
  { id: "l001", text: "A", startMs: 2000, endMs: 5000, secondary: {} },
  { id: "l002", text: "B", startMs: 5000, endMs: 9000, secondary: {} },
  { id: "l003", text: "C", startMs: 9000, endMs: 14000, secondary: {} },
];

describe("findActiveLineIndex", () => {
  it("returns -1 before the first timestamp or for empty/static lyrics", () => {
    assert.equal(findActiveLineIndex([], 3000), -1);
    assert.equal(findActiveLineIndex(TIMED_LINES, 1999), -1);
    assert.equal(
      findActiveLineIndex(
        [{ id: "l001", text: "Static", startMs: null, endMs: null, secondary: {} }],
        5000,
      ),
      -1,
    );
  });

  it("finds exact boundary and intermediate indices via binary search", () => {
    assert.equal(findActiveLineIndex(TIMED_LINES, 2000), 0);
    assert.equal(findActiveLineIndex(TIMED_LINES, 4999), 0);
    assert.equal(findActiveLineIndex(TIMED_LINES, 5000), 1);
    assert.equal(findActiveLineIndex(TIMED_LINES, 8999), 1);
    assert.equal(findActiveLineIndex(TIMED_LINES, 9000), 2);
    assert.equal(findActiveLineIndex(TIMED_LINES, 99_999), 2);
  });

  it("handles seeking back to start and user offset adjustments", () => {
    assert.equal(findActiveLineIndex(TIMED_LINES, 9500), 2);
    assert.equal(findActiveLineIndex(TIMED_LINES, 1500), -1);
    assert.equal(findActiveLineIndex(TIMED_LINES, 4800, 250), 1);
    assert.equal(findActiveLineIndex(TIMED_LINES, 5100, -250), 0);
  });
});

describe("formatTimestamp", () => {
  it("formats milliseconds cleanly as m:ss", () => {
    assert.equal(formatTimestamp(0), "0:00");
    assert.equal(formatTimestamp(65_400), "1:05");
    assert.equal(formatTimestamp(null), "--:--");
  });
});
