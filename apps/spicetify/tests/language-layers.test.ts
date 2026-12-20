import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  detectSourceLanguage,
  resolveSecondarySlots,
} from "../src/features/lyrics/language-layers.ts";

describe("detectSourceLanguage", () => {
  it("detects Vietnamese lyrics", () => {
    assert.equal(
      detectSourceLanguage([
        "Gió chiều khẽ lướt qua khung cửa nhỏ",
        "Ánh đèn phố sáng lên giữa màn sương",
      ]),
      "vi",
    );
  });

  it("detects English lyrics", () => {
    assert.equal(
      detectSourceLanguage([
        "Quiet footsteps under the midnight rain",
        "City lights reflect on the silver road",
      ]),
      "en",
    );
  });

  it("detects Chinese lyrics", () => {
    assert.equal(
      detectSourceLanguage([
        "微风轻轻吹过安静的夜晚",
        "远处的星光洒在湖面上",
      ]),
      "zh",
    );
  });

  it("falls back to other when empty or punctuation-only", () => {
    assert.equal(detectSourceLanguage(["", "♪ ♫ ..."]), "other");
  });
});

describe("resolveSecondarySlots", () => {
  it("maps Vietnamese -> EN + Pinyin", () => {
    assert.deepEqual(resolveSecondarySlots("vi"), ["en", "pinyin"]);
  });

  it("maps English -> VI + Pinyin", () => {
    assert.deepEqual(resolveSecondarySlots("en"), ["vi", "pinyin"]);
  });

  it("maps Chinese -> Pinyin + EN by default, and allows VI override", () => {
    assert.deepEqual(resolveSecondarySlots("zh"), ["pinyin", "en"]);
    assert.deepEqual(resolveSecondarySlots("zh", "vi"), ["pinyin", "vi"]);
  });

  it("maps other -> VI + EN", () => {
    assert.deepEqual(resolveSecondarySlots("other"), ["vi", "en"]);
  });
});
