"use client";

import * as React from "react";

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: Record<string, unknown>
      ) => YTPlayerInstance;
      PlayerState: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

export interface YouTubePlayerHandle {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  setPlaybackRate: (rate: number) => void;
}

interface YouTubePlayerProps {
  videoId: string;
  startTime?: number;
  endTime?: number;
  aspectRatio?: string;
  focusX?: number;
  zoom?: number;
  onTimeUpdate?: (seconds: number) => void;
  onDuration?: (duration: number) => void;
  onPlayingChange?: (playing: boolean) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve();
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

export const YouTubePlayer = React.forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
  (
    {
      videoId,
      startTime = 0,
      endTime,
      aspectRatio = "16:9",
      focusX = 0.5,
      zoom = 1,
      onTimeUpdate,
      onDuration,
      onPlayingChange,
    },
    ref
  ) => {
    const containerRef = React.useRef<HTMLDivElement>(null);
    const playerRef = React.useRef<YTPlayerInstance | null>(null);
    const isPlayingRef = React.useRef(false);
    const callbacksRef = React.useRef({ onTimeUpdate, onDuration, onPlayingChange, endTime, startTime });

    React.useEffect(() => {
      callbacksRef.current = { onTimeUpdate, onDuration, onPlayingChange, endTime, startTime };
    }, [onTimeUpdate, onDuration, onPlayingChange, endTime, startTime]);

    React.useImperativeHandle(ref, () => ({
      play: () => playerRef.current?.playVideo(),
      pause: () => playerRef.current?.pauseVideo(),
      seekTo: (s: number) => {
        playerRef.current?.seekTo(Math.max(0, s), true);
      },
      setPlaybackRate: (r: number) => playerRef.current?.setPlaybackRate(r),
    }));

    React.useEffect(() => {
      let mounted = true;
      let pollId: ReturnType<typeof setInterval> | null = null;

      loadYouTubeIframeAPI().then(() => {
        if (!mounted || !containerRef.current || !window.YT?.Player) return;
        containerRef.current.innerHTML = "";
        const mountEl = document.createElement("div");
        containerRef.current.appendChild(mountEl);

        playerRef.current = new window.YT.Player(mountEl, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: {
            start: Math.floor(startTime),
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: (ev: { target: YTPlayerInstance }) => {
              if (!mounted) return;
              const d = ev.target.getDuration?.() || 0;
              if (d > 0) callbacksRef.current.onDuration?.(d);
              if (startTime > 0) {
                ev.target.seekTo(startTime, true);
              }
            },
            onStateChange: (ev: { data: number; target: YTPlayerInstance }) => {
              if (!mounted || !window.YT) return;
              const playing = ev.data === window.YT.PlayerState.PLAYING;
              isPlayingRef.current = playing;
              callbacksRef.current.onPlayingChange?.(playing);
              const d = ev.target.getDuration?.() || 0;
              if (d > 0) callbacksRef.current.onDuration?.(d);
            },
          },
        });

        pollId = setInterval(() => {
          const p = playerRef.current;
          if (!p || !isPlayingRef.current) return;
          const cur = p.getCurrentTime?.() || 0;
          callbacksRef.current.onTimeUpdate?.(cur);
          const eTime = callbacksRef.current.endTime;
          if (eTime && eTime > 0 && cur >= eTime) {
            p.pauseVideo();
            p.seekTo(callbacksRef.current.startTime || 0, true);
          }
        }, 250);
      });

      return () => {
        mounted = false;
        if (pollId) clearInterval(pollId);
        try {
          playerRef.current?.destroy();
        } catch {
          // ignore cleanup errors
        }
        playerRef.current = null;
      };
    }, [videoId]);

    // Seek cleanly when clip startTime changes without destroying player
    React.useEffect(() => {
      if (playerRef.current) {
        playerRef.current.seekTo(Math.max(0, startTime), true);
        callbacksRef.current.onTimeUpdate?.(startTime);
      }
    }, [startTime]);

    // Size the 16:9 YouTube player to fill the container height without scaling up YouTube's UI icons
    const isNarrow = aspectRatio === "9:16" || aspectRatio === "4:5" || aspectRatio === "1:1";
    const shiftPct = isNarrow ? (0.5 - focusX) * 55 : 0;

    return (
      <div className="w-full h-full overflow-hidden relative bg-black flex items-center justify-center">
        <div
          ref={containerRef}
          style={{
            transform: `translateX(${shiftPct}%) scale(${zoom})`,
          }}
          className={
            isNarrow
              ? "h-full aspect-video max-w-none shrink-0 transition-transform duration-200"
              : "w-full h-full transition-transform duration-200"
          }
        />
      </div>
    );
  }
);
YouTubePlayer.displayName = "YouTubePlayer";
