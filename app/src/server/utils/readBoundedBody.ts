/**
 * Read a request or response body into a Buffer up to `maxBytes`, cancelling the stream
 * immediately if `Content-Length` or streamed chunks exceed the cap.
 */
export const readBoundedBody = async (
  source: Request | Response,
  maxBytes: number,
): Promise<Buffer> => {
  const tooLarge = () =>
    new RangeError(
      `${"method" in source ? "Request" : "Response"} body exceeds ${maxBytes} bytes`,
    );
  const contentLength = Number(source.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await source.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!source.body) {
    const bytes = Buffer.from(await source.arrayBuffer());
    if (bytes.length > maxBytes) {
      throw tooLarge();
    }
    return bytes;
  }
  const reader = source.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      length += value.length;
      if (length > maxBytes) {
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
};
