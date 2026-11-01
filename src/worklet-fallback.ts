/**
 * AudioWorklet is only exposed in secure contexts (HTTPS or localhost). On a
 * plain-HTTP page this module runs the same spessasynth processor script on
 * the main thread instead, driven by a ScriptProcessorNode for live playback
 * and pumped by hand for offline rendering.
 *
 * The processor script is evaluated with stand-ins for the worklet globals it
 * touches (AudioWorkletProcessor, registerProcessor, sampleRate, currentTime);
 * it reads `currentTime` only once, at construction, and counts samples after
 * that, so a fixed value per evaluation is enough.
 */

/** Worklet render quantum. The sequencer ticks once per quantum, so keep it. */
const QUANTUM = 128;
/** ScriptProcessor buffer: large enough to ride out main-thread jank. */
const SCRIPT_BUFFER_SIZE = 4096;
/** Effects bus plus 16 dry MIDI channel buses, each stereo. */
const OUTPUT_COUNT = 17;

type ProcessorInstance = {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};
type ProcessorConstructor = new (options: {
  processorOptions?: unknown;
}) => ProcessorInstance;

export type FallbackWorkletNode = {
  readonly context: BaseAudioContext;
  readonly port: MessagePort;
  connect(destination: AudioNode, output?: number): void;
  disconnect(): void;
  /** Offline contexts only: renders the processor into `target` from its start. */
  renderInto(target: AudioBuffer, onProgress?: (fraction: number) => void): Promise<void>;
};

export type WorkletNodeCreator = (
  context: BaseAudioContext,
  name: string,
  options?: AudioWorkletNodeOptions
) => AudioWorkletNode;

/**
 * Chrome keeps the AudioWorkletNode constructor on insecure pages but leaves
 * `context.audioWorklet` undefined, so test the context itself.
 */
export function needsWorkletFallback(context: BaseAudioContext): boolean {
  return !context.audioWorklet || typeof AudioWorkletNode === "undefined";
}

const sourceCache = new Map<string, Promise<string>>();

function loadProcessorSource(url: string): Promise<string> {
  let pending = sourceCache.get(url);
  if (!pending) {
    pending = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(`Could not load the synthesizer script (${response.status}).`);
      }
      return response.text();
    });
    pending.catch(() => sourceCache.delete(url));
    sourceCache.set(url, pending);
  }
  return pending;
}

function evaluateProcessor(
  source: string,
  context: BaseAudioContext
): { Processor: ProcessorConstructor; takePort: (port: MessagePort) => void } {
  let nextPort: MessagePort | undefined;
  class AudioWorkletProcessorShim {
    readonly port: MessagePort;
    constructor() {
      if (!nextPort) {
        throw new Error("Processor constructed without a port.");
      }
      this.port = nextPort;
      nextPort = undefined;
    }
  }
  let Processor: ProcessorConstructor | undefined;
  const registerProcessor = (_name: string, ctor: ProcessorConstructor) => {
    Processor = ctor;
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function(
    "AudioWorkletProcessor",
    "registerProcessor",
    "sampleRate",
    "currentTime",
    `${source}\n`
  )(AudioWorkletProcessorShim, registerProcessor, context.sampleRate, context.currentTime);
  if (!Processor) {
    throw new Error("The synthesizer script did not register a processor.");
  }
  return {
    Processor,
    takePort: (port) => {
      nextPort = port;
    }
  };
}

type Bus = [Float32Array, Float32Array];

function createBuses(): Bus[] {
  return Array.from({ length: OUTPUT_COUNT }, () => [
    new Float32Array(QUANTUM),
    new Float32Array(QUANTUM)
  ]);
}

/** Renders one quantum and mixes every bus down to stereo at `offset`. */
function renderQuantum(
  processor: ProcessorInstance,
  buses: Bus[],
  left: Float32Array,
  right: Float32Array,
  offset: number
): void {
  for (const bus of buses) {
    bus[0].fill(0);
    bus[1].fill(0);
  }
  processor.process([], buses);
  const frames = Math.min(QUANTUM, left.length - offset);
  for (const [busLeft, busRight] of buses) {
    for (let i = 0; i < frames; i++) {
      left[offset + i]! += busLeft[i]!;
      right[offset + i]! += busRight[i]!;
    }
  }
}

/**
 * Loads the processor script and returns a node creator for
 * `new WorkletSynthesizer(context, { audioNodeCreators: { worklet } })`.
 * `nodes` receives each node created, so offline renders can be pumped.
 */
export async function createFallbackWorkletCreator(
  workletUrl: string,
  context: BaseAudioContext,
  nodes: FallbackWorkletNode[] = []
): Promise<WorkletNodeCreator> {
  const source = await loadProcessorSource(workletUrl);
  const { Processor, takePort } = evaluateProcessor(source, context);

  return (nodeContext, _name, options) => {
    const channel = new MessageChannel();
    takePort(channel.port2);
    const processor = new Processor({ processorOptions: options?.processorOptions });
    channel.port1.start();
    channel.port2.start();

    const offline = typeof OfflineAudioContext !== "undefined" &&
      nodeContext instanceof OfflineAudioContext;
    let scriptNode: ScriptProcessorNode | undefined;
    if (!offline) {
      const buses = createBuses();
      scriptNode = (nodeContext as AudioContext).createScriptProcessor(
        SCRIPT_BUFFER_SIZE,
        1,
        2
      );
      scriptNode.onaudioprocess = (event) => {
        const left = event.outputBuffer.getChannelData(0);
        const right = event.outputBuffer.getChannelData(1);
        left.fill(0);
        right.fill(0);
        for (let offset = 0; offset < left.length; offset += QUANTUM) {
          renderQuantum(processor, buses, left, right, offset);
        }
      };
    }

    let connected = false;
    const node: FallbackWorkletNode = {
      context: nodeContext,
      port: channel.port1,
      connect(destination) {
        if (scriptNode && !connected) {
          scriptNode.connect(destination);
          connected = true;
        }
      },
      disconnect() {
        if (scriptNode) {
          scriptNode.onaudioprocess = null;
          scriptNode.disconnect();
        }
        connected = false;
      },
      async renderInto(target, onProgress) {
        const left = target.getChannelData(0);
        const right = target.numberOfChannels > 1 ? target.getChannelData(1) : new Float32Array(left.length);
        const buses = createBuses();
        // Yield roughly every second of audio so the page stays responsive.
        const yieldEvery = Math.max(QUANTUM, Math.floor(target.sampleRate / QUANTUM) * QUANTUM);
        for (let offset = 0; offset < left.length; offset += QUANTUM) {
          renderQuantum(processor, buses, left, right, offset);
          if (offset > 0 && offset % yieldEvery === 0) {
            onProgress?.(offset / left.length);
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
        onProgress?.(1);
      }
    };
    nodes.push(node);
    return node as unknown as AudioWorkletNode;
  };
}
