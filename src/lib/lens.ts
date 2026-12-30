/**
 * The camera on the page. One press takes three quick pictures: glowing digits
 * flicker, and in a passing car a pole or a bump spoils one but rarely all.
 */

/** Fewer pixels than this along the longer side, and the phone's own camera app does better. */
const COARSE = 1600;
export const BURST = 3;
const APART_MS = 220;
/** Closer than this, hands shake more than getting closer helps. */
const CLOSEST = 8;
/** What's left of a picture after cutting out its middle: about what the reader looks at in one go. */
const LEAST_CUT = 800;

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
  private video: HTMLVideoElement;
  /** How much of the zoom comes from cutting out the middle of the picture. */
  private cut = 1;
  /** Where the camera's own zoom should be, where it was last sent, and whether it's on its way. */
  private wanted = 1;
  private sent = 1;
  private moving = false;

  private constructor(stream: MediaStream, video: HTMLVideoElement) {
    this.stream = stream;
    this.video = video;
  }

  /** How far the camera itself zooms in, which shows more of a far sign. It's 1 in browsers that keep that from pages. */
  get own(): number {
    const can = this.track.getCapabilities?.() as { zoom?: { max?: number } } | undefined;
    return Math.min(CLOSEST, Math.max(1, can?.zoom?.max ?? 1));
  }

  /** The closest it gets, one way and the other together. */
  get closest(): number {
    const cut = Math.max(1, Math.floor(Math.max(this.video.videoWidth, this.video.videoHeight) / LEAST_CUT));
    return Math.min(CLOSEST, Math.floor(this.own) * cut);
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
        // Chrome only lets a page zoom when it asks for that here.
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 }, zoom: true } as MediaTrackConstraints,
      });
    } catch (error) {
      throw new LensError((error as DOMException).name === 'NotAllowedError' ? 'refused' : 'none');
    }
    const lens = new Lens(stream, video);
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

  /** Zooms in with the camera itself as far as it goes, and cuts out the middle for the rest. Returns how much is cut. */
  zoomTo(zoom: number): number {
    this.wanted = Math.min(zoom, this.own);
    this.cut = Math.max(1, zoom / this.wanted);
    void this.follow();
    return this.cut;
  }

  /** One step at a time: two fingers move faster than a camera does. */
  private async follow() {
    if (this.moving) return;
    this.moving = true;
    while (this.sent !== this.wanted) {
      this.sent = this.wanted;
      await this.track.applyConstraints({ advanced: [{ zoom: this.sent } as MediaTrackConstraintSet] }).catch(() => {});
    }
    this.moving = false;
  }

  /** False once the phone has taken the camera away, as it does when the page goes to the background. */
  get live() {
    return this.track.readyState === 'live' && !this.track.muted;
  }

  /** Three pictures in about half a second, of what's on the screen's middle at this zoom. */
  async take(): Promise<Blob[]> {
    const { video, cut } = this;
    const pictures: Promise<Blob | null>[] = [];
    for (let i = 0; i < BURST; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, APART_MS));
      const [width, height] = [Math.round(video.videoWidth / cut), Math.round(video.videoHeight / cut)];
      this.canvas.width = width;
      this.canvas.height = height;
      this.canvas.getContext('2d')?.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2, width, height, 0, 0, width, height);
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
