// Reads an .xlsx or .csv file in the browser into rows of text. An .xlsx is a zip of XML files.
import type { Sheet } from "../../shared/leads";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (s[i + 1] === '"') (field += '"'), i++;
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") (row.push(field), (field = ""));
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      (row.push(field), (field = ""), rows.push(row), (row = []));
    } else field += ch;
  }
  row.push(field);
  rows.push(row);
  return rows.filter((r) => r.some((v) => v.trim()));
}

const columnIndex = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function readSheets(file: File): Promise<Sheet[]> {
  if (/\.csv$/i.test(file.name)) return [{ name: file.name.replace(/\.csv$/i, ""), rows: parseCsv(await file.text()) }];
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => {
    throw new Error("That does not look like an Excel (.xlsx) or CSV file");
  });
  const xml = async (path: string) => {
    const f = zip.file(path);
    return f ? new DOMParser().parseFromString(await f.async("string"), "application/xml") : null;
  };
  const all = (node: Document | Element, tag: string) => [...node.getElementsByTagName(tag)];
  const text = (node: Element) => all(node, "t").map((t) => t.textContent ?? "").join("");
  const shared = await xml("xl/sharedStrings.xml");
  const strings = shared ? all(shared, "si").map(text) : [];
  const book = await xml("xl/workbook.xml");
  const rels = await xml("xl/_rels/workbook.xml.rels");
  if (!book || !rels) throw new Error("That does not look like an Excel (.xlsx) file");
  const target = new Map(all(rels, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));
  const sheets: Sheet[] = [];
  for (const s of all(book, "sheet")) {
    const path = (target.get(s.getAttribute("r:id")) ?? "").replace(/^\/?(xl\/)?/, "xl/");
    const doc = await xml(path);
    if (!doc) continue;
    const rows = all(doc, "row").map((row) => {
      const out: string[] = [];
      for (const c of all(row, "c")) {
        const type = c.getAttribute("t");
        const value = all(c, "v")[0]?.textContent ?? "";
        const ref = c.getAttribute("r");
        out[ref ? columnIndex(ref) : out.length] = type === "s" ? (strings[Number(value)] ?? "") : type === "inlineStr" ? text(c) : value;
      }
      return Array.from(out, (v) => v ?? "");
    });
    sheets.push({ name: s.getAttribute("name") ?? "Sheet", rows: rows.filter((r) => r.some((v) => v.trim())) });
  }
  return sheets;
}
