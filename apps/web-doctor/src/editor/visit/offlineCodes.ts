/** Ids the Rx editor prints before an offline sign has reached the server. */
export function newOfflineCodes() {
  const bytes = (n: number) => {
    const buf = new Uint8Array(n);
    crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  // randomUUID exists only on https or localhost; a clinic PC may open the panel by its network address.
  const uuid = () => {
    const h = bytes(16).split("");
    h[12] = "4";
    h[16] = "89ab"[parseInt(h[16], 16) & 3];
    const s = h.join("");
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  };
  return {
    id: crypto.randomUUID?.() ?? uuid(),
    shareToken: bytes(16),
    verifyCode: bytes(8).toUpperCase(),
  };
}
