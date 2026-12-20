import type ReactNamespace from "react";

declare global {
  interface SpicetifyTrackMetadata {
    title?: string;
    artist_name?: string;
    album_title?: string;
    duration?: string;
    image_url?: string;
  }

  interface SpicetifyPlayerData {
    item?: {
      uri?: string;
      metadata?: SpicetifyTrackMetadata;
    };
  }

  interface SpicetifyProgressEvent extends Event {
    data?: number;
  }

  type SpicetifyPlayerEventName = "songchange" | "onplaypause" | "onprogress";

  interface SpicetifyPlayerAPI {
    data?: SpicetifyPlayerData;
    isPlaying?: () => boolean;
    getProgress?: () => number;
    getDuration?: () => number;
    seek?: (positionMs: number) => void;
    formatTime?: (ms: number) => string;
    addEventListener?: (
      event: SpicetifyPlayerEventName,
      callback: (event?: SpicetifyProgressEvent) => void,
    ) => void;
    removeEventListener?: (
      event: SpicetifyPlayerEventName,
      callback: (event?: SpicetifyProgressEvent) => void,
    ) => void;
  }

  interface SpicetifyLocalStorageAPI {
    get: (key: string) => string | null;
    set: (key: string, value: string) => void;
    remove: (key: string) => void;
    clear: () => void;
  }

  interface SpicetifyPlatformAPI {
    RootlistAPI?: {
      getContents: () => Promise<{ items?: unknown[] }>;
    };
    PlaylistAPI?: {
      getPlaylist: (uri: string) => Promise<unknown>;
    };
    LibraryAPI?: {
      getTracks?: (options?: { offset?: number; limit?: number }) => Promise<{
        items?: unknown[];
        totalLength?: number;
      }>;
    };
  }

  const Spicetify: {
    React: typeof ReactNamespace;
    ReactDOM: unknown;
    Player?: SpicetifyPlayerAPI;
    LocalStorage?: SpicetifyLocalStorageAPI;
    Platform?: SpicetifyPlatformAPI;
    showNotification?: (message: string, isError?: boolean, msTimeout?: number) => void;
  };
}

export {};
