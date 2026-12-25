// H.264 export through the browser's own encoder (WebCodecs), muxed to MP4 by mediabunny.
// Returns a picture-only MP4; audio, when there is any, is added by exporter.ts with ffmpeg.wasm.
// exporter.ts loads this file with import() on the first export, so the editor's start-up bundle
// does not grow; the static import below is what lets the build drop the unused parts of mediabunny.

import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';

/** Bits per pixel per frame. 0.15 gives ~9 Mbit/s for a 1080×1920 reel at 30 fps. */
const BITS_PER_PIXEL = 0.15;
const MIN_BITRATE = 4_000_000;
const YIELD_EVERY = 8;

/** Let the page repaint. MessageChannel, not setTimeout: timers are throttled in a hidden tab. */
function yieldToPage(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
    ch.port2.postMessage(null);
  });
}

/**
 * Encode every frame of `canvas` to H.264. `drawFrame(n)` must draw frame n on the canvas.
 * Resolves to null when the browser has no usable H.264 encoder, or when encoding fails, so the
 * caller can fall back to ffmpeg.wasm. An error from drawFrame itself is a real error and is thrown.
 */
export async function encodeWithWebCodecs(
  canvas: HTMLCanvasElement,
  fps: number,
  totalFrames: number,
  drawFrame: (frame: number) => Promise<void>,
  onFrame?: (frame: number) => void,
): Promise<ArrayBuffer | null> {
  // H.264 4:2:0 needs even sides.
  if (typeof VideoEncoder === 'undefined' || canvas.width % 2 || canvas.height % 2 || totalFrames < 1) return null;

  const bitrate = Math.max(MIN_BITRATE, Math.round(canvas.width * canvas.height * fps * BITS_PER_PIXEL));
  if (!(await canEncodeVideo('avc', { width: canvas.width, height: canvas.height, bitrate }).catch(() => false))) return null;

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  let drawError: unknown = null;
  try {
    const source = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    for (let frame = 0; frame < totalFrames; frame++) {
      try {
        await drawFrame(frame);
      } catch (e) {
        drawError = e;
        throw e;
      }
      await source.add(frame / fps, 1 / fps); // waits when the encoder is behind
      onFrame?.(frame);
      if (frame % YIELD_EVERY === 0) await yieldToPage();
    }
    await output.finalize();
    return target.buffer;
  } catch (e) {
    await output.cancel().catch(() => { /* already closed */ });
    if (drawError) throw drawError;
    console.warn('[export] WebCodecs failed, using ffmpeg.wasm instead:', e);
    return null;
  }
}
