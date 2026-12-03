// The synchronous WebView2 host object transfers file contents as a BSTR.
export function encode(bytes: Uint8Array & { toBase64?(): string }): string {
  if (bytes.toBase64) return bytes.toBase64();
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192)
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(chunks.join(''));
}

export function decode(value: string): Uint8Array {
  const Bytes = Uint8Array as typeof Uint8Array & { fromBase64?(text: string): Uint8Array };
  if (Bytes.fromBase64) return Bytes.fromBase64(value);
  const raw = atob(value);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
