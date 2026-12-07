import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseQuoteRows, quoteServiceKey } from "../app/admin/quote-import-parser.mjs";

test("Excel quote parser reads service names and prefers total price columns", () => {
  const items = parseQuoteRows([
    ["項次", "服務項目", "單價", "數量", "小計"],
    [1, "網站橫幅／活動主視覺", 1200, 2, 2400],
    [2, "IG／FB 社群圖文", "NT$ 800", 1, "800 元"],
    ["", "合計（未稅）", "", "", 3200],
  ]);

  assert.deepEqual(items, [
    { service: "網站橫幅／活動主視覺", price: 2400 },
    { service: "IG／FB 社群圖文", price: 800 },
  ]);
});

test("Excel quote parser combines duplicate services and supports simple sheets without headers", () => {
  const items = parseQuoteRows([
    ["菜單設計", "NT$1,500"],
    ["菜單設計", 500],
    ["傳單／宣傳單", "2,000 元"],
  ]);

  assert.deepEqual(items, [
    { service: "菜單設計", price: 2000 },
    { service: "傳單／宣傳單", price: 2000 },
  ]);
  assert.equal(quoteServiceKey("網站橫幅 / 活動主視覺"), quoteServiceKey("網站橫幅／活動主視覺"));
});

test("single and monthly drawers share the Excel quote import component", async () => {
  const [component, single, monthly, css, packageJson] = await Promise.all([
    readFile(new URL("../app/admin/excel-quote-import.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/admin/inquiries/inquiry-dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/admin/monthly/monthly-dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/admin/unified-drawer.css", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(component, /await import\("xlsx"\)/);
  assert.match(component, /原始檔不會留存在網站/);
  assert.match(component, /確認套用/);
  assert.match(component, /同名項目會更新價格，新項目會加入；原有其他項目不會刪除/);
  assert.match(single, /<ExcelQuoteImport[^>]*onApply=\{importDetailQuote\}/);
  assert.match(monthly, /<ExcelQuoteImport[^>]*onApply=\{importMonthlyQuote\}/);
  assert.match(single, /serviceDeliveries: nextItems/);
  assert.match(monthly, /serviceDeliveryPayload\(selected\.dueDates, selected\.deliveryStatuses, prices\)/);
  assert.match(css, /\.quote-import-drop/);
  assert.equal(JSON.parse(packageJson).dependencies.xlsx, "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz");
});
