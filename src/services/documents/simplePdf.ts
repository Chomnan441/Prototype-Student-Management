function pdfText(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Builds a small text PDF in the browser. No prices or records are invented here. */
export function downloadPdf(filename: string, title: string, lines: string[]): void {
  const wrapped = lines.flatMap((line) => wrap(line, 90));
  const pages: string[][] = [];
  for (let index = 0; index < Math.max(wrapped.length, 1); index += 42) pages.push(wrapped.slice(index, index + 42));
  const objects: string[] = [];
  const pageIds: number[] = [];
  let nextId = 3;
  const fontId = 2;
  for (const page of pages) {
    const contentId = nextId;
    const pageId = nextId + 1;
    nextId += 2;
    pageIds.push(pageId);
    const commands = [`BT /F1 11 Tf 50 780 Td (${pdfText(title)}) Tj`];
    page.forEach((line, lineIndex) => {
      commands.push(lineIndex === 0 ? "0 -28 Td" : "0 -16 Td");
      commands.push(`(${pdfText(line)}) Tj`);
    });
    commands.push("ET");
    objects[contentId] = `<< /Length ${commands.join("\n").length} >>\nstream\n${commands.join("\n")}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 1 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`;
  }
  objects[1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
  objects[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  const catalog = `<< /Type /Catalog /Pages 1 0 R >>`;
  let body = "%PDF-1.4\n";
  const offsets = [0];
  offsets.push(body.length);
  body += `1 0 obj\n${objects[1]}\nendobj\n`;
  offsets.push(body.length);
  body += `2 0 obj\n${objects[2]}\nendobj\n`;
  for (let id = 3; id < nextId; id += 1) {
    offsets.push(body.length);
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const catalogId = nextId;
  offsets.push(body.length);
  body += `${catalogId} 0 obj\n${catalog}\nendobj\n`;
  const xref = body.length;
  body += `xref\n0 ${catalogId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= catalogId; id += 1) body += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  body += `trailer << /Size ${catalogId + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const blob = new Blob([body], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function wrap(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const rows: string[] = [];
  let rest = line;
  while (rest.length > width) {
    rows.push(rest.slice(0, width));
    rest = rest.slice(width);
  }
  if (rest) rows.push(rest);
  return rows;
}
