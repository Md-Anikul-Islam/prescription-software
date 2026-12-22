/** Ids the Rx editor prints before an offline sign has reached the server. */
export function newOfflineCodes() {
  const bytes = (n: number) => {
    const buf = new Uint8Array(n);
    crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  return {
    id: crypto.randomUUID(),
    shareToken: bytes(16),
    verifyCode: bytes(8).toUpperCase(),
  };
}
