import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { useToast } from "../../hooks/useToast";
import { downloadBlob, renderPdfBlob } from "../../services/documents/pdfFile";

const buttonClass = "inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:text-slate-400";
const compactClass = "inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:text-slate-400";

export function PdfButtons({
  filename,
  title,
  document,
  disabled = false,
  downloadLabel = "Download",
  compact = false,
}: {
  filename: string;
  title: string;
  document: ReactElement;
  disabled?: boolean;
  downloadLabel?: string;
  compact?: boolean;
}) {
  const { pushToast } = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const className = compact ? compactClass : buttonClass;

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  async function blob(): Promise<Blob | null> {
    try {
      return await renderPdfBlob(document);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "The PDF could not be created.", "error");
      return null;
    }
  }

  async function preview() {
    const next = await blob();
    if (!next) return;
    const objectUrl = URL.createObjectURL(next);
    setUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return objectUrl;
    });
  }

  async function download() {
    const next = await blob();
    if (!next) return;
    downloadBlob(filename, next);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={className} disabled={disabled} onClick={() => void preview()}>Preview</button>
      <button type="button" className={className} disabled={disabled} onClick={() => void download()}>{downloadLabel}</button>
      {url ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <section className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl" role="dialog" aria-modal="true" aria-labelledby="pdf-preview-title">
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <h2 id="pdf-preview-title" className="text-sm font-semibold text-slate-900">{title}</h2>
              <div className="flex gap-2">
                <button type="button" className={compactClass} onClick={() => void download()}>Download</button>
                <button type="button" className={compactClass} onClick={() => setUrl(null)}>Close</button>
              </div>
            </header>
            <iframe className="h-full w-full" title={title} src={url} />
          </section>
        </div>
      ) : null}
    </div>
  );
}
