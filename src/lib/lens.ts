/**
 * The camera on the page. One press takes three quick pictures: glowing digits
 * flicker, and in a passing car a pole or a bump spoils one but rarely all.
 */

/** Fewer pixels than this along the longer side, and the phone's own camera app does better. */
const COARSE = 1600;
export const BURST = 3;
const APART_MS = 220;

export type NoLens = 'refused' | 'none' | 'coarse';

export class LensError extends Error {
  why: NoLens;
  constructor(why: NoLens) {
    super(why);
    this.why = why;
  }
}

export const hasLens = () => typeof navigator.mediaDevices?.getUserMedia === 'function';

export class Lens {
  private stream: MediaStream;
  private canvas = document.createElement('canvas');
  /** How far this camera zooms in, or 1 when it can't. */
  readonly zoom: number;

  private constructor(stream: MediaStream) {
    this.stream = stream;
    const can = this.track.getCapabilities?.() as { zoom?: { max: number } } | undefined;
    this.zoom = Math.min(2, can?.zoom?.max ?? 1);
  }

  private get track() {
    return this.stream.getVideoTracks()[0];
  }

  static async open(video: HTMLVideoElement): Promise<Lens> {
    if (!hasLens()) throw new LensError('none');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } },
      });
    } catch (error) {
      throw new LensError((error as DOMException).name === 'NotAllowedError' ? 'refused' : 'none');
    }
    const lens = new Lens(stream);
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      lens.close();
      throw new LensError('none');
    }
    if (Math.max(video.videoWidth, video.videoHeight) < COARSE) {
      lens.close();
      throw new LensError('coarse');
    }
    return lens;
  }

  async zoomTo(zoom: number) {
    await this.track.applyConstraints({ advanced: [{ zoom } as MediaTrackConstraintSet] }).catch(() => {});
  }

  /** False once the phone has taken the camera away, as it does when the page goes to the background. */
  get live() {
    return this.track.readyState === 'live' && !this.track.muted;
  }

  /** Three pictures in about half a second. */
  async take(video: HTMLVideoElement): Promise<Blob[]> {
    const pictures: Promise<Blob | null>[] = [];
    for (let i = 0; i < BURST; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, APART_MS));
      this.canvas.width = video.videoWidth;
      this.canvas.height = video.videoHeight;
      this.canvas.getContext('2d')?.drawImage(video, 0, 0);
      const picture = new Promise<Blob | null>((done) => this.canvas.toBlob(done, 'image/jpeg', 0.92));
      pictures.push(picture);
      await picture;
    }
    return (await Promise.all(pictures)).filter((p) => p !== null);
  }

  close() {
    for (const track of this.stream.getTracks()) track.stop();
  }
}
