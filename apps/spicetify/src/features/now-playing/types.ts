export interface NowPlayingTrack {
  uri: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export interface NowPlayingState {
  track: NowPlayingTrack | null;
  isPlaying: boolean;
  progressMs: number;
}
