import {
  getLayerLabel,
  getLayerPlaceholder,
} from "./language-layers.ts";
import { formatTimestamp } from "./sync.ts";
import type {
  LyricLine,
  SecondaryLayerKind,
  SourceLanguage,
} from "./types.ts";

interface LyricsViewportProps {
  lines: readonly LyricLine[];
  isSynced: boolean;
  sourceLang: SourceLanguage;
  slots: readonly [SecondaryLayerKind, SecondaryLayerKind];
  showSlot1: boolean;
  showSlot2: boolean;
  activeIndex: number;
  onSeek: (startMs: number) => void;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function LyricsViewport({
  lines,
  isSynced,
  sourceLang,
  slots,
  showSlot1,
  showSlot2,
  activeIndex,
  onSeek,
}: LyricsViewportProps) {
  const { useCallback, useEffect, useRef, useState } = Spicetify.React;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const programmaticScrollUntilRef = useRef(0);
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(true);

  const [slot1, slot2] = slots;

  const scrollToLine = useCallback((index: number, instant = false) => {
    const target = lineRefs.current[index];
    if (!target) {
      return;
    }
    programmaticScrollUntilRef.current = Date.now() + 600;
    const behavior: ScrollBehavior =
      instant || prefersReducedMotion() ? "auto" : "smooth";
    target.scrollIntoView({ block: "center", behavior });
  }, []);

  useEffect(() => {
    if (!isSynced || !autoScrollEnabled || activeIndex < 0) {
      return;
    }
    scrollToLine(activeIndex, false);
  }, [activeIndex, autoScrollEnabled, isSynced, scrollToLine]);

  // Reset auto-scroll when the lyric list itself changes (e.g., new track)
  useEffect(() => {
    setAutoScrollEnabled(true);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, [lines]);

  const handleManualScrollIntent = useCallback(() => {
    if (!isSynced) {
      return;
    }
    if (Date.now() < programmaticScrollUntilRef.current) {
      return;
    }
    setAutoScrollEnabled(false);
  }, [isSynced]);

  const handleResumeAutoScroll = useCallback(() => {
    setAutoScrollEnabled(true);
    if (activeIndex >= 0) {
      scrollToLine(activeIndex, false);
    }
  }, [activeIndex, scrollToLine]);

  return (
    <div className="st-viewport-wrap">
      {!isSynced && (
        <div className="st-banner st-banner-warn">
          Lời tĩnh (không có timestamp) — không hỗ trợ tự cuộn theo nhạc hoặc bấm để tua.
        </div>
      )}

      <div
        ref={containerRef}
        className="st-lyrics-list"
        onWheel={handleManualScrollIntent}
        onTouchMove={handleManualScrollIntent}
      >
        {lines.map((line, index) => {
          const isActive = isSynced && index === activeIndex;
          const isPast = isSynced && activeIndex >= 0 && index < activeIndex;
          const clickable = isSynced && line.startMs !== null;

          const slot1Text = line.secondary[slot1];
          const slot2Text = line.secondary[slot2];

          const rowClasses = [
            "st-lyric-line",
            clickable ? "st-lyric-line-clickable" : "",
            isActive ? "st-lyric-line-active" : "",
            isPast ? "st-lyric-line-past" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <div
              key={line.id}
              ref={(el) => {
                lineRefs.current[index] = el;
              }}
              className={rowClasses}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={() => {
                if (clickable && line.startMs !== null) {
                  onSeek(line.startMs);
                }
              }}
              onKeyDown={(event) => {
                if (
                  clickable &&
                  line.startMs !== null &&
                  (event.key === "Enter" || event.key === " ")
                ) {
                  event.preventDefault();
                  onSeek(line.startMs);
                }
              }}
            >
              <div className="st-lyric-main-row">
                {isSynced && (
                  <span className="st-lyric-time">
                    {formatTimestamp(line.startMs)}
                  </span>
                )}
                <p className="st-lyric-original">{line.text}</p>
              </div>

              {(showSlot1 || showSlot2) && (
                <div className="st-lyric-sublayers">
                  {showSlot1 && (
                    <div className="st-sublayer-row">
                      <span className="st-layer-tag st-layer-tag-1">
                        {getLayerLabel(slot1)}
                      </span>
                      <span
                        className={
                          slot1Text
                            ? "st-sublayer-text st-sublayer-text-1"
                            : "st-sublayer-placeholder"
                        }
                      >
                        {slot1Text ?? getLayerPlaceholder(sourceLang, slot1)}
                      </span>
                    </div>
                  )}

                  {showSlot2 && (
                    <div className="st-sublayer-row">
                      <span className="st-layer-tag st-layer-tag-2">
                        {getLayerLabel(slot2)}
                      </span>
                      <span
                        className={
                          slot2Text
                            ? "st-sublayer-text st-sublayer-text-2"
                            : "st-sublayer-placeholder"
                        }
                      >
                        {slot2Text ?? getLayerPlaceholder(sourceLang, slot2)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isSynced && !autoScrollEnabled && activeIndex >= 0 && (
        <button
          type="button"
          className="st-resume-scroll-btn"
          onClick={handleResumeAutoScroll}
        >
          Về dòng đang hát
        </button>
      )}
    </div>
  );
}
