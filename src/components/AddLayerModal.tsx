import React, { useState, useEffect, useRef } from 'react';
import { AudioLayerForm } from './AudioLayerForm';
import { VideoLayerForm } from './VideoLayerForm';
import { PixelGridEditForm } from './PixelGridEditForm';
import { AiImagePrompt } from './AiImagePrompt';
import { StockImagePicker } from './StockImagePicker';
import { importImageUrlToAlbum, trackUnsplashDownload, uploadImageToAlbum, type StockImage } from '../lib/photoAlbum';
import { GooglePhotosCancelled, openGooglePhotosWindow, pickFromGooglePhotos, type GooglePhotosProgress } from '../lib/googlePhotos';
import { KnittingChartForm } from './KnittingChartForm';
import { ANIMATED_ELEMENTS } from '../lib/animatedElements';
import { createPortal } from 'react-dom';
import { X, Sparkles, Loader2, Upload, ChevronDown, Image as ImageIcon, Link2, Link2Off, Check } from 'lucide-react';
import type { AudioTrack, Layer, LayerGroup, MotionScene, PathMask, PathAnchor, PathMeasurements } from '../lib/api';
import { DOT_FIELD_PRESETS, DOT_FIELD_DEFAULT_COUNT, DOT_FIELD_DEFAULT_RADIUS, DOT_FIELD_DEFAULT_COLOR, DOT_FIELD_MAX_COUNT, dotFormulaProblem } from '../lib/dotField';
import { readStoredUser } from '../lib/auth';

const KG_SHAPES_GRAPH = 'vemotion-shapes';
const KG_CARDS_GRAPH  = 'vemotion-cards';
const KG_BASE = 'https://knowledge.vegvisr.org';
const PHOTOS_API = 'https://photos-api.vegvisr.org';
const ALBUMS_API = 'https://albums.vegvisr.org';
const DEFAULT_ALBUM = 'VEmotion';

const FONT_OPTIONS = [
  { label: 'Composition default', value: '' },
  { label: 'Inter',               value: 'Inter' },
  { label: 'Poppins',             value: 'Poppins' },
  { label: 'Caveat (hand-drawn)', value: 'Caveat' },
  { label: 'Montserrat',          value: 'Montserrat' },
  { label: 'DM Sans',             value: 'DM Sans' },
  { label: 'Plus Jakarta Sans',   value: 'Plus Jakarta Sans' },
  { label: 'Space Grotesk',       value: 'Space Grotesk' },
  { label: 'Playfair Display',    value: 'Playfair Display' },
  { label: 'Lora (serif)',        value: 'Lora' },
  { label: 'Anek Devanagari (देवनागरी)',       value: 'Anek Devanagari' },
  { label: 'Noto Sans Devanagari (देवनागरी)',  value: 'Noto Sans Devanagari' },
  { label: 'Tiro Devanagari Sanskrit (देवनागरी)', value: 'Tiro Devanagari Sanskrit' },
];

// Math-Shape presets come from the graph `vemotion-curves` — one node per curve, its definition in
// `metadata.curve`. Claude reads the same graph through the MCP tool list_vemotion_library
// { kind: "curves" }, so adding a curve is adding a node (decided 2026-10-19; the four presets that
// lived here are in the graph).
const KG_CURVES_GRAPH = 'fa779347-85f1-4bac-8e4b-26e26e97ad9f'; // vemotion-curves

interface KgCurveNode {
  id: string;
  label: string;
  curve: {
    order: number;
    family: string;
    summary?: string;
    samples: number;
    tStart: number;
    tEnd: number;
    xFormula: string;
    yFormula: string;
    closePath: boolean;
  };
}

interface KgShapeNode {
  id: string;
  label: string;
  color: string;
  info: string;
  metadata?: { viewBox?: string };
}

interface KgCardNode {
  id: string;
  label: string;
  color: string;
  metadata?: {
    backgroundColor?: string;
    padding?: number;
    titleFontSize?: number;
    titleColor?: string;
    titleFontWeight?: string;
    bodyFontSize?: number;
    bodyColor?: string;
    defaultWidth?: number;
    defaultHeight?: number;
  };
}

interface AlbumImage {
  key: string;
  url: string;
  name?: string;
  displayName?: string;
  tags?: string[];
}

interface AddLayerModalProps {
  /**
   * `opts.minCompositionDuration` grows the composition in the SAME state update as the
   * layer change. A separate duration callback would be overwritten: both
   * parents build the next composition from the same render's value, so the last call wins.
   */
  onAdd: (layer: Layer, opts?: { minCompositionDuration?: number }) => void;
  /**
   * Optional — batch insert. Used by the Images tab to add several image
   * layers in one composition update (multi-select). Falls back to repeated
   * onAdd when absent.
   */
  onAddLayers?: (layers: Layer[]) => void;
  /**
   * Optional — insert an animated-element cluster plus the group that wraps it,
   * in one composition update. Falls back to onAddLayers (group dropped) when absent.
   */
  onAddElement?: (layers: Layer[], group: LayerGroup) => void;
  /**
   * Optional — forwarded to AudioLayerForm. When provided, adding an audio
   * layer triggers Web-Audio amplitude analysis on the audio file; the
   * resulting AudioTrack is delivered here so the parent can merge it into
   * composition.meta.audioTrack (drives the renderer's amp / ampL / ampR
   * context variables). Non-audio layers don't use this callback.
   */
  onUpdateMeta?: (patch: { audioTrack?: AudioTrack }) => void;
  onClose: () => void;
  compositionDuration: number;
  compositionWidth: number;
  compositionHeight: number;
  editingLayer?: Layer;
  /** Promote path calibration to the global composition scale. */
  onSetCompositionScale?: (mmPerPx: number) => void;
  /** Current global mmPerPx from composition.meta.scale — shown in the measurements panel. */
  compositionScale?: number;
  /** composition.meta.defs — named values a dot-field formula may use; only for the formula check. */
  formulaDefs?: Record<string, string>;
}

type AnimationPreset =
  | 'none'
  | 'fade-in'
  | 'fade-out'
  | 'fade-in-out'
  | 'slide-left'
  | 'slide-right'
  | 'slide-top'
  | 'slide-bottom'
  | 'bounce'
  | 'scale-up'
  | 'staggered-reveal'
  | 'type-on'
  | 'wipe-from-left'
  | 'wipe-from-right'
  | 'wipe-from-top'
  | 'wipe-from-bottom'
  | 'iris-reveal';

interface KgAnimNode {
  id: string;
  label: string;
  color: string;
  info?: string;
}

const PRESETS: { value: AnimationPreset; label: string }[] = [
  { value: 'none', label: 'No animation' },
  { value: 'fade-in', label: 'Fade in' },
  { value: 'fade-out', label: 'Fade out' },
  { value: 'fade-in-out', label: 'Fade in & out' },
  { value: 'slide-left', label: 'Slide in from left' },
  { value: 'slide-right', label: 'Slide in from right' },
  { value: 'slide-top', label: 'Slide in from top' },
  { value: 'slide-bottom', label: 'Slide in from bottom' },
  { value: 'wipe-from-left', label: 'Wipe in from left' },
  { value: 'wipe-from-right', label: 'Wipe in from right' },
  { value: 'wipe-from-top', label: 'Wipe in from top' },
  { value: 'wipe-from-bottom', label: 'Wipe in from bottom' },
  { value: 'iris-reveal', label: 'Iris reveal (radial)' },
];

// Text-only presets. The per-char (char-stagger) effects only make sense on
// text layers — they're silently dropped by the renderer on other layer types,
// so we keep them out of the universal PRESETS list and only show them in the
// text-layer dropdown.
const TEXT_PRESETS: { value: AnimationPreset; label: string }[] = [
  ...PRESETS,
  { value: 'type-on', label: 'Type-on (per character)' },
];

function buildAnimation(
  preset: AnimationPreset,
  duration: number,
  width: number,
  height: number,
  layerWidth: number,
  layerHeight: number,
): Layer['animation'] | undefined {
  switch (preset) {
    case 'fade-in':
      return { property: 'opacity', keyframes: [{ time: 0, value: 0 }, { time: Math.min(1.5, duration), value: 1 }] };
    case 'fade-out':
      return { property: 'opacity', keyframes: [{ time: 0, value: 1 }, { time: duration, value: 0 }] };
    case 'fade-in-out':
      return { property: 'opacity', keyframes: [{ time: 0, value: 0 }, { time: Math.min(1, duration * 0.3), value: 1 }, { time: Math.max(duration - 1, duration * 0.7), value: 1 }, { time: duration, value: 0 }] };
    case 'slide-left':
      return { property: 'offsetX', keyframes: [{ time: 0, value: -(layerWidth + 100) }, { time: Math.min(1, duration * 0.4), value: 0 }] };
    case 'slide-right':
      return { property: 'offsetX', keyframes: [{ time: 0, value: width + 100 }, { time: Math.min(1, duration * 0.4), value: 0 }] };
    case 'slide-top':
      return { property: 'offsetY', keyframes: [{ time: 0, value: -(layerHeight + 100) }, { time: Math.min(1, duration * 0.4), value: 0 }] };
    case 'slide-bottom':
      return { property: 'offsetY', keyframes: [{ time: 0, value: height + 100 }, { time: Math.min(1, duration * 0.4), value: 0 }] };
    case 'bounce': {
      const t = Math.min(1.2, duration);
      return { property: 'offsetY', keyframes: [{ time: 0, value: -(layerHeight + 60) }, { time: t * 0.5, value: 10 }, { time: t * 0.7, value: -20 }, { time: t * 0.85, value: 5 }, { time: t, value: 0 }] };
    }
    case 'scale-up':
      return { property: 'scale', keyframes: [{ time: 0, value: 0.05 }, { time: Math.min(1, duration * 0.4), value: 1 }] };
    case 'staggered-reveal':
      return { property: 'opacity', keyframes: [{ time: 0, value: 0 }, { time: 0.2, value: 0 }, { time: 0.8, value: 1 }, { time: Math.min(2.1, duration), value: 1 }] };
    case 'type-on':
      // Per-character reveal: each glyph fades in over 150ms with a 50ms
      // delay between successive characters. The renderer multiplies the
      // delay by the glyph index. Wired only for text layers in the UI.
      return {
        kind: 'char-stagger',
        property: 'opacity',
        stagger: 0.05,
        keyframes: [{ time: 0, value: 0 }, { time: 0.15, value: 1 }],
      };
    // Mask-wipe family: animated clip path on the whole layer. Five directions
    // share the same kind + keyframe shape; only `direction` differs. The
    // wipe completes in ~min(1.2s, 40% of layer duration) — long enough to
    // read as a deliberate reveal, short enough not to feel sluggish.
    case 'wipe-from-left':
      return {
        kind: 'mask-wipe',
        direction: 'ltr',
        keyframes: [{ time: 0, value: 0 }, { time: Math.min(1.2, duration * 0.4), value: 1 }],
      };
    case 'wipe-from-right':
      return {
        kind: 'mask-wipe',
        direction: 'rtl',
        keyframes: [{ time: 0, value: 0 }, { time: Math.min(1.2, duration * 0.4), value: 1 }],
      };
    case 'wipe-from-top':
      return {
        kind: 'mask-wipe',
        direction: 'ttb',
        keyframes: [{ time: 0, value: 0 }, { time: Math.min(1.2, duration * 0.4), value: 1 }],
      };
    case 'wipe-from-bottom':
      return {
        kind: 'mask-wipe',
        direction: 'btt',
        keyframes: [{ time: 0, value: 0 }, { time: Math.min(1.2, duration * 0.4), value: 1 }],
      };
    case 'iris-reveal':
      return {
        kind: 'mask-wipe',
        direction: 'radial',
        keyframes: [{ time: 0, value: 0 }, { time: Math.min(1.2, duration * 0.4), value: 1 }],
      };
    default:
      return undefined;
  }
}

// Monotonic suffix so ids stay unique even when many layers are created in
// the same millisecond (e.g. multi-image batch insert builds them in one
// synchronous .map() — Date.now() alone collided, giving every layer the same
// id so the editor dragged/toggled them as one).
let idCounter = 0;
function generateId() {
  return `layer-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;
}

function detectPresetFromAnimation(animation: Layer['animation'] | undefined): AnimationPreset {
  if (!animation) return 'none';
  if (animation.kind === 'char-stagger' && animation.property === 'opacity') return 'type-on';
  if (animation.kind === 'mask-wipe') {
    switch (animation.direction) {
      case 'ltr':    return 'wipe-from-left';
      case 'rtl':    return 'wipe-from-right';
      case 'ttb':    return 'wipe-from-top';
      case 'btt':    return 'wipe-from-bottom';
      case 'radial': return 'iris-reveal';
      default:       return 'wipe-from-left';
    }
  }
  if (!animation.property) return 'none';
  switch (animation.property) {
    case 'opacity': {
      const frames = animation.keyframes;
      if (frames.length >= 4) return 'fade-in-out';
      const first = Number(frames[0]?.value ?? 0);
      const last = Number(frames[frames.length - 1]?.value ?? 1);
      if (first === 0 && last === 1) return 'fade-in';
      if (first === 1 && last === 0) return 'fade-out';
      return 'none';
    }
    case 'offsetX': {
      const first = Number(animation.keyframes[0]?.value ?? 0);
      return first < 0 ? 'slide-left' : 'slide-right';
    }
    case 'offsetY': {
      const frames = animation.keyframes;
      if (frames.length >= 5) return 'bounce';
      const first = Number(frames[0]?.value ?? 0);
      return first < 0 ? 'slide-top' : 'slide-bottom';
    }
    case 'scale':
      return 'scale-up';
    default:
      return 'none';
  }
}

function formatMotionScenes(scenes: unknown): string {
  if (!Array.isArray(scenes) || scenes.length === 0) return '';
  try {
    return JSON.stringify(scenes, null, 2);
  } catch {
    return '';
  }
}

function parseMotionScenes(json: string): MotionScene[] | undefined {
  const trimmed = json.trim();
  if (!trimmed) return undefined;
  const parsed = JSON.parse(trimmed);
  if (!Array.isArray(parsed)) {
    throw new Error('Motion scenes must be a JSON array.');
  }
  return parsed.map((scene, index) => {
    if (!scene || typeof scene !== 'object') {
      throw new Error(`Scene ${index + 1} must be an object.`);
    }
    const sceneObj = scene as Record<string, unknown>;
    const start = Number(sceneObj.start);
    const end = Number(sceneObj.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      throw new Error(`Scene ${index + 1} must have valid start/end values.`);
    }
    // Preserve any optional fields the editor doesn't know about
    // (scaleFormula, future additions) by spreading the source object first,
    // then overriding the validated numeric start/end. Saves the editor from
    // silently stripping unknown fields when an agent or the JSON editor
    // authors a richer MotionScene than this form has UI for.
    return {
      ...sceneObj,
      start,
      end,
    } as MotionScene;
  });
}

export const AddLayerModal: React.FC<AddLayerModalProps> = ({
  onAdd, onAddLayers, onAddElement, onUpdateMeta, onClose, compositionDuration, compositionWidth, compositionHeight, editingLayer,
  onSetCompositionScale, compositionScale, formulaDefs,
}) => {
  const isEditing  = !!editingLayer;
  const isKgShape  = editingLayer?.type === 'kg-shape';
  const isKgCard   = editingLayer?.type === 'card';
  const isImgLayer = editingLayer?.type === 'image';
  const isVideoLayer = editingLayer?.type === 'video';
  const isPixelGrid = editingLayer?.type === 'knitting-chart';
  const [tab, setTab] = useState<'manual' | 'ai' | 'shapes' | 'cards' | 'images' | 'animations' | 'audio' | 'video' | 'knitting'>('manual');
  const [kgShapes, setKgShapes] = useState<KgShapeNode[]>([]);
  const [kgCards,  setKgCards]  = useState<KgCardNode[]>([]);
  const [kgAnims,  setKgAnims]  = useState<KgAnimNode[]>([]);
  const [kgLoading, setKgLoading] = useState(false);
  const [kgError, setKgError] = useState('');
  const anyAnimPickerOpen = tab === 'animations';

  useEffect(() => {
    if (!anyAnimPickerOpen || kgAnims.length > 0) return;
    fetch(`${KG_BASE}/getknowgraph?id=vemotion-animations`)
      .then(r => r.json())
      .then(data => {
        const nodes: KgAnimNode[] = (data.nodes ?? []).map((n: KgAnimNode) => ({
          id: n.id,
          label: n.label,
          color: n.color,
          info: n.info,
        }));
        setKgAnims(nodes);
      })
      .catch(() => {});
  }, [anyAnimPickerOpen]);

  useEffect(() => {
    if (tab !== 'shapes' || kgShapes.length > 0) return;
    setKgLoading(true);
    fetch(`${KG_BASE}/getknowgraph?id=${KG_SHAPES_GRAPH}`)
      .then(r => r.json())
      .then(data => setKgShapes((data.nodes ?? []).filter((n: KgShapeNode) => n.info)))
      .catch(() => setKgError('Failed to load shapes from graph.'))
      .finally(() => setKgLoading(false));
  }, [tab]);

  useEffect(() => {
    if (tab !== 'cards' || kgCards.length > 0) return;
    setKgLoading(true);
    fetch(`${KG_BASE}/getknowgraph?id=${KG_CARDS_GRAPH}`)
      .then(r => r.json())
      .then(data => setKgCards(data.nodes ?? []))
      .catch(() => setKgError('Failed to load cards from graph.'))
      .finally(() => setKgLoading(false));
  }, [tab]);
  const [layerType, setLayerType] = useState<'text' | 'shape' | 'math-shape' | 'dot-field'>(
    (editingLayer?.type === 'text' || editingLayer?.type === 'shape' || editingLayer?.type === 'math-shape' || editingLayer?.type === 'dot-field') ? editingLayer.type : 'text'
  );
  const [text, setText] = useState((editingLayer?.properties.text as string) ?? 'Hello World');
  const [color, setColor] = useState((editingLayer?.properties.color as string) ?? '#ffffff');
  const [shape, setShape] = useState<'rect' | 'circle'>((editingLayer?.properties.shape as 'rect' | 'circle') ?? 'rect');
  const [mathKind] = useState<'parametric'>('parametric');
  // '' = the formula currently in the fields (a new layer starts with a circle).
  const [mathPreset, setMathPreset] = useState('');
  const [kgCurves, setKgCurves] = useState<KgCurveNode[]>([]);
  const [kgCurvesError, setKgCurvesError] = useState('');
  const [samples, setSamples] = useState(Number(editingLayer?.properties.samples) || 180);
  const [strokeWidth, setStrokeWidth] = useState(Number(editingLayer?.properties.strokeWidth) || 3);
  const [tStart, setTStart] = useState(Number(editingLayer?.properties.tStart) || 0);
  const [tEnd, setTEnd] = useState(Number(editingLayer?.properties.tEnd) || Math.PI * 2);
  const [xFormula, setXFormula] = useState((editingLayer?.properties.xFormula as string) ?? 'x0 + w/2 + min(w,h)*0.35*cos(t)');
  const [yFormula, setYFormula] = useState((editingLayer?.properties.yFormula as string) ?? 'y0 + h/2 + min(w,h)*0.35*sin(t)');
  const [closePath, setClosePath] = useState(editingLayer?.properties.closePath !== false);
  // dot-field: its own formula fields, so switching type never carries a curve formula across.
  const dotProps = (editingLayer?.type === 'dot-field' ? editingLayer.properties : {}) as Record<string, unknown>;
  const dotStr = (k: string, fallback: string) => (typeof dotProps[k] === 'string' ? (dotProps[k] as string) : fallback);
  const dotNum = (k: string, fallback: number) => (Number.isFinite(Number(dotProps[k])) && dotProps[k] !== undefined && dotProps[k] !== null ? Number(dotProps[k]) : fallback);
  // '' = the formulas currently in the fields (a new layer starts as a sunflower).
  const [dotPreset, setDotPreset] = useState('');
  const [dotCount, setDotCount] = useState(dotNum('count', DOT_FIELD_DEFAULT_COUNT));
  const [dotRadius, setDotRadius] = useState(dotNum('radius', DOT_FIELD_DEFAULT_RADIUS));
  const [dotX, setDotX] = useState(dotStr('xFormula', DOT_FIELD_PRESETS[0].properties.xFormula));
  const [dotY, setDotY] = useState(dotStr('yFormula', DOT_FIELD_PRESETS[0].properties.yFormula));
  const [dotRadiusFormula, setDotRadiusFormula] = useState(dotStr('radiusFormula', ''));
  const [dotOpacityFormula, setDotOpacityFormula] = useState(dotStr('opacityFormula', ''));
  const [dotColor2, setDotColor2] = useState(dotStr('color2', ''));
  const [dotMixFormula, setDotMixFormula] = useState(dotStr('mixFormula', ''));
  const [dotM, setDotM] = useState(dotNum('m', 0));
  const [dotSeed, setDotSeed] = useState(dotNum('seed', 1));
  const [fillColor, setFillColor] = useState(
    typeof editingLayer?.properties.fill === 'string' ? (editingLayer.properties.fill as string) : ''
  );
  const [drawOverTime, setDrawOverTime] = useState(() => editingLayer?.animation?.property === 'drawProgress');
  const [drawStartTime, setDrawStartTime] = useState(() => editingLayer?.animation?.property === 'drawProgress' ? editingLayer.animation.keyframes[0]?.time ?? 0 : 0);
  const [drawEndTime, setDrawEndTime] = useState(() => editingLayer?.animation?.property === 'drawProgress' ? editingLayer.animation.keyframes[editingLayer.animation.keyframes.length - 1]?.time ?? Math.min(3, compositionDuration) : Math.min(3, compositionDuration));
  const [fontSize, setFontSize] = useState((editingLayer?.properties.fontSize as number) ?? 48);
  // In em (a fraction of fontSize) — decided 2026-10-19. 0 = the font's own spacing.
  const [letterSpacing, setLetterSpacing] = useState((editingLayer?.properties.letterSpacing as number) ?? 0);
  const [layerRotation, setLayerRotation] = useState((editingLayer?.properties.rotation as number) ?? 0);
  // "Set scale" from layer size — shared across image/kg-shape/generic edit forms.
  const [scaleRefMm, setScaleRefMm] = useState('');
  const [width, setWidth] = useState(editingLayer?.size.width ?? 600);
  const [height, setHeight] = useState(editingLayer?.size.height ?? 80);
  const [posX, setPosX] = useState(editingLayer?.position.x ?? Math.floor((compositionWidth - 600) / 2));
  const [posY, setPosY] = useState(editingLayer?.position.y ?? Math.floor((compositionHeight - 80) / 2));
  const [opacityValue, setOpacityValue] = useState(() => {
    const raw = editingLayer?.properties.opacity;
    const parsed = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : 1;
  });
  const [preset, setPreset] = useState<AnimationPreset>(() => detectPresetFromAnimation(editingLayer?.animation) || 'fade-in');
  // The animation fields as they were when the form opened (text/shape preset, math-shape draw).
  // An edit that leaves them alone keeps the layer's own `animation` — a preset rebuild replaced
  // custom keyframe times, easing and anything the dropdown cannot name (found 2026-10-19).
  const animInitial = useRef(JSON.stringify([preset, drawOverTime, drawStartTime, drawEndTime]));
  const [shapePreset, setShapePreset] = useState<AnimationPreset>('fade-in');

  // Generic-edit timing state (for layer types without a dedicated edit form).
  const [genStart, setGenStart] = useState(editingLayer?.startTime ?? 0);
  const [genDuration, setGenDuration] = useState(editingLayer?.layerDuration ?? compositionDuration);
  // True when editing a layer whose type has NO dedicated edit form and is NOT
  // one the manual (text/shape/math-shape) form legitimately handles. Without
  // this guard the dispatch falls through to the manual TEXT form, and saving
  // rebuilds the layer as a 'Hello World' text layer — silently destroying the
  // original (e.g. knitting-chart, path). See handleSaveGeneric.
  const isGenericEdit = isEditing && !isImgLayer && !isVideoLayer && !isKgShape && !isKgCard && !isPixelGrid
    && !(editingLayer && ['text', 'shape', 'math-shape', 'dot-field'].includes(editingLayer.type));

  // Editing a 'Word scramble' element: a text layer whose animation is
  // char-scramble. It gets a dedicated compact form (Word / size / colour) whose
  // save PRESERVES the char-scramble animation — the generic text form would
  // rebuild `animation` from the preset dropdown and destroy it (L21/L38).
  const isScrambleEdit = isEditing && editingLayer?.type === 'text'
    && (editingLayer.animation?.kind === 'char-scramble'
      || (editingLayer.animations ?? []).some((a) => a.kind === 'char-scramble'));

  // Save the scramble edit: spread the original layer, override only the fields
  // the compact form exposes. Preserves animation, group, timing, everything else.
  const handleSaveScramble = () => {
    if (!editingLayer) return;
    onAdd({
      ...editingLayer,
      properties: { ...editingLayer.properties, text, fontSize, color },
    });
    onClose();
  };

  // Path layer measurements calibration state (only active when editingLayer.type === 'path').
  const pathAnchors: PathAnchor[] = editingLayer?.type === 'path'
    ? ((editingLayer.properties.anchors as PathAnchor[] | undefined) ?? [])
    : [];
  const [refSegIdx, setRefSegIdx] = useState(0);
  const [refLengthMmStr, setRefLengthMmStr] = useState(
    (editingLayer?.properties.measurements as PathMeasurements | undefined)?.refLengthMm?.toString() ?? ''
  );
  const [pathMeasurements, setPathMeasurements] = useState<PathMeasurements | undefined>(
    editingLayer?.properties.measurements as PathMeasurements | undefined
  );
  const [pathShowLabels, setPathShowLabels] = useState<boolean>(
    editingLayer?.properties.showLabels !== false
  );
  const applyCalibration = () => {
    const refMm = parseFloat(refLengthMmStr);
    if (!isFinite(refMm) || refMm <= 0 || refSegIdx >= pathAnchors.length - 1) return;
    const a = pathAnchors[refSegIdx];
    const b = pathAnchors[refSegIdx + 1];
    const pxLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (pxLen <= 0) return;
    const mmPerPx = refMm / pxLen;
    setPathMeasurements({ mmPerPx, refSegment: refSegIdx, refLengthMm: refMm });
    onSetCompositionScale?.(mmPerPx);
  };

  const handleSaveGeneric = () => {
    if (!editingLayer) return;
    onAdd({
      ...editingLayer, // preserve type + every type-specific property (Lesson 21)
      position: { x: posX, y: posY },
      size: { width, height },
      startTime: genStart,
      layerDuration: genDuration,
      properties: {
        ...editingLayer.properties,
        opacity: opacityValue,
        ...(editingLayer.type === 'path' ? { measurements: pathMeasurements, showLabels: pathShowLabels } : {}),
        rotation: layerRotation,
      },
    });
    onClose();
  };
  const [align, setAlign] = useState<'left' | 'center' | 'right'>((editingLayer?.properties.align as 'left' | 'center' | 'right') ?? 'center');
  const [kgColor, setKgColor] = useState((editingLayer?.properties.color as string) ?? '#ffffff');
  const [kgPosX, setKgPosX] = useState(editingLayer?.position.x ?? 0);
  const [kgPosY, setKgPosY] = useState(editingLayer?.position.y ?? 0);
  const [kgWidth, setKgWidth] = useState(editingLayer?.size.width ?? 200);
  const [kgHeight, setKgHeight] = useState(editingLayer?.size.height ?? 200);
  const [kgPreset, setKgPreset] = useState<AnimationPreset>('fade-in');
  // Unchanged preset on edit = keep the layer's own animation (same rule as the text/shape form).
  const kgPresetInitial = useRef(kgPreset);

  // Image layer edit state
  const [imgPosX,   setImgPosX]   = useState(editingLayer?.position.x ?? 0);
  const [imgPosY,   setImgPosY]   = useState(editingLayer?.position.y ?? 0);
  const [imgWidth,  setImgWidth]  = useState(editingLayer?.size.width ?? 400);
  const [imgHeight, setImgHeight] = useState(editingLayer?.size.height ?? 400);
  // Aspect-ratio lock: when on, editing one dimension scales the other to keep
  // the current width:height ratio, so a single-axis resize never distorts.
  const [lockAspect, setLockAspect] = useState(true);

  const setWidthLinked = (raw: string) => {
    const w = parseInt(raw);
    if (lockAspect && !Number.isNaN(w) && imgWidth > 0 && imgHeight > 0) {
      setImgHeight(Math.max(1, Math.round(w * (imgHeight / imgWidth))));
    }
    setImgWidth(w);
  };
  const setHeightLinked = (raw: string) => {
    const h = parseInt(raw);
    if (lockAspect && !Number.isNaN(h) && imgWidth > 0 && imgHeight > 0) {
      setImgWidth(Math.max(1, Math.round(h * (imgWidth / imgHeight))));
    }
    setImgHeight(h);
  };
  const [imgFit,    setImgFit]    = useState((editingLayer?.properties.fit as string) ?? 'cover');
  // The image source the edit form will save. Starts as the layer's current
  // src; "Replace image" swaps it via the album/upload picker without touching
  // position, size, fit, opacity, or animation.
  const [imgSrc,    setImgSrc]    = useState((editingLayer?.properties.src as string) ?? '');
  const [imgName,   setImgName]   = useState((editingLayer?.properties.name as string) ?? '');
  const [replacingImage, setReplacingImage] = useState(false);
  // Image border. Width 0 = no border (default for existing images, so opening
  // an old image never paints a border onto it). Enabling a border defaults the
  // width to 2px. Color is black/white presets or any colour-wheel value.
  const [imgBorderColor, setImgBorderColor] = useState((editingLayer?.properties.borderColor as string) ?? '#000000');
  const [imgBorderWidth, setImgBorderWidth] = useState(
    typeof editingLayer?.properties.borderWidth === 'number' ? (editingLayer.properties.borderWidth as number) : 0,
  );

  // Animation — canvas coordinate based
  const _ea = isImgLayer ? editingLayer?.animation : undefined;
  const _px = editingLayer?.position.x ?? 0;
  const _py = editingLayer?.position.y ?? 0;

  type ImgAnimType = 'none' | 'fade-in' | 'fade-out' | 'fade-in-out' | 'slide' | 'bounce' | 'scale-up' | string;
  const _detectType = (anim: Layer['animation']): ImgAnimType => {
    if (!anim) return 'none';
    if (anim.property === 'offsetX' || anim.property === 'offsetY') return 'slide';
    if (anim.property === 'opacity') {
      if (anim.keyframes.length >= 3) return 'fade-in-out';
      return (anim.keyframes[0].value as number) === 0 ? 'fade-in' : 'fade-out';
    }
    return 'none';
  };

  const [imgAnimType, setImgAnimType] = useState<ImgAnimType>(() => _detectType(_ea));
  const [animStartX, setAnimStartX] = useState(() =>
    _ea?.property === 'offsetX' ? _px + (_ea.keyframes[0].value as number) : _px
  );
  const [animStartY, setAnimStartY] = useState(() =>
    _ea?.property === 'offsetY' ? _py + (_ea.keyframes[0].value as number) : _py
  );
  const [animEndX, setAnimEndX] = useState(() =>
    _ea?.property === 'offsetX' ? _px + (_ea.keyframes[_ea.keyframes.length - 1].value as number) : _px
  );
  const [animEndY, setAnimEndY] = useState(() =>
    _ea?.property === 'offsetY' ? _py + (_ea.keyframes[_ea.keyframes.length - 1].value as number) : _py
  );
  const [animStartTime, setAnimStartTime] = useState(() => _ea?.keyframes[0].time ?? 0);
  const [animEndTime,   setAnimEndTime]   = useState(() =>
    _ea ? _ea.keyframes[_ea.keyframes.length - 1].time : Math.min(2, compositionDuration)
  );
  // The image form's animation fields as they were when the form opened. Saving without touching
  // them keeps the layer's own `animation` and `animations[]` — the form can only express a few
  // presets, so rebuilding from it replaced a scale/Ken Burns or custom timing (found 2026-10-19).
  const imgAnimInitial = useRef(JSON.stringify([imgAnimType, animStartX, animStartY, animEndX, animEndY, animStartTime, animEndTime]));

  // Existing clip mask on the image being edited (if any) + its feather, so the
  // form can offer a soft-edge control (Slice 5, control C — the number field).
  const editMask = (editingLayer?.properties as Record<string, unknown> | undefined)?.mask as PathMask | undefined;
  const [maskFeather, setMaskFeather] = useState<number>(
    typeof editMask?.feather === 'number' ? editMask.feather : 0,
  );
  const [maskInvert, setMaskInvert] = useState<boolean>(!!editMask?.invert);

  const handleSaveImage = () => {
    if (!editingLayer || !isImgLayer) return;
    let motionScenes: MotionScene[] | undefined;
    try {
      motionScenes = parseMotionScenes(motionScenesJson);
      setMotionScenesError('');
    } catch (error) {
      setMotionScenesError(error instanceof Error ? error.message : 'Invalid motion scenes JSON.');
      return;
    }
    let animation: Layer['animation'] = undefined;
    let extraAnimations: Layer['animations'] = undefined;
    const st = animStartTime;
    const et = animEndTime;
    if (imgAnimType === 'fade-in') {
      animation = { property: 'opacity', keyframes: [{ time: st, value: 0 }, { time: et, value: 1 }] };
    } else if (imgAnimType === 'fade-out') {
      animation = { property: 'opacity', keyframes: [{ time: st, value: 1 }, { time: et, value: 0 }] };
    } else if (imgAnimType === 'fade-in-out') {
      const m1 = st + (et - st) * 0.2;
      const m2 = st + (et - st) * 0.8;
      animation = { property: 'opacity', keyframes: [{ time: st, value: 0 }, { time: m1, value: 1 }, { time: m2, value: 1 }, { time: et, value: 0 }] };
    } else if (imgAnimType === 'bounce' || imgAnimType === 'scale-up' || (imgAnimType !== 'none' && imgAnimType !== 'fade-in' && imgAnimType !== 'fade-out' && imgAnimType !== 'fade-in-out' && imgAnimType !== 'slide')) {
      animation = buildAnimation(imgAnimType as AnimationPreset, compositionDuration, compositionWidth, compositionHeight, imgWidth, imgHeight);
    } else if (imgAnimType === 'slide') {
      const dX = Math.abs(animEndX - animStartX);
      const dY = Math.abs(animEndY - animStartY);
      if (dX > 0 && dY > 0) {
        // diagonal — animate both axes
        animation = { property: 'offsetX', keyframes: [{ time: st, value: animStartX - imgPosX }, { time: et, value: animEndX - imgPosX }] };
        extraAnimations = [{ property: 'offsetY', keyframes: [{ time: st, value: animStartY - imgPosY }, { time: et, value: animEndY - imgPosY }] }];
      } else if (dX > 0) {
        animation = { property: 'offsetX', keyframes: [{ time: st, value: animStartX - imgPosX }, { time: et, value: animEndX - imgPosX }] };
      } else {
        animation = { property: 'offsetY', keyframes: [{ time: st, value: animStartY - imgPosY }, { time: et, value: animEndY - imgPosY }] };
      }
    }
    const imgAnimEdited = JSON.stringify([imgAnimType, animStartX, animStartY, animEndX, animEndY, animStartTime, animEndTime]) !== imgAnimInitial.current;
    if (imgAnimEdited) {
      // Keep the stacked animations the form does not manage. Drop the ones on the axes the new
      // animation now drives, and the companion axis of an old diagonal slide.
      const replaced = new Set([animation, ...(extraAnimations ?? [])].map((a) => a?.property).filter(Boolean));
      if (editingLayer.animation?.property === 'offsetX' || editingLayer.animation?.property === 'offsetY') {
        replaced.add('offsetX'); replaced.add('offsetY');
      }
      const others = (editingLayer.animations ?? []).filter((a) => !(a.property && replaced.has(a.property)));
      extraAnimations = [...(extraAnimations ?? []), ...others];
      if (extraAnimations.length === 0) extraAnimations = undefined;
    }
    onAdd({
      ...editingLayer,
      position: { x: imgPosX, y: imgPosY },
      size: { width: imgWidth, height: imgHeight },
      animation: imgAnimEdited ? animation : editingLayer.animation,
      animations: imgAnimEdited ? extraAnimations : editingLayer.animations,
      properties: {
        ...editingLayer.properties,
        src: imgSrc,
        name: imgName,
        fit: imgFit,
        opacity: opacityValue,
        rotation: layerRotation,
        // Border: width 0 → drop both keys (no border). Spread above preserves
        // any other props (Lesson 21).
        borderColor: imgBorderWidth > 0 ? imgBorderColor : undefined,
        borderWidth: imgBorderWidth > 0 ? imgBorderWidth : undefined,
        // Update feather + invert on the existing mask only (don't invent one).
        // 0 / false → drop the key. Spread preserves anchors (Lesson 21).
        ...(editMask ? { mask: { ...editMask, feather: maskFeather > 0 ? maskFeather : undefined, invert: maskInvert ? true : undefined } } : {}),
        ...(motionScenes ? { motionScenes } : { motionScenes: undefined }),
      },
    });
    onClose();
  };

  // Font override
  const [fontFamily, setFontFamily] = useState((editingLayer?.properties.fontFamily as string) ?? '');
  const [cardFontFamily, setCardFontFamily] = useState((editingLayer?.properties.fontFamily as string) ?? '');
  const [motionScenesJson, setMotionScenesJson] = useState(formatMotionScenes(editingLayer?.properties.motionScenes));
  const [motionScenesError, setMotionScenesError] = useState('');
  // Text fill mode (slice 3 — text-as-mask). Default 'solid' = unchanged behaviour.
  // When 'image', the letter shapes mask the source image via offscreen canvas
  // + globalCompositeOperation='source-in' in the renderer.
  const [fillMode, setFillMode] = useState<'solid' | 'image'>(
    (editingLayer?.properties.fillMode === 'image' ? 'image' : 'solid')
  );
  const [fillSource, setFillSource] = useState((editingLayer?.properties.fillSource as string) ?? '');

  // Card edit state
  const [cardTitle,    setCardTitle]    = useState((editingLayer?.properties.title as string) ?? 'Title');
  const [cardBody,     setCardBody]     = useState((editingLayer?.properties.body as string) ?? '');
  const [cardPosX,     setCardPosX]     = useState(editingLayer?.position.x ?? 0);
  const [cardPosY,     setCardPosY]     = useState(editingLayer?.position.y ?? 0);
  const [cardWidth,    setCardWidth]    = useState(editingLayer?.size.width ?? 470);
  const [cardHeight,   setCardHeight]   = useState(editingLayer?.size.height ?? 250);
  const [cardPreset,   setCardPreset]   = useState<AnimationPreset>('fade-in');
  const cardPresetInitial = useRef(cardPreset);
  const [cardPickPreset, setCardPickPreset] = useState<AnimationPreset>('fade-in');

  // A preset replaces every formula field, including the optional ones, so a preset without a
  // radius formula does not keep the previous preset's.
  const applyDotFieldPreset = (presetId: string) => {
    setDotPreset(presetId);
    const found = DOT_FIELD_PRESETS.find((x) => x.id === presetId);
    if (!found) return;
    setDotX(found.properties.xFormula);
    setDotY(found.properties.yFormula);
    setDotRadiusFormula(found.properties.radiusFormula ?? '');
    setDotOpacityFormula(found.properties.opacityFormula ?? '');
    setDotMixFormula(found.properties.mixFormula ?? '');
  };

  // The text default box (600 × 80) squeezes every layout flat. A NEW dot-field gets a centred
  // square; an edited layer keeps its own box.
  const chooseLayerType = (next: 'text' | 'shape' | 'math-shape' | 'dot-field') => {
    setLayerType(next);
    if (next === 'dot-field' && !isEditing && layerType !== 'dot-field') {
      const side = Math.round(Math.min(compositionWidth, compositionHeight) * 0.6);
      setWidth(side);
      setHeight(side);
      setPosX(Math.floor((compositionWidth - side) / 2));
      setPosY(Math.floor((compositionHeight - side) / 2));
      if (color === '#ffffff') setColor(DOT_FIELD_DEFAULT_COLOR);
    }
  };

  const applyMathShapePreset = (curveId: string) => {
    setMathPreset(curveId);
    const curve = kgCurves.find((c) => c.id === curveId)?.curve;
    if (!curve) return;
    setSamples(curve.samples);
    setTStart(curve.tStart);
    setTEnd(curve.tEnd);
    setXFormula(curve.xFormula);
    setYFormula(curve.yFormula);
    setClosePath(curve.closePath);
  };

  useEffect(() => {
    if (layerType !== 'math-shape' || kgCurves.length > 0) return;
    fetch(`${KG_BASE}/getknowgraph?id=${KG_CURVES_GRAPH}`)
      .then(r => r.json())
      .then(data => {
        const curves: KgCurveNode[] = (data.nodes ?? [])
          .filter((n: { metadata?: { curve?: { xFormula?: unknown; yFormula?: unknown } } }) =>
            typeof n.metadata?.curve?.xFormula === 'string' && typeof n.metadata?.curve?.yFormula === 'string')
          .map((n: { id: string; label: string; metadata: { curve: KgCurveNode['curve'] } }) => ({ id: n.id, label: n.label, curve: n.metadata.curve }))
          .sort((x: KgCurveNode, y: KgCurveNode) => (x.curve.order ?? 999) - (y.curve.order ?? 999));
        setKgCurves(curves);
        if (curves.length === 0) setKgCurvesError('No curves in the vemotion-curves graph.');
      })
      .catch(() => setKgCurvesError('Failed to load curves from graph.'));
  }, [layerType]);

  // Image assets
  const [albumName, setAlbumName] = useState(DEFAULT_ALBUM);
  const [albumImages, setAlbumImages] = useState<AlbumImage[]>([]);
  const [imagesLoading, setImagesLoading] = useState(false);
  const [imagesError, setImagesError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Multi-select state for the Images tab. Holds the `key` of each selected
  // album image. Only active in add mode (not the edit-mode "Replace image"
  // flow, which stays single-click).
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [inserting, setInserting] = useState(false);

  const toggleSelect = (key: string) => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Available albums (fetched from vegvisr-albums-worker). Lazily populated
  // the first time the Images tab is opened. The current `albumName` is
  // always rendered as an option even if it is not in the returned list,
  // so the select never silently defaults to a different album.
  const [availableAlbums, setAvailableAlbums] = useState<string[]>([]);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [albumsLoaded, setAlbumsLoaded] = useState(false);

  const fetchAlbumList = () => {
    const token = readStoredUser()?.emailVerificationToken;
    if (!token) return;
    setAlbumsLoading(true);
    fetch(`${ALBUMS_API}/photo-albums`, {
      headers: { 'X-API-Token': token },
    })
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data?.albums)) {
          // Schema says items can be `string` or `AlbumSummary`; we only need names.
          const names = data.albums
            .map((a: unknown) => (typeof a === 'string' ? a : (a as { name?: string })?.name))
            .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0);
          setAvailableAlbums(names);
        }
      })
      .catch(() => { /* leave list empty; the current album stays selectable */ })
      .finally(() => {
        setAlbumsLoading(false);
        setAlbumsLoaded(true);
      });
  };

  useEffect(() => {
    if (tab !== 'images') return;
    fetchAlbum(albumName);
    if (!albumsLoaded) fetchAlbumList();
  }, [tab]);

  const fetchAlbum = (name: string) => {
    const token = readStoredUser()?.emailVerificationToken;
    if (!token) { setImagesError('Not authenticated'); return; }
    setImagesLoading(true);
    setImagesError('');
    fetch(`${PHOTOS_API}/list-r2-images?album=${encodeURIComponent(name)}`, {
      headers: { 'X-API-Token': token },
    })
      .then(r => r.json())
      .then(data => setAlbumImages(data.images ?? []))
      .catch(() => setImagesError('Failed to load album.'))
      .finally(() => setImagesLoading(false));
  };

  const handleImagePick = (img: AlbumImage) => {
    // Replace mode: swap the source on the layer being edited and return to
    // the edit form. Position, size, fit, opacity and animation are untouched.
    if (isImgLayer && replacingImage) {
      setImgSrc(img.url);
      setImgName(img.displayName ?? img.name ?? img.key);
      setReplacingImage(false);
      return;
    }
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      // Clamp to canvas, preserve aspect ratio
      let w = el.naturalWidth || 400;
      let h = el.naturalHeight || 400;
      const scaleW = w > compositionWidth  ? compositionWidth  / w : 1;
      const scaleH = h > compositionHeight ? compositionHeight / h : 1;
      const scale  = Math.min(scaleW, scaleH);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
      const x = Math.round((compositionWidth  - w) / 2);
      const y = Math.round((compositionHeight - h) / 2);
      const layer: Layer = {
        id: generateId(),
        type: 'image',
        position: { x, y },
        size: { width: w, height: h },
        properties: { src: img.url, fit: 'cover', name: img.displayName ?? img.name ?? img.key },
      };
      onAdd(layer);
      onClose();
    };
    el.onerror = () => {
      // Fallback if image can't be measured — use half canvas
      const w = Math.round(compositionWidth / 2);
      const h = Math.round(compositionHeight / 2);
      const layer: Layer = {
        id: generateId(),
        type: 'image',
        position: { x: Math.round(w / 2), y: Math.round(h / 2) },
        size: { width: w, height: h },
        properties: { src: img.url, fit: 'cover', name: img.displayName ?? img.name ?? img.key },
      };
      onAdd(layer);
      onClose();
    };
    el.src = img.url;
  };

  // Measure an image's natural size off-DOM. Resolves to a half-canvas
  // fallback if the image can't be loaded, so a batch insert never stalls.
  const measureImage = (url: string): Promise<{ w: number; h: number }> =>
    new Promise(resolve => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve({ w: el.naturalWidth || 400, h: el.naturalHeight || 400 });
      el.onerror = () =>
        resolve({ w: Math.round(compositionWidth / 2), h: Math.round(compositionHeight / 2) });
      el.src = url;
    });

  // Insert every selected album image as its own image layer in one batch.
  // Each is clamped to the canvas (aspect preserved) and cascade-offset
  // ~40px down-right from the previous so they fan out instead of stacking.
  const handleInsertSelected = async () => {
    const picked = albumImages.filter(img => selectedKeys.has(img.key));
    if (picked.length === 0) return;
    setInserting(true);
    try {
      const sizes = await Promise.all(picked.map(img => measureImage(img.url)));
      const layers: Layer[] = picked.map((img, i) => {
        const scale = Math.min(
          sizes[i].w > compositionWidth ? compositionWidth / sizes[i].w : 1,
          sizes[i].h > compositionHeight ? compositionHeight / sizes[i].h : 1,
        );
        const w = Math.round(sizes[i].w * scale);
        const h = Math.round(sizes[i].h * scale);
        const off = i * 40;
        const x = Math.min(Math.max(0, Math.round((compositionWidth - w) / 2) + off), Math.max(0, compositionWidth - w));
        const y = Math.min(Math.max(0, Math.round((compositionHeight - h) / 2) + off), Math.max(0, compositionHeight - h));
        return {
          id: generateId(),
          type: 'image',
          position: { x, y },
          size: { width: w, height: h },
          properties: { src: img.url, fit: 'cover', name: img.displayName ?? img.name ?? img.key },
        };
      });
      if (onAddLayers) onAddLayers(layers);
      else layers.forEach((layer) => onAdd(layer));
      onClose();
    } finally {
      setInserting(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const token = readStoredUser()?.emailVerificationToken;
    const email = readStoredUser()?.email;
    if (!token || !email) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('album', albumName);
      fd.append('userEmail', email);
      const res = await fetch(`${PHOTOS_API}/upload`, {
        method: 'POST',
        headers: { 'X-API-Token': token },
        body: fd,
      });
      if (!res.ok) throw new Error('Upload failed');
      await fetchAlbum(albumName);
      // Refresh the album list — an upload to a previously-unknown album
      // (created from another surface) should show up here too.
      fetchAlbumList();
    } catch {
      setImagesError('Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Google Photos import — picked photos are copied into the selected album, then show
  // up in the grid below like any other album image.
  const [googleProgress, setGoogleProgress] = useState<GooglePhotosProgress | null>(null);
  const [googleUploading, setGoogleUploading] = useState('');
  const [googleNote, setGoogleNote] = useState('');
  const googleCancelledRef = useRef(false);
  useEffect(() => {
    googleCancelledRef.current = false;
    return () => { googleCancelledRef.current = true; };
  }, []);
  const googleBusy = googleProgress !== null || googleUploading !== '';

  const handleGooglePhotos = async () => {
    // Opened synchronously inside the click, before any await (popup blocker).
    const popup = openGooglePhotosWindow();
    if (!popup) {
      setImagesError('The browser blocked the Google window. Allow pop-ups for this site and try again.');
      return;
    }
    const album = albumName;
    setImagesError('');
    setGoogleNote('');
    try {
      const { files, skipped } = await pickFromGooglePhotos(
        popup, setGoogleProgress, () => googleCancelledRef.current,
      );
      setGoogleProgress(null);
      let stored = 0;
      const failed = [...skipped];
      for (const [index, file] of files.entries()) {
        setGoogleUploading(`Uploading ${index + 1} / ${files.length} to "${album}"...`);
        try {
          await uploadImageToAlbum(file, album);
          stored += 1;
        } catch (err) {
          failed.push(`${file.name}: ${err instanceof Error ? err.message : 'upload failed'}`);
        }
      }
      setGoogleNote(
        `Added ${stored} from Google Photos to "${album}".` +
        (failed.length ? ` Skipped ${failed.length}: ${failed.join('; ')}` : ''),
      );
      if (stored > 0) {
        fetchAlbum(album);
        fetchAlbumList();
      }
    } catch (err) {
      if (err instanceof GooglePhotosCancelled) return;
      setImagesError(err instanceof Error ? err.message : 'Google Photos import failed.');
    } finally {
      setGoogleProgress(null);
      setGoogleUploading('');
    }
  };

  // AI prompt
  const [prompt, setPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const handleSaveKgShape = () => {
    if (!editingLayer || !isKgShape) return;
    let motionScenes: MotionScene[] | undefined;
    try {
      motionScenes = parseMotionScenes(motionScenesJson);
      setMotionScenesError('');
    } catch (error) {
      setMotionScenesError(error instanceof Error ? error.message : 'Invalid motion scenes JSON.');
      return;
    }
    const animation = kgPreset === kgPresetInitial.current
      ? editingLayer.animation
      : buildAnimation(kgPreset, compositionDuration, compositionWidth, compositionHeight, kgWidth, kgHeight);
    onAdd({
      ...editingLayer,
      position: { x: kgPosX, y: kgPosY },
      size: { width: kgWidth, height: kgHeight },
      animation,
      properties: {
        ...editingLayer.properties,
        color: kgColor,
        opacity: opacityValue,
        rotation: layerRotation,
        ...(motionScenes ? { motionScenes } : { motionScenes: undefined }),
      },
    });
    onClose();
  };

  const handleSaveCard = () => {
    if (!editingLayer || !isKgCard) return;
    let motionScenes: MotionScene[] | undefined;
    try {
      motionScenes = parseMotionScenes(motionScenesJson);
      setMotionScenesError('');
    } catch (error) {
      setMotionScenesError(error instanceof Error ? error.message : 'Invalid motion scenes JSON.');
      return;
    }
    const animation = cardPreset === cardPresetInitial.current
      ? editingLayer.animation
      : buildAnimation(cardPreset, compositionDuration, compositionWidth, compositionHeight, cardWidth, cardHeight);
    onAdd({
      ...editingLayer,
      position: { x: cardPosX, y: cardPosY },
      size: { width: cardWidth, height: cardHeight },
      animation,
      properties: {
        ...editingLayer.properties,
        title: cardTitle,
        body: cardBody,
        ...(cardFontFamily ? { fontFamily: cardFontFamily } : {}),
        opacity: opacityValue,
        ...(motionScenes ? { motionScenes } : { motionScenes: undefined }),
      },
    });
    onClose();
  };

  const handleAdd = () => {
    let motionScenes: MotionScene[] | undefined;
    try {
      motionScenes = parseMotionScenes(motionScenesJson);
      setMotionScenesError('');
    } catch (error) {
      setMotionScenesError(error instanceof Error ? error.message : 'Invalid motion scenes JSON.');
      return;
    }
    const animation = layerType === 'math-shape'
      ? (drawOverTime
          ? {
              property: 'drawProgress',
              keyframes: [
                { time: drawStartTime, value: 0 },
                { time: drawEndTime, value: 1 },
              ],
            }
          : undefined)
      : buildAnimation(preset, compositionDuration, compositionWidth, compositionHeight, width, height);

    // Editing keeps every property this form does not manage (lineHeight, shadow, fontWeight,
    // borderRadius, strokeColor, letterSpacing written by an agent, …). Rebuilding from the form
    // fields alone silently dropped them on the first edit (found 2026-10-19). Keys the form DOES
    // manage are removed first, so clearing one in the form still clears it on the layer.
    const kept = (managed: string[]): Record<string, unknown> => {
      if (!isEditing) return {};
      const props = (editingLayer.properties || {}) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(props).filter(([k]) => !managed.includes(k)));
    };

    // The same holds for the layer itself: an edit starts from the stored layer, so `animations[]`
    // (stacked animations — the form edits only the single `animation`), `name`, `groupId`,
    // `visible` and every other field survive. Rebuilding the layer dropped them (found 2026-10-19).
    const animationEdited = !isEditing || layerType !== editingLayer.type
      || JSON.stringify([preset, drawOverTime, drawStartTime, drawEndTime]) !== animInitial.current;

    const layer: Layer = {
      ...(isEditing ? editingLayer : {}),
      id: isEditing ? editingLayer.id : generateId(),
      type: layerType,
      position: { x: posX, y: posY },
      size: { width, height },
      startTime: isEditing ? editingLayer.startTime : undefined,
      layerDuration: isEditing ? editingLayer.layerDuration : undefined,
      animation: animationEdited ? animation : editingLayer.animation,
      properties: layerType === 'text'
        ? {
            // fontWeight has no field here: a new layer gets '600', an edited one keeps its own.
            ...(isEditing ? {} : { fontWeight: '600' }),
            ...kept(['text', 'fontSize', 'color', 'align', 'opacity', 'rotation', 'fontFamily', 'motionScenes', 'fillMode', 'fillSource', 'letterSpacing']),
            text,
            fontSize,
            color,
            align,
            opacity: opacityValue,
            rotation: layerRotation,
            ...(fontFamily ? { fontFamily } : {}),
            ...(letterSpacing ? { letterSpacing } : {}),
            ...(motionScenes ? { motionScenes } : {}),
            ...(fillMode === 'image' && fillSource.trim()
              ? { fillMode: 'image', fillSource: fillSource.trim() }
              : {}),
          }
        : layerType === 'shape'
          ? {
              ...kept(['shape', 'color', 'opacity', 'rotation', 'motionScenes']),
              shape, color, opacity: opacityValue, rotation: layerRotation, ...(motionScenes ? { motionScenes } : {}),
            }
          : layerType === 'dot-field'
            ? {
                ...kept(['count', 'radius', 'xFormula', 'yFormula', 'radiusFormula', 'opacityFormula', 'color', 'color2', 'mixFormula', 'm', 'seed', 'opacity', 'motionScenes']),
                count: Math.max(1, Math.min(DOT_FIELD_MAX_COUNT, Math.round(dotCount) || DOT_FIELD_DEFAULT_COUNT)),
                radius: dotRadius,
                xFormula: dotX,
                yFormula: dotY,
                ...(dotRadiusFormula.trim() ? { radiusFormula: dotRadiusFormula.trim() } : {}),
                ...(dotOpacityFormula.trim() ? { opacityFormula: dotOpacityFormula.trim() } : {}),
                color,
                ...(dotColor2.trim() ? { color2: dotColor2.trim() } : {}),
                ...(dotMixFormula.trim() ? { mixFormula: dotMixFormula.trim() } : {}),
                m: dotM,
                seed: dotSeed,
                opacity: opacityValue,
                ...(motionScenes ? { motionScenes } : {}),
              }
          : {
              ...kept(['mathKind', 'stroke', 'strokeWidth', 'fill', 'samples', 'tStart', 'tEnd', 'xFormula', 'yFormula', 'closePath', 'opacity', 'motionScenes']),
              mathKind,
              stroke: color,
              strokeWidth,
              fill: fillColor || null,
              samples,
              tStart,
              tEnd,
              xFormula,
              yFormula,
              closePath,
              opacity: opacityValue,
              ...(motionScenes ? { motionScenes } : {}),
            },
    };

    onAdd(layer);
    onClose();
  };

  const handleAiGenerate = async () => {
    if (!prompt.trim()) return;
    setAiLoading(true);
    setAiError('');

    try {
      const res = await fetch('/api/video/generate-layer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          compositionWidth,
          compositionHeight,
          compositionDuration,
        }),
      });

      if (!res.ok) throw new Error('AI generation failed');

      const data = await res.json();
      onAdd({ ...data.layer, id: generateId() });
      onClose();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate layer');
    } finally {
      setAiLoading(false);
    }
  };

  // Inline "Set scale" block — rendered after W/H in image/kg-shape/generic edit forms.
  // `refPx` is the layer's current width in canvas pixels.
  const makeSetScaleBlock = (refPx: number) => (
    <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2 bg-slate-100/50 dark:bg-slate-800/50">
      <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Set composition scale</div>
      <div className="text-xs text-slate-500">
        Layer width: <span className="text-slate-700 dark:text-slate-300 font-mono">{Math.round(refPx)} px</span>
        {compositionScale ? <span className="text-emerald-400 ml-2">= {Math.round(refPx * compositionScale)} mm</span> : null}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{Math.round(refPx)} px =</span>
        <input
          type="number"
          value={scaleRefMm}
          onChange={e => setScaleRefMm(e.target.value)}
          placeholder="real mm"
          className="w-24 bg-slate-200 dark:bg-slate-700 border border-slate-600 text-slate-900 dark:text-white rounded px-2 py-1 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-sky-500"
        />
        <span className="text-xs text-slate-500 dark:text-slate-400">mm</span>
        <button
          type="button"
          onClick={() => {
            const mm = parseFloat(scaleRefMm);
            if (mm > 0 && refPx > 0) { onSetCompositionScale?.(mm / refPx); setScaleRefMm(''); }
          }}
          className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white rounded text-xs font-medium disabled:opacity-40"
          disabled={!(parseFloat(scaleRefMm) > 0)}
        >
          Set scale
        </button>
      </div>
    </div>
  );

  const motionScenesField = (
    <div className="space-y-2">
      <label className="text-xs text-slate-500 dark:text-slate-400 block">Advanced motion scenes (JSON)</label>
      <textarea
        value={motionScenesJson}
        onChange={(e) => setMotionScenesJson(e.target.value)}
        rows={6}
        placeholder={`[\n  {\n    "start": 0,\n    "end": 2.5,\n    "xFormula": "x0 + cos(t*2)*120",\n    "yFormula": "y0 + sin(t*2)*60"\n  }\n]`}
        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500 resize-y"
      />
      <p className="text-xs text-slate-500">
        Uses absolute coordinates. Available vars: <code>t</code>, <code>p</code>, <code>x0</code>, <code>y0</code>, <code>w</code>, <code>h</code>, <code>sin</code>, <code>cos</code>, <code>pi</code>.
      </p>
      {motionScenesError && <p className="text-xs text-red-400">{motionScenesError}</p>}
    </div>
  );

  const opacityField = (
    <div className="space-y-2">
      <label className="text-xs text-slate-500 dark:text-slate-400 block">Opacity</label>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={opacityValue}
          onChange={(e) => setOpacityValue(parseFloat(e.target.value))}
          className="flex-1 accent-sky-500"
        />
        <input
          type="number"
          min="0"
          max="1"
          step="0.01"
          value={opacityValue}
          onChange={(e) => {
            const next = parseFloat(e.target.value);
            if (Number.isFinite(next)) setOpacityValue(Math.max(0, Math.min(1, next)));
          }}
          className="w-24 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
      </div>
    </div>
  );

  // Multi-image selection is available in add mode only. The edit-mode
  // "Replace image" flow keeps single-click-to-swap.
  const multiImageSelect = !(isImgLayer && replacingImage);
  const allImagesSelected = albumImages.length > 0 && albumImages.every(img => selectedKeys.has(img.key));
  const toggleSelectAll = () =>
    setSelectedKeys(allImagesSelected ? new Set() : new Set(albumImages.map(img => img.key)));

  // Pick a stock photo (Unsplash/Pexels) → copy it into the VEmotion album
  // (CORS-safe for MP4/PNG export, re-usable) → add as an image layer.
  const [stockInserting, setStockInserting] = useState(false);
  const [pickedStockUrl, setPickedStockUrl] = useState('');
  const handleStockImagePick = async (image: StockImage) => {
    setStockInserting(true);
    setPickedStockUrl(image.url);
    try {
      void trackUnsplashDownload(image.download_location); // best-effort compliance
      const albumUrl = await importImageUrlToAlbum(image.url);
      handleImagePick({
        url: albumUrl,
        key: albumUrl,
        displayName: image.photographer ? `stock — ${image.photographer}` : 'stock image',
      });
    } catch {
      /* leave the picker open on failure */
    } finally {
      setStockInserting(false);
    }
  };

  // Album picker + upload + image grid. Shared by the Add-layer Images tab and
  // the edit-mode "Replace image" flow. `handleImagePick` branches on
  // `replacingImage` to decide whether to add a new layer or swap the source.
  const imagePicker = (
    <>
      {/* Generate an image with AI (gpt-image-2) and add it as an image layer */}
      <AiImagePrompt onResult={(albumUrl) => handleImagePick({ url: albumUrl, key: albumUrl, displayName: 'AI image' })} />

      {/* Search stock photos (Unsplash / Pexels) and add one as an image layer */}
      <StockImagePicker onPick={handleStockImagePick} pickedUrl={pickedStockUrl} busy={stockInserting} />

      <div className="flex gap-2">
        <div className="relative flex-1">
          <select
            value={albumName}
            onChange={e => {
              const next = e.target.value;
              setAlbumName(next);
              setSelectedKeys(new Set());
              fetchAlbum(next);
            }}
            disabled={albumsLoading}
            className="w-full appearance-none bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-60"
          >
            {/* Always keep the current album selectable, even if the
                list fetch failed or it has not loaded yet. */}
            {!availableAlbums.includes(albumName) && (
              <option value={albumName}>{albumName}</option>
            )}
            {availableAlbums.map(name => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-slate-500 dark:text-slate-400">
            {albumsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1 px-3 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-900 dark:text-white rounded-lg text-sm transition"
          title={`Upload an image to album "${albumName}"`}
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          Upload
        </button>
        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleUpload} />
        <button
          onClick={handleGooglePhotos}
          disabled={googleBusy}
          className="flex items-center gap-1 px-3 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-900 dark:text-white rounded-lg text-sm transition whitespace-nowrap"
          title={`Pick photos in Google Photos and copy them into album "${albumName}"`}
        >
          {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
          Google Photos
        </button>
      </div>

      {googleBusy && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {googleUploading
            || (googleProgress?.phase === 'connecting' && 'Sign in to Google in the window that opened.')
            || (googleProgress?.phase === 'choosing' && 'Choose your photos in the Google Photos window, then press Done there.')
            || (googleProgress?.phase === 'downloading' && `Fetching from Google Photos... ${googleProgress.done ?? 0} / ${googleProgress.total ?? 0}`)
            || 'Opening Google Photos...'}
          {googleProgress?.phase === 'choosing' && googleProgress.pickerUri && (
            <>
              {' '}Window did not open?{' '}
              <a href={googleProgress.pickerUri} target="_blank" rel="noopener noreferrer" className="text-sky-400 underline">
                Open the Google Photos picker
              </a>
            </>
          )}
        </p>
      )}
      {googleNote && <p className="text-xs text-slate-500 dark:text-slate-400">{googleNote}</p>}

      {imagesLoading && <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-slate-500 dark:text-slate-400" /></div>}
      {imagesError && <p className="text-red-400 text-sm">{imagesError}</p>}

      {/* Selection toolbar — add mode only. In replace mode the grid is a
          single-click source swap, so no multi-select affordances are shown. */}
      {multiImageSelect && albumImages.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={toggleSelectAll}
            className="text-xs text-sky-400 hover:text-sky-300 transition"
          >
            {allImagesSelected ? 'Clear selection' : 'Select all'}
          </button>
          <span className="text-xs text-slate-500">
            {selectedKeys.size > 0 ? `${selectedKeys.size} selected` : 'Click images to select'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3 max-h-80 overflow-y-auto">
        {albumImages.map(img => {
          const selected = selectedKeys.has(img.key);
          return (
          <button
            key={img.key}
            onClick={() => (multiImageSelect ? toggleSelect(img.key) : handleImagePick(img))}
            className={`relative flex flex-col items-center gap-1 p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border rounded-xl transition group ${
              selected ? 'border-sky-500 ring-2 ring-sky-500/50' : 'border-slate-200 dark:border-slate-700 hover:border-sky-500'
            }`}
          >
            {multiImageSelect && (
              <span
                className={`absolute top-1.5 left-1.5 z-10 w-5 h-5 rounded-md flex items-center justify-center border transition ${
                  selected ? 'bg-sky-500 border-sky-500 text-slate-900 dark:text-white' : 'bg-white/70 dark:bg-slate-900/70 border-slate-500 text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </span>
            )}
            <div className="w-full aspect-square bg-white dark:bg-slate-900 rounded-lg overflow-hidden flex items-center justify-center">
              <img
                src={img.url}
                alt={img.displayName ?? img.key}
                className="w-full h-full object-contain"
                loading="lazy"
              />
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white truncate w-full text-center">
              {img.displayName ?? img.name ?? img.key}
            </span>
            {img.tags && img.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 justify-center">
                {img.tags.slice(0, 3).map(tag => (
                  <span key={tag} className="text-xs bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded-full">{tag}</span>
                ))}
              </div>
            )}
          </button>
          );
        })}
      </div>

      {/* Insert action — add mode only, shown once at least one is selected. */}
      {multiImageSelect && selectedKeys.size > 0 && (
        <button
          onClick={handleInsertSelected}
          disabled={inserting}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-slate-900 dark:text-white font-medium rounded-lg text-sm transition"
        >
          {inserting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
          {`Insert ${selectedKeys.size} image${selectedKeys.size === 1 ? '' : 's'}`}
        </button>
      )}
    </>
  );

  return createPortal(
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl max-h-[90vh] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{isEditing ? `Edit layer — ${editingLayer.id}` : 'Add Layer'}</h2>
          <button onClick={onClose} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs — hidden when editing an existing layer */}
        {!isEditing && (
          <div className="flex border-b border-slate-200 dark:border-slate-800 shrink-0">
            <button
              onClick={() => setTab('manual')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'manual' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Manual
            </button>
            <button
              onClick={() => setTab('shapes')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'shapes' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Shapes
            </button>
            <button
              onClick={() => setTab('cards')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'cards' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Cards
            </button>
            <button
              onClick={() => setTab('images')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'images' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Images
            </button>
            <button
              onClick={() => setTab('animations')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'animations' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Animations
            </button>
            <button
              onClick={() => setTab('audio')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'audio' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Audio
            </button>
            <button
              onClick={() => setTab('video')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'video' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Video
            </button>
            <button
              onClick={() => setTab('knitting')}
              className={`flex-1 py-3 text-sm font-medium transition ${tab === 'knitting' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Pixel Grid
            </button>
            <button
              onClick={() => setTab('ai')}
              className={`flex-1 py-3 text-sm font-medium transition flex items-center justify-center gap-1 ${tab === 'ai' ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
            >
              <Sparkles className="w-4 h-4" /> AI
            </button>
          </div>
        )}

        <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
          {isVideoLayer ? (
            <VideoLayerForm
              compositionWidth={compositionWidth}
              compositionHeight={compositionHeight}
              compositionDuration={compositionDuration}
              editingLayer={editingLayer}
              onAdd={(layer, opts) => { onAdd(layer, opts); onClose(); }}
            />
          ) : isImgLayer ? (
            replacingImage ? (
            <>
              {/* Replace-image picker — same album/upload UI as the Images tab */}
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-slate-900 dark:text-white">Choose a replacement image</h3>
                <button
                  onClick={() => setReplacingImage(false)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition px-2 py-1"
                >
                  Cancel
                </button>
              </div>
              {imagePicker}
            </>
            ) : (
            <>
              {/* Image preview */}
              <div className="flex justify-center py-2">
                <div className="w-40 h-28 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden flex items-center justify-center border border-slate-200 dark:border-slate-700">
                  <img
                    src={imgSrc}
                    alt=""
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500 text-center truncate">{imgSrc}</p>

              {/* Replace image */}
              <button
                onClick={() => {
                  setReplacingImage(true);
                  fetchAlbum(albumName);
                  if (!albumsLoaded) fetchAlbumList();
                }}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg text-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              >
                <ImageIcon className="w-4 h-4" /> Replace image
              </button>

              {/* Fit mode */}
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Fit</label>
                <div className="flex gap-2">
                  {(['cover', 'contain', 'fill'] as const).map(f => (
                    <button key={f} onClick={() => setImgFit(f)}
                      className={`flex-1 py-2 rounded-lg text-sm capitalize transition ${imgFit === f ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}>
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {/* Border — width 0 = none. Black/White presets + colour wheel. */}
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Border</label>
                <div className="flex gap-2 mb-2">
                  <button
                    onClick={() => setImgBorderWidth(0)}
                    className={`flex-1 py-2 rounded-lg text-sm transition ${imgBorderWidth === 0 ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
                  >
                    None
                  </button>
                  <button
                    onClick={() => { setImgBorderColor('#000000'); setImgBorderWidth(w => (w > 0 ? w : 2)); }}
                    className={`flex-1 py-2 rounded-lg text-sm transition ${imgBorderWidth > 0 && imgBorderColor.toLowerCase() === '#000000' ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
                  >
                    Black
                  </button>
                  <button
                    onClick={() => { setImgBorderColor('#ffffff'); setImgBorderWidth(w => (w > 0 ? w : 2)); }}
                    className={`flex-1 py-2 rounded-lg text-sm transition ${imgBorderWidth > 0 && imgBorderColor.toLowerCase() === '#ffffff' ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
                  >
                    White
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Color (wheel)</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={imgBorderColor}
                        onChange={e => { setImgBorderColor(e.target.value); setImgBorderWidth(w => (w > 0 ? w : 2)); }}
                        className="w-10 h-10 rounded cursor-pointer border border-slate-600 bg-transparent"
                      />
                      <input
                        value={imgBorderColor}
                        onChange={e => setImgBorderColor(e.target.value)}
                        className="flex-1 min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Width (px)</label>
                    <input
                      type="number"
                      min={0}
                      value={imgBorderWidth}
                      onChange={e => setImgBorderWidth(Math.max(0, parseInt(e.target.value) || 0))}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">0 = no border · default 2px. Drawn around the image rectangle.</p>
              </div>

              {opacityField}

              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Rotation (°)</label>
                <input type="number" value={layerRotation} step={1}
                  onChange={e => setLayerRotation(Number(e.target.value))}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
              </div>

              {/* Mask feather (Slice 5, control C — number field). Only shown
                  when this image already has a clip mask. 0 = hard edge. */}
              {editMask && (
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Mask feather (soft edge, px)</label>
                  <input
                    type="number"
                    min={0}
                    value={maskFeather}
                    onChange={e => setMaskFeather(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">0 = hard edge · higher = softer. Same value as the canvas Feather slider.</p>
                  <label className="flex items-center gap-2 mt-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={maskInvert}
                      onChange={e => setMaskInvert(e.target.checked)}
                      className="accent-sky-500"
                    />
                    Invert (clip outside the outline — cut a hole)
                  </label>
                </div>
              )}

              {/* Position & size */}
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position X</label>
                  <input type="number" value={imgPosX} onChange={e => setImgPosX(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position Y</label>
                  <input type="number" value={imgPosY} onChange={e => setImgPosY(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs text-slate-500 dark:text-slate-400">Width{compositionScale ? <span className="text-emerald-400 ml-1">({Math.round(imgWidth * compositionScale)} mm)</span> : ''}</label>
                    <button
                      type="button"
                      onClick={() => setLockAspect(v => !v)}
                      title={lockAspect ? 'Aspect ratio locked — width & height scale together. Click to unlock.' : 'Aspect ratio unlocked — width & height resize independently. Click to lock.'}
                      className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded transition ${lockAspect ? 'text-sky-400 hover:text-sky-300' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                    >
                      {lockAspect ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                      {lockAspect ? 'Linked' : 'Free'}
                    </button>
                  </div>
                  <input type="number" value={imgWidth} onChange={e => setWidthLinked(e.target.value)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Height{compositionScale ? <span className="text-emerald-400 ml-1">({Math.round(imgHeight * compositionScale)} mm)</span> : ''}</label>
                  <input type="number" value={imgHeight} onChange={e => setHeightLinked(e.target.value)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
              </div>

              {makeSetScaleBlock(imgWidth)}

              {/* Animation */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-slate-500 dark:text-slate-400">Animation</label>
                </div>

                <div className="grid grid-cols-3 gap-2 mb-3">
                  {([
                    { value: 'none',        label: 'None' },
                    { value: 'fade-in',     label: 'Fade In' },
                    { value: 'fade-out',    label: 'Fade Out' },
                    { value: 'fade-in-out', label: 'Fade In/Out' },
                    { value: 'slide',       label: 'Slide' },
                    { value: 'bounce',      label: 'Bounce' },
                  ] as { value: ImgAnimType; label: string }[]).map(opt => (
                    <button key={opt.value} onClick={() => setImgAnimType(opt.value)}
                      className={`py-2 rounded-lg text-sm transition ${imgAnimType === opt.value ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                {imgAnimType !== 'none' && (
                  <div className="space-y-3">
                    {imgAnimType === 'slide' && (
                      <div className="grid grid-cols-2 gap-3">
                        <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Start X</label>
                          <input type="number" value={animStartX} onChange={e => setAnimStartX(parseInt(e.target.value))}
                            className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                        <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Start Y</label>
                          <input type="number" value={animStartY} onChange={e => setAnimStartY(parseInt(e.target.value))}
                            className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                        <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">End X</label>
                          <input type="number" value={animEndX} onChange={e => setAnimEndX(parseInt(e.target.value))}
                            className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                        <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">End Y</label>
                          <input type="number" value={animEndY} onChange={e => setAnimEndY(parseInt(e.target.value))}
                            className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Start time (s)</label>
                        <input type="number" step="0.1" min="0" value={animStartTime} onChange={e => setAnimStartTime(parseFloat(e.target.value))}
                          className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                      <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">End time (s)</label>
                        <input type="number" step="0.1" min="0" value={animEndTime} onChange={e => setAnimEndTime(parseFloat(e.target.value))}
                          className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                    </div>
                    {imgAnimType === 'slide' && (
                      <p className="text-xs text-slate-500">Canvas: {compositionWidth} × {compositionHeight}. Use negative values to start off-screen.</p>
                    )}
                  </div>
                )}
              </div>

              {motionScenesField}

              <button onClick={handleSaveImage}
                className="w-full bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white font-semibold rounded-lg py-3 transition">
                Save Changes
              </button>
            </>
            )
          ) : isKgCard ? (
            <>
              <div className="flex justify-center py-2">
                <div className="rounded-xl px-4 py-3 text-center w-48"
                  style={{ backgroundColor: (editingLayer.properties.backgroundColor as string) ?? '#1e293b' }}>
                  <p className="font-bold text-sm truncate" style={{ color: (editingLayer.properties.titleColor as string) ?? '#fff' }}>{cardTitle || 'Title'}</p>
                  <p className="text-xs mt-1 opacity-80 line-clamp-2" style={{ color: (editingLayer.properties.bodyColor as string) ?? '#cbd5e1' }}>{cardBody || 'Body text'}</p>
                </div>
              </div>
              <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Title</label>
                <input value={cardTitle} onChange={e => setCardTitle(e.target.value)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
              <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Body</label>
                <textarea value={cardBody} onChange={e => setCardBody(e.target.value)} rows={3}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position X</label>
                  <input type="number" value={cardPosX} onChange={e => setCardPosX(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position Y</label>
                  <input type="number" value={cardPosY} onChange={e => setCardPosY(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Width</label>
                  <input type="number" value={cardWidth} onChange={e => setCardWidth(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Height</label>
                  <input type="number" value={cardHeight} onChange={e => setCardHeight(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
              </div>
              <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Animation</label>
                <select value={cardPreset} onChange={e => setCardPreset(e.target.value as AnimationPreset)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                  {PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>
              <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Font override</label>
                <select value={cardFontFamily} onChange={e => setCardFontFamily(e.target.value)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                  style={{ fontFamily: cardFontFamily || undefined }}>
                  {FONT_OPTIONS.map(f => (
                    <option key={f.value} value={f.value} style={{ fontFamily: f.value || undefined }}>{f.label}</option>
                  ))}
                </select>
              </div>
              {opacityField}
              {motionScenesField}
              <button onClick={handleSaveCard}
                className="w-full bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white font-semibold rounded-lg py-3 transition">
                Save Changes
              </button>
            </>
          ) : isKgShape ? (
            <>
              <div className="flex justify-center py-2">
                <svg viewBox={(editingLayer.properties.viewBox as string) ?? '0 0 24 24'} className="w-16 h-16">
                  <path d={editingLayer.properties.svgPath as string} fill={kgColor} />
                </svg>
              </div>
              <label className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">Color</span>
                <div className="flex items-center gap-2">
                  <input type="color" value={kgColor} onChange={e => setKgColor(e.target.value)}
                    className="w-10 h-10 rounded cursor-pointer border border-slate-600 bg-transparent" />
                  <input value={kgColor} onChange={e => setKgColor(e.target.value)}
                    className="w-28 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position X</label>
                  <input type="number" value={kgPosX} onChange={e => setKgPosX(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position Y</label>
                  <input type="number" value={kgPosY} onChange={e => setKgPosY(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Width{compositionScale ? <span className="text-emerald-400 ml-1">({Math.round(kgWidth * compositionScale)} mm)</span> : ''}</label>
                  <input type="number" value={kgWidth} onChange={e => setKgWidth(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
                <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Height{compositionScale ? <span className="text-emerald-400 ml-1">({Math.round(kgHeight * compositionScale)} mm)</span> : ''}</label>
                  <input type="number" value={kgHeight} onChange={e => setKgHeight(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
              </div>

              {makeSetScaleBlock(kgWidth)}

              <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Animation</label>
                <select value={kgPreset} onChange={e => setKgPreset(e.target.value as AnimationPreset)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                  {PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>
              {opacityField}
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Rotation (°)</label>
                <input type="number" value={layerRotation} step={1}
                  onChange={e => setLayerRotation(Number(e.target.value))}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
              </div>
              {motionScenesField}
              <button onClick={handleSaveKgShape}
                className="w-full bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white font-semibold rounded-lg py-3 transition">
                Save Changes
              </button>
            </>
          ) : isPixelGrid ? (
            <PixelGridEditForm
              editingLayer={editingLayer!}
              compositionDuration={compositionDuration}
              onAdd={(layer, opts) => { onAdd(layer, opts); onClose(); }}
            />
          ) : isScrambleEdit ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Word scramble — the word decodes from a jumble of its own letters.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Word</label>
                <input
                  type="text"
                  value={text}
                  autoFocus
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveScramble(); }}
                  placeholder="REVEAL"
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Font size</label>
                  <input
                    type="number"
                    value={fontSize}
                    min={8}
                    onChange={(e) => setFontSize(Number(e.target.value) || fontSize)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Colour</label>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-[38px] w-14 rounded-lg cursor-pointer bg-transparent border border-slate-300 dark:border-slate-700 p-0.5"
                  />
                </div>
              </div>
              <button
                onClick={handleSaveScramble}
                className="w-full bg-sky-600 hover:bg-sky-500 text-white rounded-lg px-4 py-2.5 text-sm font-medium transition"
              >
                Save
              </button>
            </div>
          ) : isGenericEdit ? (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Editing a <span className="text-sky-400">{editingLayer?.type}</span> layer. Common settings below;
                edit type-specific properties via the JSON editor.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">X</label>
                  <input type="number" value={posX} onChange={e => setPosX(Number(e.target.value) || 0)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Y</label>
                  <input type="number" value={posY} onChange={e => setPosY(Number(e.target.value) || 0)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">
                    Width{compositionScale ? <span className="text-emerald-400 ml-1">({Math.round(width * compositionScale)} mm)</span> : ''}
                  </label>
                  <input type="number" value={width} onChange={e => setWidth(Number(e.target.value) || 0)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">
                    Height{compositionScale ? <span className="text-emerald-400 ml-1">({Math.round(height * compositionScale)} mm)</span> : ''}
                  </label>
                  <input type="number" value={height} onChange={e => setHeight(Number(e.target.value) || 0)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>

                {makeSetScaleBlock(width)}

                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Start (s)</label>
                  <input type="number" min={0} step={0.1} value={genStart} onChange={e => setGenStart(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Duration (s)</label>
                  <input type="number" min={0.1} step={0.1} value={genDuration} onChange={e => setGenDuration(Math.max(0.1, Number(e.target.value) || 0.1))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Opacity ({opacityValue.toFixed(2)})</label>
                <input type="range" min={0} max={1} step={0.01} value={opacityValue}
                  onChange={e => setOpacityValue(Number(e.target.value))} className="w-full" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Rotation (°)</label>
                <input type="number" value={layerRotation} step={1}
                  onChange={e => setLayerRotation(Number(e.target.value))}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
              </div>

              {/* Measurements calibration — path layers only */}
              {editingLayer?.type === 'path' && (
                <div className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">Measurements</p>
                    <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={pathShowLabels}
                        onChange={e => setPathShowLabels(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Show A/B/C labels
                    </label>
                  </div>
                  {pathAnchors.length >= 2 ? (
                    <>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {pathAnchors.slice(0, -1).map((_a, i) => {
                          const a = pathAnchors[i];
                          const b = pathAnchors[i + 1];
                          const pxLen = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
                          const activeMmPerPx = pathMeasurements?.mmPerPx ?? compositionScale ?? null;
                          const mmLen = activeMmPerPx ? Math.round(pxLen * activeMmPerPx) : null;
                          return (
                            <div key={i} className="flex items-center gap-2 text-xs">
                              <span className="text-amber-400 font-bold w-10 flex-shrink-0">
                                {String.fromCharCode(65 + i)}→{String.fromCharCode(66 + i)}
                              </span>
                              <span className="text-slate-700 dark:text-slate-300">{pxLen} px</span>
                              {mmLen !== null && (
                                <span className="text-emerald-400 ml-1">= {mmLen} mm</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Ref segment</label>
                          <select value={refSegIdx} onChange={e => setRefSegIdx(Number(e.target.value))}
                            className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                            {pathAnchors.slice(0, -1).map((_, i) => (
                              <option key={i} value={i}>
                                {String.fromCharCode(65 + i)}→{String.fromCharCode(66 + i)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex-1">
                          <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Real length (mm)</label>
                          <input type="number" value={refLengthMmStr}
                            onChange={e => setRefLengthMmStr(e.target.value)}
                            placeholder="e.g. 1400"
                            className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                        </div>
                        <button onClick={applyCalibration}
                          className="px-3 py-2 bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white text-xs rounded-lg flex-shrink-0">
                          Set scale
                        </button>
                      </div>
                      {pathMeasurements && (
                        <p className="text-xs text-emerald-400">
                          Layer scale: 1 px = {pathMeasurements.mmPerPx.toFixed(3)} mm
                          {' · '}1 cm = {Math.round(10 / pathMeasurements.mmPerPx)} px
                        </p>
                      )}
                      {compositionScale && compositionScale > 0 && (
                        <p className="text-xs text-sky-400">
                          Composition scale: 1 px = {compositionScale.toFixed(3)} mm
                          {pathMeasurements ? '' : ' (set from another layer)'}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">Draw at least 2 anchors to calibrate.</p>
                  )}
                </div>
              )}

              <button onClick={handleSaveGeneric}
                className="w-full bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white font-semibold rounded-lg py-3 transition">
                Save Changes
              </button>
            </>
          ) : tab === 'shapes' ? (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">Pick a shape from the <span className="text-sky-400">vemotion-shapes</span> graph. It will be snapshotted into your composition.</p>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Animation</label>
                <select value={shapePreset} onChange={e => setShapePreset(e.target.value as AnimationPreset)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                  {PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>
              {kgLoading && <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-slate-500 dark:text-slate-400" /></div>}
              {kgError && <p className="text-red-400 text-sm">{kgError}</p>}
              <div className="grid grid-cols-3 gap-3">
                {kgShapes.map(shape => (
                  <button
                    key={shape.id}
                    className="flex flex-col items-center gap-2 p-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 hover:border-sky-500 rounded-xl transition group"
                    onClick={() => {
                      const viewBox = shape.metadata?.viewBox ?? '0 0 24 24';
                      const animation = buildAnimation(shapePreset, compositionDuration, compositionWidth, compositionHeight, 200, 200);
                      const layer: Layer = {
                        id: generateId(),
                        type: 'kg-shape',
                        position: { x: Math.floor((compositionWidth - 200) / 2), y: Math.floor((compositionHeight - 200) / 2) },
                        size: { width: 200, height: 200 },
                        animation,
                        properties: {
                          svgPath: shape.info,
                          viewBox,
                          color: shape.color,
                          filled: true,
                          kgNodeId: shape.id,
                          kgGraphId: KG_SHAPES_GRAPH,
                        },
                      };
                      onAdd(layer);
                      onClose();
                    }}
                  >
                    <svg viewBox={shape.metadata?.viewBox ?? '0 0 24 24'} className="w-10 h-10" fill="none" stroke={shape.color} strokeWidth="1.5">
                      <path d={shape.info} fill={shape.color} stroke="none" />
                    </svg>
                    <span className="text-xs text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white truncate w-full text-center">{shape.label}</span>
                  </button>
                ))}
              </div>
            </>
          ) : tab === 'cards' ? (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">Pick a card template from the <span className="text-sky-400">vemotion-cards</span> graph. Title and body text are editable after adding.</p>
              <div><label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Animation</label>
                <select value={cardPickPreset} onChange={e => setCardPickPreset(e.target.value as AnimationPreset)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                  {PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>
              {kgLoading && <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-slate-500 dark:text-slate-400" /></div>}
              {kgError && <p className="text-red-400 text-sm">{kgError}</p>}
              <div className="grid grid-cols-2 gap-3">
                {kgCards.map(card => {
                  const bg = card.metadata?.backgroundColor ?? '#1e293b';
                  const tc = card.metadata?.titleColor ?? '#ffffff';
                  const bc = card.metadata?.bodyColor ?? '#94a3b8';
                  const dw = card.metadata?.defaultWidth ?? 470;
                  const dh = card.metadata?.defaultHeight ?? 250;
                  return (
                    <button
                      key={card.id}
                      className="flex flex-col items-start gap-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-500 transition group"
                      style={{ backgroundColor: bg }}
                      onClick={() => {
                        const animation = buildAnimation(cardPickPreset, compositionDuration, compositionWidth, compositionHeight, dw, dh);
                        const layer: Layer = {
                          id: generateId(),
                          type: 'card',
                          position: { x: Math.floor((compositionWidth - dw) / 2), y: Math.floor((compositionHeight - dh) / 2) },
                          size: { width: dw, height: dh },
                          animation,
                          properties: {
                            ...card.metadata,
                            title: 'Card Title',
                            body: 'Edit this text to describe your content here.',
                            kgNodeId: card.id,
                            kgGraphId: KG_CARDS_GRAPH,
                          },
                        };
                        onAdd(layer);
                        onClose();
                      }}
                    >
                      <p className="text-sm font-bold truncate w-full" style={{ color: tc }}>{card.label}</p>
                      <p className="text-xs opacity-70 w-full text-left" style={{ color: bc }}>{dw} × {dh}</p>
                    </button>
                  );
                })}
              </div>
            </>
          ) : tab === 'images' ? (
            imagePicker
          ) : tab === 'manual' ? (
            <>
              {/* Layer type */}
              <div className="flex gap-2">
                {(['text', 'shape', 'math-shape', 'dot-field'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => chooseLayerType(t)}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium capitalize transition ${layerType === t ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              {/* Layer-specific props */}
              {layerType === 'text' ? (
                <>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Text</label>
                    <input
                      value={text}
                      onChange={e => setText(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Font Size</label>
                      <input type="number" value={fontSize} onChange={e => setFontSize(parseInt(e.target.value))}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block" title="A fraction of the font size: 0.05 = 5% of it between letters. 0 = the font's own spacing.">Letter spacing (em)</label>
                      <input type="number" step={0.01} min={-0.2} max={1} value={letterSpacing}
                        onChange={e => setLetterSpacing(Number.isFinite(parseFloat(e.target.value)) ? parseFloat(e.target.value) : 0)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Align</label>
                      <select value={align} onChange={e => setAlign(e.target.value as 'left' | 'center' | 'right')}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Rotation (°)</label>
                      <input type="number" value={layerRotation} step={1}
                        onChange={e => setLayerRotation(Number(e.target.value))}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Font override</label>
                    <select value={fontFamily} onChange={e => setFontFamily(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                      style={{ fontFamily: fontFamily || undefined }}>
                      {FONT_OPTIONS.map(f => (
                        <option key={f.value} value={f.value} style={{ fontFamily: f.value || undefined }}>{f.label}</option>
                      ))}
                    </select>
                  </div>
                  {/* Text fill — solid (uses Color above) or image (letters become a window onto the URL) */}
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Text fill</label>
                    <select
                      value={fillMode}
                      onChange={e => setFillMode(e.target.value as 'solid' | 'image')}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="solid">Solid color</option>
                      <option value="image">Image (letters mask image)</option>
                    </select>
                  </div>
                  {fillMode === 'image' && (
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Image URL</label>
                      <input
                        value={fillSource}
                        onChange={e => setFillSource(e.target.value)}
                        placeholder="https://example.com/image.jpg"
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <p className="text-xs text-slate-500 mt-1">
                        The image is cover-fit into the layer bounds and clipped to the letter shapes. Must be CORS-accessible.
                      </p>
                    </div>
                  )}
                </>
              ) : layerType === 'shape' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Shape</label>
                    <div className="flex gap-2">
                      {(['rect', 'circle'] as const).map(s => (
                        <button key={s} onClick={() => setShape(s)}
                          className={`flex-1 py-2 rounded-lg text-sm capitalize transition ${shape === s ? 'bg-sky-600 text-slate-900 dark:text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}`}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Rotation (°)</label>
                    <input type="number" value={layerRotation} step={1}
                      onChange={e => setLayerRotation(Number(e.target.value))}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                  </div>
                </div>
              ) : layerType === 'dot-field' ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    Many dots in one layer. The formulas run once per dot: <code>i</code> is the dot&apos;s number, <code>n</code> the count, <code>u</code> = i/n, <code>p</code> = i/(n-1), <code>rnd</code> and <code>rnd2</code> a fixed random number per dot, <code>time</code> the seconds, <code>m</code> the animatable number below, <code>r</code> the radius. Also <code>floor</code>, <code>smooth(a, b, x)</code> and everything a math-shape formula knows.
                  </p>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Layout</label>
                    <select value={dotPreset} onChange={e => applyDotFieldPreset(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                      <option value="">Current formulas — pick a layout…</option>
                      {DOT_FIELD_PRESETS.map((x) => (
                        <option key={x.id} value={x.id} title={x.summary}>{x.label}</option>
                      ))}
                    </select>
                    {dotPreset && <p className="text-xs text-slate-500 mt-1">{DOT_FIELD_PRESETS.find((x) => x.id === dotPreset)?.summary}</p>}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Dots (1–{DOT_FIELD_MAX_COUNT})</label>
                      <input type="number" min="1" max={DOT_FIELD_MAX_COUNT} value={dotCount} onChange={e => setDotCount(parseInt(e.target.value) || DOT_FIELD_DEFAULT_COUNT)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Radius (px)</label>
                      <input type="number" step="0.5" min="0" value={dotRadius} onChange={e => setDotRadius(parseFloat(e.target.value) || 0)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">m (animate 0 → 1)</label>
                      <input type="number" step="0.05" value={dotM} onChange={e => setDotM(parseFloat(e.target.value) || 0)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Seed (random arrangement)</label>
                      <input type="number" step="1" value={dotSeed} onChange={e => setDotSeed(parseInt(e.target.value) || 0)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">xFormula</label>
                    <input value={dotX} onChange={e => { setDotX(e.target.value); setDotPreset(''); }}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    {dotFormulaProblem(dotX, undefined, formulaDefs) && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{dotFormulaProblem(dotX, undefined, formulaDefs)}</p>}
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">yFormula</label>
                    <input value={dotY} onChange={e => { setDotY(e.target.value); setDotPreset(''); }}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    {dotFormulaProblem(dotY, undefined, formulaDefs) && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{dotFormulaProblem(dotY, undefined, formulaDefs)}</p>}
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">radiusFormula (optional)</label>
                    <input value={dotRadiusFormula} onChange={e => { setDotRadiusFormula(e.target.value); setDotPreset(''); }} placeholder="r * (1 + 0.2*sin(time*2 + rnd*2*pi))"
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    {dotFormulaProblem(dotRadiusFormula, undefined, formulaDefs) && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{dotFormulaProblem(dotRadiusFormula, undefined, formulaDefs)}</p>}
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">opacityFormula (optional, 0–1)</label>
                    <input value={dotOpacityFormula} onChange={e => { setDotOpacityFormula(e.target.value); setDotPreset(''); }} placeholder="smooth(0, 0.6, time - u*2)"
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    {dotFormulaProblem(dotOpacityFormula, undefined, formulaDefs) && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{dotFormulaProblem(dotOpacityFormula, undefined, formulaDefs)}</p>}
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Second colour (optional)</label>
                    <input value={dotColor2} onChange={e => setDotColor2(e.target.value)} placeholder="#c08a3e or leave blank"
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">mixFormula (optional, 0 = colour, 1 = second colour)</label>
                    <input value={dotMixFormula} onChange={e => { setDotMixFormula(e.target.value); setDotPreset(''); }} placeholder="rnd"
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    {dotFormulaProblem(dotMixFormula, undefined, formulaDefs) && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{dotFormulaProblem(dotMixFormula, undefined, formulaDefs)}</p>}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    Parametric curve. Use <code>t</code> from <code>tStart</code> to <code>tEnd</code>. Available vars: <code>x0</code>, <code>y0</code>, <code>w</code>, <code>h</code>, <code>p</code>, <code>sin</code>, <code>cos</code>, <code>tan</code>, <code>abs</code>, <code>min</code>, <code>max</code>, <code>pow</code>, <code>sqrt</code>, <code>pi</code> — no <code>^</code> (use <code>pow</code>).
                  </p>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Preset</label>
                    <select
                      value={mathPreset}
                      onChange={e => applyMathShapePreset(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="">{kgCurves.length ? 'Current formula — pick a curve…' : (kgCurvesError || 'Loading curves…')}</option>
                      {Object.entries(kgCurves.reduce<Record<string, KgCurveNode[]>>((groups, c) => {
                        (groups[c.curve.family] ??= []).push(c);
                        return groups;
                      }, {})).map(([family, curves]) => (
                        <optgroup key={family} label={family}>
                          {curves.map((c) => (
                            <option key={c.id} value={c.id} title={c.curve.summary}>{c.label}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Samples</label>
                      <input type="number" value={samples} onChange={e => setSamples(parseInt(e.target.value) || 180)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Stroke width</label>
                      <input type="number" step="0.5" value={strokeWidth} onChange={e => setStrokeWidth(parseFloat(e.target.value) || 3)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">tStart</label>
                      <input type="number" step="0.01" value={tStart} onChange={e => setTStart(parseFloat(e.target.value) || 0)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">tEnd</label>
                      <input type="number" step="0.01" value={tEnd} onChange={e => setTEnd(parseFloat(e.target.value) || Math.PI * 2)}
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">xFormula</label>
                    <input value={xFormula} onChange={e => setXFormula(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">yFormula</label>
                    <input value={yFormula} onChange={e => setYFormula(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input type="checkbox" checked={closePath} onChange={e => setClosePath(e.target.checked)} />
                    Close path
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input type="checkbox" checked={drawOverTime} onChange={e => setDrawOverTime(e.target.checked)} />
                    Draw over time
                  </label>
                  {drawOverTime && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Draw start (s)</label>
                        <input type="number" step="0.1" min="0" value={drawStartTime} onChange={e => setDrawStartTime(parseFloat(e.target.value) || 0)}
                          className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Draw end (s)</label>
                        <input type="number" step="0.1" min="0" value={drawEndTime} onChange={e => setDrawEndTime(parseFloat(e.target.value) || Math.min(3, compositionDuration))}
                          className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Optional fill</label>
                    <input value={fillColor} onChange={e => setFillColor(e.target.value)}
                      placeholder="#0ea5e9 or leave blank"
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                  </div>
                </div>
              )}

              {/* Color */}
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Color</label>
                <div className="flex items-center gap-3">
                  <input type="color" value={color} onChange={e => setColor(e.target.value)}
                    className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent" />
                  <input value={color} onChange={e => setColor(e.target.value)}
                    className="flex-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
              </div>

              {/* Position & Size */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position X</label>
                  <input type="number" value={posX} onChange={e => setPosX(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Position Y</label>
                  <input type="number" value={posY} onChange={e => setPosY(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Width</label>
                  <input type="number" value={width} onChange={e => setWidth(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Height</label>
                  <input type="number" value={height} onChange={e => setHeight(parseInt(e.target.value))}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
                </div>
              </div>
              {opacityField}
              {motionScenesField}

              {/* Animation preset — text layers get char-stagger effects (Type-on etc.) in addition to PRESETS */}
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Animation</label>
                <select value={preset} onChange={e => setPreset(e.target.value as AnimationPreset)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500">
                  {(layerType === 'text' ? TEXT_PRESETS : PRESETS).map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>

              <button onClick={handleAdd}
                className="w-full bg-sky-600 hover:bg-sky-500 text-slate-900 dark:text-white font-semibold rounded-lg py-3 transition">
                {isEditing ? 'Save Changes' : 'Add Layer'}
              </button>
            </>
          ) : tab === 'audio' ? (
            <AudioLayerForm
              compositionDuration={compositionDuration}
              editingLayer={editingLayer?.type === 'audio' ? editingLayer : undefined}
              onAdd={(layer) => { onAdd(layer); onClose(); }}
              onUpdateMeta={onUpdateMeta}
            />
          ) : tab === 'video' ? (
            <VideoLayerForm
              compositionWidth={compositionWidth}
              compositionHeight={compositionHeight}
              compositionDuration={compositionDuration}
              onAdd={(layer, opts) => { onAdd(layer, opts); onClose(); }}
            />
          ) : tab === 'knitting' ? (
            <KnittingChartForm
              compositionWidth={compositionWidth}
              compositionHeight={compositionHeight}
              onAdd={(layer) => { onAdd(layer); onClose(); }}
            />
          ) : tab === 'animations' ? (
            <>
              {/* Ready-made animated elements — one click drops the whole cluster
                  straight onto the composition (no manual step). */}
              <p className="text-xs text-slate-600 dark:text-slate-300 mb-2 font-semibold">Elements — click to drop onto the canvas</p>
              <div className="grid grid-cols-2 gap-4 mb-6">
                {ANIMATED_ELEMENTS.map(el => (
                  <button
                    key={el.id}
                    onClick={() => {
                      const { layers, group } = el.build({ compositionWidth, compositionHeight, compositionDuration, startTime: 0 });
                      if (onAddElement) onAddElement(layers, group);
                      else if (onAddLayers) onAddLayers(layers);
                      else layers.forEach((layer) => onAdd(layer));
                      onClose();
                    }}
                    className="flex flex-col items-center gap-2 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-500 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition group text-left"
                  >
                    <div className="w-full h-16 rounded-lg flex items-center justify-center text-3xl bg-sky-500/10 border-2 border-sky-500/40">{el.badge}</div>
                    <span className="text-sm text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white font-medium text-center">{el.label}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-snug">{el.description}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Or pick an animation preset from the library — applied to the selected layer, or a new text/shape layer.</p>
              {kgAnims.length === 0 && <div className="text-xs text-slate-500 text-center py-6">Loading animations...</div>}
              <div className="grid grid-cols-2 gap-4">
                {kgAnims.map(anim => (
                  <button
                    key={anim.id}
                    onClick={() => {
                      setPreset(anim.id as AnimationPreset);
                      setImgAnimType(anim.id as ImgAnimType);
                      setTab('manual');
                    }}
                    className="flex flex-col items-center gap-2 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-500 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition group"
                  >
                    <div className="w-full h-16 rounded-lg flex items-center justify-center" style={{ background: anim.color + '22', border: `2px solid ${anim.color}` }}>
                      <div className="w-6 h-6 rounded-full" style={{ background: anim.color }} />
                    </div>
                    <span className="text-sm text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white font-medium text-center">{anim.label}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-500 dark:text-slate-400">Describe the layer you want to add and AI will generate it for you.</p>
              <textarea
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                rows={4}
                placeholder="e.g. A red rectangle that slides in from the left and fades out at the end"
                className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
              />
              {aiError && (
                <p className="text-red-400 text-sm bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{aiError}</p>
              )}
              <button onClick={handleAiGenerate} disabled={aiLoading || !prompt.trim()}
                className="w-full bg-sky-600 hover:bg-sky-500 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-500 text-slate-900 dark:text-white font-semibold rounded-lg py-3 transition flex items-center justify-center gap-2">
                {aiLoading ? <><Loader2 className="w-4 h-4 animate-spin" /> Generating...</> : <><Sparkles className="w-4 h-4" /> Generate with AI</>}
              </button>
              <p className="text-xs text-slate-500 text-center">AI endpoint requires worker to be configured</p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
