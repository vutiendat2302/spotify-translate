import type { NowPlayingState, NowPlayingTrack } from "./types.ts";

function readTrackSnapshot(): NowPlayingTrack | null {
  const item = Spicetify.Player?.data?.item;
  const uri = item?.uri;
  const title = item?.metadata?.title;
  if (!uri || !title) {
    return null;
  }

  const rawDuration =
    Spicetify.Player?.getDuration?.() ??
    (item.metadata?.duration ? Number.parseInt(item.metadata.duration, 10) : 0);

  return {
    uri,
    title,
    artist: item.metadata?.artist_name ?? "Không rõ nghệ sĩ",
    album: item.metadata?.album_title ?? "",
    durationMs: Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0,
  };
}

function readProgressSnapshot(): number {
  const value = Spicetify.Player?.getProgress?.() ?? 0;
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function readPlayingSnapshot(): boolean {
  return Boolean(Spicetify.Player?.isPlaying?.());
}

export interface UseNowPlayingResult extends NowPlayingState {
  seekTo: (ms: number) => void;
}

export function useNowPlaying(): UseNowPlayingResult {
  const { useCallback, useEffect, useState } = Spicetify.React;

  const [state, setState] = useState<NowPlayingState>(() => ({
    track: readTrackSnapshot(),
    isPlaying: readPlayingSnapshot(),
    progressMs: readProgressSnapshot(),
  }));

  const syncFullSnapshot = useCallback(() => {
    setState({
      track: readTrackSnapshot(),
      isPlaying: readPlayingSnapshot(),
      progressMs: readProgressSnapshot(),
    });
  }, []);

  useEffect(() => {
    const player = Spicetify.Player;
    if (!player) {
      return;
    }

    const handleSongChange = () => {
      syncFullSnapshot();
    };

    const handlePlayPause = () => {
      setState((prev) => ({
        ...prev,
        isPlaying: readPlayingSnapshot(),
        progressMs: readProgressSnapshot(),
      }));
    };

    const handleProgress = (event?: SpicetifyProgressEvent) => {
      const nextMs =
        typeof event?.data === "number" && Number.isFinite(event.data)
          ? event.data
          : readProgressSnapshot();
      setState((prev) =>
        Math.abs(prev.progressMs - nextMs) < 30 ? prev : { ...prev, progressMs: nextMs },
      );
    };

    player.addEventListener?.("songchange", handleSongChange);
    player.addEventListener?.("onplaypause", handlePlayPause);
    player.addEventListener?.("onprogress", handleProgress);

    return () => {
      player.removeEventListener?.("songchange", handleSongChange);
      player.removeEventListener?.("onplaypause", handlePlayPause);
      player.removeEventListener?.("onprogress", handleProgress);
    };
  }, [syncFullSnapshot]);

  // Spicetify only dispatches `onprogress` while playing. Poll lightly when paused
  // so seeking on the Spotify scrubber while paused still highlights the right line.
  useEffect(() => {
    if (!state.track || state.isPlaying) {
      return;
    }

    const timer = window.setInterval(() => {
      const nextMs = readProgressSnapshot();
      setState((prev) =>
        Math.abs(prev.progressMs - nextMs) < 50 ? prev : { ...prev, progressMs: nextMs },
      );
    }, 500);

    return () => window.clearInterval(timer);
  }, [state.track, state.isPlaying]);

  const seekTo = useCallback((ms: number) => {
    const safeMs = Math.max(0, Math.round(ms));
    Spicetify.Player?.seek?.(safeMs);
    setState((prev) => ({ ...prev, progressMs: safeMs }));
  }, []);

  return {
    ...state,
    seekTo,
  };
}
