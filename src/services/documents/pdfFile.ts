import { pdf } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import { ensurePdfFont } from "./pdfFont";

export async function renderPdfBlob(document: ReactElement): Promise<Blob> {
  ensurePdfFont();
  return pdf(document as unknown as Parameters<typeof pdf>[0]).toBlob();
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
