import qrcode from "qrcode-generator";
import type { Doc } from "@/packages/renderer/core";
import { qrPayload } from "@/packages/renderer/layout";

/** A QR matrix as the end card stores it: n modules a side, one "1" or "0" per module, row by row. */
export function encodeQr(text: string): { n: number; bits: string } | undefined {
  try {
    const q = qrcode(0, "M"); q.addData(text); q.make();
    const n = q.getModuleCount(); let bits = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) bits += q.isDark(r, c) ? "1" : "0";
    return { n, bits };
  } catch { return undefined; }
}

/**
 * A published doc as a share page serves it: every end card's QR encodes what the WhatsApp button opens today.
 * Links published before the phone fix carry a QR without the 91 in front; this mends them without touching the data.
 */
export function withFreshQr<T extends Pick<Doc, "brief" | "scenes" | "aspect" | "style">>(doc: T): T {
  const payload = qrPayload(doc.brief);
  const qr = payload ? encodeQr(payload) : undefined;
  // a scene saved without a layout (the demos are seeded on a server, which has no fonts to measure with) gets a
  // stub lock that only carries the QR: the player lays the words out itself and keeps this matrix
  const stub = { rv: "0", aspect: doc.aspect, style: doc.style, blocks: {}, sig: "" };
  return { ...doc, scenes: doc.scenes.map((s) => (s.type === "end" ? { ...s, lock: { ...(s.lock || stub), qr } } : s)) };
}
