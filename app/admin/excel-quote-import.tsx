"use client";

import { useId, useRef, useState, type ChangeEvent } from "react";
import { parseQuoteRows } from "./quote-import-parser.mjs";

export type QuoteImportItem = { service: string; price: number };

type Props = {
  disabled?: boolean;
  onApply: (items: QuoteImportItem[]) => Promise<boolean>;
};

const importMoney = new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", maximumFractionDigits: 0 });

export default function ExcelQuoteImport({ disabled = false, onApply }: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [items, setItems] = useState<QuoteImportItem[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);

  async function readQuote(file: File) {
    setFileName(file.name);
    setItems([]);
    setError("");
    setStatus("");
    if (file.size > 10 * 1024 * 1024) {
      setError("檔案超過 10 MB，請縮小後再上傳。");
      return;
    }
    setParsing(true);
    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
      const candidates = workbook.SheetNames.map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" }) as unknown[][];
        return parseQuoteRows(rows) as QuoteImportItem[];
      });
      const recognized = candidates.sort((left, right) => right.length - left.length)[0] || [];
      if (!recognized.length) {
        setError("找不到可辨識的服務項目與價格。請確認表格包含「服務項目／品項」及「金額／價格」欄位。");
        return;
      }
      setItems(recognized);
      setStatus(`已辨識 ${recognized.length} 個服務項目，確認後即可套用。`);
    } catch {
      setError("無法讀取這份 Excel，請確認檔案未損壞並重新選擇。");
    } finally {
      setParsing(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await readQuote(file);
  }

  async function applyItems() {
    if (!items.length) return;
    setApplying(true);
    setError("");
    setStatus("");
    const applied = await onApply(items);
    if (applied) setStatus(`已套用 ${items.length} 個服務項目與價格。`);
    else setError("套用失敗，請稍後再試一次。");
    setApplying(false);
  }

  const busy = disabled || parsing || applying;

  return (
    <section className="quote-import-section unified-drawer-section" aria-labelledby={`${inputId}-title`}>
      <div className="quote-import-heading unified-drawer-section-heading">
        <div><span>從正式報價快速帶入</span><h3 id={`${inputId}-title`}>Excel 報價單</h3></div>
        {fileName && <small title={fileName}>{fileName}</small>}
      </div>
      <div className={`quote-import-drop${busy ? " is-disabled" : ""}`}>
        <input ref={inputRef} id={inputId} type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" disabled={busy} onChange={handleFileChange} />
        <label htmlFor={inputId}>
          <span className="quote-import-icon" aria-hidden="true">＋</span>
          <strong>{parsing ? "正在讀取報價單…" : fileName ? "重新選擇報價單" : "選擇 Excel 報價單"}</strong>
          <small>支援 .xlsx、.xls、.csv，原始檔不會留存在網站</small>
        </label>
      </div>
      {items.length > 0 && <div className="quote-import-preview" aria-label="Excel 報價單辨識結果">
        <div className="quote-import-preview-title"><strong>辨識結果</strong><span>{items.length} 項</span></div>
        <ul>{items.map((item) => <li key={item.service}><span>{item.service}</span><strong>{importMoney.format(item.price)}</strong></li>)}</ul>
        <p>同名項目會更新價格，新項目會加入；原有其他項目不會刪除。</p>
        <button type="button" disabled={busy} onClick={applyItems}>{applying ? "套用中…" : `確認套用 ${items.length} 項`}</button>
      </div>}
      {(status || error) && <p className={`quote-import-message${error ? " is-error" : " is-success"}`} role="status">{error || status}</p>}
    </section>
  );
}
