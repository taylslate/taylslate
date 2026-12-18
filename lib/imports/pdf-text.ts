// In-process PDF text extraction. No shell-out and no native binary.
// Image-only scans return an empty string; the caller asks for manual entry.

import { extractText, getDocumentProxy } from "unpdf";

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const extracted = await extractText(pdf, { mergePages: true });
    const text = extracted.text;
    if (Array.isArray(text)) return text.join("\n").trim();
    return typeof text === "string" ? text.trim() : "";
  } finally {
    const destroy = (pdf as { destroy?: () => Promise<void> | void }).destroy;
    if (typeof destroy === "function") await destroy.call(pdf);
  }
}
