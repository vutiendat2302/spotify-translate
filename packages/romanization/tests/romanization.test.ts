import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { containsChinese, toPinyin } from "../src/index.ts";

describe("@spotify-translate/romanization", () => {
  it("detects Chinese characters accurately", () => {
    assert.equal(containsChinese("你好，世界"), true);
    assert.equal(containsChinese("Hello world"), false);
    assert.equal(containsChinese("Đường về chiều mưa rơi"), false);
  });

  it("converts Chinese lyrics to tone-marked Pinyin preserving punctuation and non-Chinese text", () => {
    const result = toPinyin("微风轻轻吹过，Hello 123!");
    assert.ok(result.includes("wēi"));
    assert.ok(result.includes("fēng"));
    assert.ok(result.includes("Hello 123"));
    assert.ok(!result.includes("微"));
  });

  it("returns empty string for non-Chinese text", () => {
    assert.equal(toPinyin("Just English lyrics"), "");
  });
});
