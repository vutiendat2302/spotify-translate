import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseLrc } from "../src/features/lyrics/lrc-parser.ts";

describe("parseLrc", () => {
  it("parses standard timestamps, multi-timestamp chorus lines, and offset", () => {
    const raw = `
[ti:Test Song]
[ar:Test Artist]
[offset:500]
[00:05.50]First line here
[00:10.00][00:25.250]Chorus line repeated
[00:15.00]Second verse line
`;
    const doc = parseLrc(raw, { trackUri: "spotify:track:1", durationMs: 60_000 });

    assert.equal(doc.isSynced, true);
    assert.equal(doc.detectedLanguage, "en");
    assert.equal(doc.offsetMs, 500);
    assert.equal(doc.lines.length, 4);

    assert.equal(doc.lines[0]?.id, "l001");
    assert.equal(doc.lines[0]?.startMs, 5000); // 5500 - 500 offset
    assert.equal(doc.lines[0]?.endMs, 9500);
    assert.equal(doc.lines[0]?.text, "First line here");

    assert.equal(doc.lines[1]?.startMs, 9500);
    assert.equal(doc.lines[1]?.text, "Chorus line repeated");

    assert.equal(doc.lines[2]?.startMs, 14_500);
    assert.equal(doc.lines[2]?.text, "Second verse line");

    assert.equal(doc.lines[3]?.startMs, 24_750);
    assert.equal(doc.lines[3]?.endMs, 60_000);
    assert.equal(doc.lines[3]?.text, "Chorus line repeated");
  });

  it("groups multi-layer lines sharing the same timestamp into 2 secondary slots", () => {
    const raw = `
[00:02.00]Gió chiều khẽ lướt qua khung cửa nhỏ
[00:02.00]The evening breeze gently brushes past the small window
[00:02.00]wǎn fēng qīng qīng fú guò xiǎo chuāng biān
[00:08.50]Ánh đèn phố sáng lên giữa màn sương
[00:08.50]Streetlights glow softly through the mist
[00:08.50]jiē dēng zài bó wù zhōng liàng qǐ lái
`;
    const doc = parseLrc(raw, { trackUri: "spotify:track:vi" });

    assert.equal(doc.isSynced, true);
    assert.equal(doc.detectedLanguage, "vi");
    assert.equal(doc.lines.length, 2);

    assert.equal(doc.lines[0]?.text, "Gió chiều khẽ lướt qua khung cửa nhỏ");
    assert.equal(
      doc.lines[0]?.secondary.en,
      "The evening breeze gently brushes past the small window",
    );
    assert.equal(
      doc.lines[0]?.secondary.pinyin,
      "wǎn fēng qīng qīng fú guò xiǎo chuāng biān",
    );
  });

  it("maps Chinese multi-layer LRC into Pinyin + EN by default", () => {
    const raw = `
[00:02.00]微风轻轻吹过安静的夜晚
[00:02.00]wēi fēng qīng qīng chuī guò ān jìng de yè wǎn
[00:02.00]A gentle breeze blows through the quiet night
`;
    const doc = parseLrc(raw, { trackUri: "spotify:track:zh" });

    assert.equal(doc.detectedLanguage, "zh");
    assert.equal(doc.lines[0]?.secondary.pinyin, "wēi fēng qīng qīng chuī guò ān jìng de yè wǎn");
    assert.equal(doc.lines[0]?.secondary.en, "A gentle breeze blows through the quiet night");
  });

  it("falls back cleanly to static lyrics when no timestamps exist", () => {
    const raw = `Line one\nLine two\n\nLine three`;
    const doc = parseLrc(raw, { trackUri: "spotify:track:static" });

    assert.equal(doc.isSynced, false);
    assert.equal(doc.lines.length, 3);
    assert.equal(doc.lines[0]?.startMs, null);
    assert.equal(doc.lines[2]?.id, "l003");
  });
});
