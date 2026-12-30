/** An image URL, a CSS color, or something already drawn, such as a canvas. */
export type BackgroundSource = string | CanvasImageSource;

/** A background that can be painted now. */
export type Background = { color: string } | { image: CanvasImageSource };

/**
 * Turns a source into something to paint, loading an image once. Until it has loaded,
 * and if it fails, there is no background. Only the latest source counts: an earlier
 * image that arrives late is dropped, as is any that arrives after dispose().
 */
export class BackgroundLoader {
  #request = 0;
  #onChange: (background: Background | undefined) => void;
  #loadImage: (url: string) => Promise<CanvasImageSource>;
  #isColor: (value: string) => boolean;

  constructor(
    onChange: (background: Background | undefined) => void,
    loadImage = loadImageFromUrl,
    isColor = (value: string) => CSS.supports("color", value)
  ) {
    this.#onChange = onChange;
    this.#loadImage = loadImage;
    this.#isColor = isColor;
  }

  set(source: BackgroundSource | null | undefined): void {
    this.#request++;
    if (typeof source === "string") {
      const value = source.trim();
      if (value === "") {
        this.#onChange(undefined);
      } else if (this.#isColor(value)) {
        this.#onChange({ color: value });
      } else {
        this.#wait(this.#loadImage(value));
      }
    } else if (source && "decode" in source && !source.complete) {
      this.#wait(source.decode().then(() => source));
    } else {
      this.#onChange(source ? { image: source } : undefined);
    }
  }

  dispose(): void {
    this.#request++;
  }

  #wait(loading: Promise<CanvasImageSource>): void {
    const request = this.#request;
    this.#onChange(undefined);
    loading.then(
      (image) => {
        if (request === this.#request) {
          this.#onChange({ image });
        }
      },
      () => {
        // The player keeps its plain look.
      }
    );
  }
}

/** Relative URLs resolve against the page, like any image's. */
async function loadImageFromUrl(url: string): Promise<CanvasImageSource> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** An image's own size in px; 0 when it has nothing to draw. */
export function getImageSize(image: CanvasImageSource): { width: number; height: number } {
  if ("naturalWidth" in image) {
    return { width: image.naturalWidth, height: image.naturalHeight };
  }
  if ("videoWidth" in image) {
    return { width: image.videoWidth, height: image.videoHeight };
  }
  if ("displayWidth" in image) {
    return { width: image.displayWidth, height: image.displayHeight };
  }
  if (typeof image.width === "number") {
    return { width: image.width, height: image.height as number };
  }
  return {
    width: image.width.baseVal.value,
    height: (image.height as SVGAnimatedLength).baseVal.value
  };
}

/** The columns of an image spanning the whole piece that show viewStart–viewEnd. */
export function getVisibleImageColumns(
  viewStart: number,
  viewEnd: number,
  duration: number,
  imageWidth: number
): { x: number; width: number } {
  const pixelsPerSecond = imageWidth / Math.max(0.001, duration);
  return {
    x: viewStart * pixelsPerSecond,
    width: (viewEnd - viewStart) * pixelsPerSecond
  };
}
