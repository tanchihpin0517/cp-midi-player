export type DownloadProgress = (received: number, total?: number) => void;

/** Time out stalled transfers, while allowing large banks on slow connections. */
export async function downloadBuffer(
  url: string,
  onProgress?: DownloadProgress,
  stallTimeout = 30_000
): Promise<ArrayBuffer> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const resetTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), stallTimeout);
  };
  resetTimer();
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
    resetTimer();
    if (!response.body) return await response.arrayBuffer();
    const length = Number(response.headers.get("content-length"));
    // Encoded transfers can report a compressed length unlike the decoded stream.
    const total = length > 0 && !response.headers.get("content-encoding") ? length : undefined;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    onProgress?.(received, total);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      resetTimer();
      onProgress?.(received, total);
    }
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes.buffer;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Download stalled for ${stallTimeout / 1000} seconds. Check your connection and press Play to retry.`);
    }
    throw error;
  } finally {
    clearTimeout(timer!);
  }
}
