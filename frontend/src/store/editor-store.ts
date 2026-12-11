import { create } from "zustand";

export interface VideoTrackClip {
  id: string;
  label: string;
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  transition?: string;
}

export interface TextOverlayItem {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  animation?: string;
}

export interface EditorDocument {
  aspectRatio: string;
  tracks: {
    video: VideoTrackClip[];
    audio: Array<{ id: string; label: string; volume: number }>;
    text: TextOverlayItem[];
    captions: Array<{ id: string; start: number; end: number; text: string }>;
  };
  properties: {
    rotation: number;
    flipH: boolean;
    flipV: boolean;
    opacity: number;
    blur: number;
    fadeIn: number;
    fadeOut: number;
    crop?: { x: number; y: number; width: number; height: number } | null;
    color: {
      brightness: number;
      contrast: number;
      saturation: number;
      exposure: number;
    };
    audio: {
      volume: number;
      fadeIn: number;
      fadeOut: number;
    };
  };
  templateCaptionStyle?: string;
  templateAnimation?: string;
}

export interface ReframeConfig {
  aspectRatio: string;
  focusX: number;
  focusY: number;
  zoom: number;
  mode: string;
}

export interface EnhancementsConfig {
  noiseReduction?: boolean;
  voiceEnhance?: boolean;
  audioNormalize?: boolean;
  silenceTrim?: boolean;
  fillerRemoval?: boolean;
  stabilize?: boolean;
  colorCorrection?: boolean;
  brightnessBoost?: boolean;
  lowLightEnhance?: boolean;
}

const DEFAULT_DOC: EditorDocument = {
  aspectRatio: "9:16",
  tracks: {
    video: [{ id: "v1", label: "Main Video", sourceStart: 0, sourceEnd: 30, speed: 1.0 }],
    audio: [{ id: "a1", label: "Source Audio", volume: 1.0 }],
    text: [],
    captions: [],
  },
  properties: {
    rotation: 0,
    flipH: false,
    flipV: false,
    opacity: 1.0,
    blur: 0,
    fadeIn: 0,
    fadeOut: 0,
    crop: null,
    color: { brightness: 0, contrast: 1.0, saturation: 1.0, exposure: 0 },
    audio: { volume: 1.0, fadeIn: 0, fadeOut: 0 },
  },
};

interface EditorStoreState {
  doc: EditorDocument;
  reframe: ReframeConfig;
  enhancements: EnhancementsConfig;
  past: EditorDocument[];
  future: EditorDocument[];
  selectedClipId: string | null;
  playhead: number;
  zoomLevel: number;
  dirty: boolean;

  loadState: (doc: Partial<EditorDocument> | null, reframe?: Partial<ReframeConfig> | null, enh?: EnhancementsConfig | null) => void;
  updateDoc: (updater: (prev: EditorDocument) => EditorDocument) => void;
  updateReframe: (patch: Partial<ReframeConfig>) => void;
  updateEnhancements: (patch: Partial<EnhancementsConfig>) => void;
  setPlayhead: (t: number) => void;
  setZoomLevel: (z: number) => void;
  setSelectedClipId: (id: string | null) => void;
  splitAtPlayhead: () => void;
  duplicateClip: (id: string) => void;
  deleteClip: (id: string) => void;
  moveClip: (id: string, dir: -1 | 1) => void;
  mergeAdjacent: (index: number) => void;
  undo: () => void;
  redo: () => void;
  markSaved: () => void;
}

function cloneDoc(d: EditorDocument): EditorDocument {
  return JSON.parse(JSON.stringify(d));
}

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  doc: cloneDoc(DEFAULT_DOC),
  reframe: { aspectRatio: "9:16", focusX: 0.5, focusY: 0.5, zoom: 1.0, mode: "manual" },
  enhancements: {},
  past: [],
  future: [],
  selectedClipId: "v1",
  playhead: 0,
  zoomLevel: 1,
  dirty: false,

  loadState: (docIn, reframeIn, enhIn) => {
    const merged: EditorDocument = {
      ...cloneDoc(DEFAULT_DOC),
      ...(docIn || {}),
      tracks: {
        ...cloneDoc(DEFAULT_DOC).tracks,
        ...(docIn?.tracks || {}),
      },
      properties: {
        ...cloneDoc(DEFAULT_DOC).properties,
        ...(docIn?.properties || {}),
        color: {
          ...DEFAULT_DOC.properties.color,
          ...(docIn?.properties?.color || {}),
        },
        audio: {
          ...DEFAULT_DOC.properties.audio,
          ...(docIn?.properties?.audio || {}),
        },
      },
    };
    set({
      doc: merged,
      reframe: { aspectRatio: merged.aspectRatio || "9:16", focusX: 0.5, focusY: 0.5, zoom: 1.0, mode: "manual", ...(reframeIn || {}) },
      enhancements: enhIn || {},
      past: [],
      future: [],
      selectedClipId: merged.tracks.video[0]?.id || null,
      playhead: merged.tracks.video[0]?.sourceStart || 0,
      dirty: false,
    });
  },

  updateDoc: (updater) => {
    const cur = get().doc;
    const next = updater(cloneDoc(cur));
    set((s) => ({
      doc: next,
      past: [...s.past.slice(-29), cur],
      future: [],
      dirty: true,
    }));
  },

  updateReframe: (patch) =>
    set((s) => ({
      reframe: { ...s.reframe, ...patch },
      doc: patch.aspectRatio ? { ...s.doc, aspectRatio: patch.aspectRatio } : s.doc,
      dirty: true,
    })),

  updateEnhancements: (patch) =>
    set((s) => ({
      enhancements: { ...s.enhancements, ...patch },
      dirty: true,
    })),

  setPlayhead: (t) => set({ playhead: Math.max(0, t) }),
  setZoomLevel: (z) => set({ zoomLevel: Math.max(0.5, Math.min(4, z)) }),
  setSelectedClipId: (id) => set({ selectedClipId: id }),

  splitAtPlayhead: () => {
    const { playhead, updateDoc } = get();
    updateDoc((d) => {
      const idx = d.tracks.video.findIndex(
        (c) => playhead > c.sourceStart + 0.25 && playhead < c.sourceEnd - 0.25
      );
      if (idx === -1) return d;
      const target = d.tracks.video[idx];
      const left: VideoTrackClip = { ...target, sourceEnd: Number(playhead.toFixed(2)) };
      const right: VideoTrackClip = {
        ...target,
        id: `v_${Date.now()}`,
        label: `${target.label} (Part 2)`,
        sourceStart: Number(playhead.toFixed(2)),
      };
      d.tracks.video.splice(idx, 1, left, right);
      return d;
    });
  },

  duplicateClip: (id) => {
    get().updateDoc((d) => {
      const idx = d.tracks.video.findIndex((c) => c.id === id);
      if (idx === -1) return d;
      const orig = d.tracks.video[idx];
      d.tracks.video.splice(idx + 1, 0, {
        ...orig,
        id: `v_${Date.now()}`,
        label: `${orig.label} (Copy)`,
      });
      return d;
    });
  },

  deleteClip: (id) => {
    get().updateDoc((d) => {
      if (d.tracks.video.length <= 1) return d;
      d.tracks.video = d.tracks.video.filter((c) => c.id !== id);
      return d;
    });
  },

  moveClip: (id, dir) => {
    get().updateDoc((d) => {
      const idx = d.tracks.video.findIndex((c) => c.id === id);
      const nextIdx = idx + dir;
      if (idx === -1 || nextIdx < 0 || nextIdx >= d.tracks.video.length) return d;
      const [item] = d.tracks.video.splice(idx, 1);
      d.tracks.video.splice(nextIdx, 0, item);
      return d;
    });
  },

  mergeAdjacent: (index) => {
    get().updateDoc((d) => {
      if (index < 0 || index >= d.tracks.video.length - 1) return d;
      const a = d.tracks.video[index];
      const b = d.tracks.video[index + 1];
      const merged: VideoTrackClip = {
        ...a,
        sourceStart: Math.min(a.sourceStart, b.sourceStart),
        sourceEnd: Math.max(a.sourceEnd, b.sourceEnd),
      };
      d.tracks.video.splice(index, 2, merged);
      return d;
    });
  },

  undo: () => {
    const { past, doc, future } = get();
    if (!past.length) return;
    const prev = past[past.length - 1];
    set({
      doc: prev,
      past: past.slice(0, -1),
      future: [doc, ...future],
      dirty: true,
    });
  },

  redo: () => {
    const { past, doc, future } = get();
    if (!future.length) return;
    const next = future[0];
    set({
      doc: next,
      past: [...past, doc],
      future: future.slice(1),
      dirty: true,
    });
  },

  markSaved: () => set({ dirty: false }),
}));
