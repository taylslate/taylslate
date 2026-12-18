// In-process PDF text extraction. No shell-out and no native binary.
// Image-only scans return an empty string; the caller asks for manual entry.
// A few dozen characters is not an insertion order. Callers reject that
// before the model can invent one.

import { extractText, getDocumentProxy } from "unpdf";

/** Non-whitespace characters required before IO text is sent to the model. */
export const MIN_IO_PDF_TEXT_CHARS = 120;

export function ioPdfTextChars(text: string): number {
  return text.replace(/\s/g, "").length;
}

export function hasEnoughIoPdfText(text: string): boolean {
  return ioPdfTextChars(text) >= MIN_IO_PDF_TEXT_CHARS;
}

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
