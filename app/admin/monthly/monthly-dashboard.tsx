"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useCallback, useEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import AdminSidebar from "../admin-sidebar";
import ExcelQuoteImport, { type QuoteImportItem } from "../excel-quote-import";
import { inquiryServiceGroups } from "../inquiries/service-options";
import { quoteServiceKey } from "../quote-import-parser.mjs";

type PlanStatus = "new" | "active" | "paused" | "ended";
type PaymentStatus = "unpaid" | "deposit" | "paid";
type DeliveryStatus = "production" | "waiting_reply" | "delivered";
type SummaryFilter = "new" | "active" | "paused" | "ended" | "unpaid";
type Numbers = Record<string, number>;
type Dates = Record<string, string>;
type DeliveryStatuses = Record<string, DeliveryStatus>;
type Prices = Record<string, number | null>;
type PlanSettingsUpdate = {
  planName?: string;
  monthlyFee?: number;
  paymentDay?: number;
  startMonth?: string;
  endMonth?: string | null;
};

type ApiPlan = {
  id: string; inquiryId: string | null; clientName: string; company: string; contact: string;
  planName: string; monthlyFee: number; startMonth: string; endMonth: string | null;
  paymentDay: number; quotasJson: string; status: PlanStatus; usageJson: string | null; dueDatesJson: string | null;
  paymentStatus: PaymentStatus | null; paidAt: string | null; viewedAt: string | null;
};
type Plan = Omit<ApiPlan, "quotasJson" | "usageJson" | "dueDatesJson"> & { quotas: Numbers; usage: Numbers; dueDates: Dates; deliveryStatuses: DeliveryStatuses; prices: Prices; paymentStatus: PaymentStatus };
type YearlySummary = { year: string; newCount: number; activeCount: number; pausedCount: number; endedCount: number; unpaidCount: number };
type YearlyRecord = { planId: string; clientName: string; planName: string; startMonth: string; endMonth: string | null; month: string | null; status: PlanStatus; paymentStatus: PaymentStatus | null; dueDates: Dates; deliveryStatuses: DeliveryStatuses };
type YearlyDetailItem = { planId: string; clientName: string; planName: string; targetMonth: string; status: PlanStatus; paymentStatus: PaymentStatus; nextDeliveryDate: string; nextDeliveryService: string };
type YearlyDetailGroup = { month: string; items: YearlyDetailItem[] };

const services = inquiryServiceGroups.flatMap((group) => [...group.services]);
const money = new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", maximumFractionDigits: 0 });
const planLabels: Record<PlanStatus, string> = { new: "新需求", active: "進行中", paused: "暫緩", ended: "已完成" };
const paymentLabels: Record<PaymentStatus, string> = { unpaid: "未付款", deposit: "已交訂金", paid: "已支付全額" };
const deliveryStatusLabels: Record<DeliveryStatus, string> = { production: "製作中", waiting_reply: "待回覆", delivered: "已交付" };
const summaryFilterLabels: Record<SummaryFilter, string> = { new: "新需求", active: "進行中", paused: "暫緩", ended: "已結束", unpaid: "待收款" };
const monthlyPlanRules = [
  { name: "小資方案", description: "日常更新・3～5 組設計" },
  { name: "輕量方案", description: "穩定經營・6～7 組設計" },
  { name: "標準方案", description: "長期配合・8～10 組設計" },
] as const;

function currentMonth() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit" }).format(new Date());
}
function parseNumbers(value: string | null) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Numbers : {};
  } catch { return {}; }
}
function parseServiceDeliveries(value: string | null) {
  const dueDates: Dates = {};
  const deliveryStatuses: DeliveryStatuses = {};
  const prices: Prices = {};
  try {
    const parsed = JSON.parse(value || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { dueDates, deliveryStatuses, prices };
    Object.entries(parsed as Record<string, unknown>).forEach(([service, raw]) => {
      if (typeof raw === "string") {
        if (raw) dueDates[service] = raw;
        deliveryStatuses[service] = "production";
        return;
      }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const item = raw as { dueDate?: unknown; status?: unknown; price?: unknown };
      if (typeof item.dueDate === "string" && item.dueDate) dueDates[service] = item.dueDate;
      deliveryStatuses[service] = typeof item.status === "string" && Object.prototype.hasOwnProperty.call(deliveryStatusLabels, item.status)
        ? item.status as DeliveryStatus
        : "production";
      const priceValue = item.price === null || item.price === undefined || item.price === "" ? null : Number(item.price);
      prices[service] = priceValue !== null && Number.isFinite(priceValue) && priceValue >= 0 ? Math.round(priceValue) : null;
    });
  } catch { /* Existing empty or malformed values are treated as unset. */ }
  return { dueDates, deliveryStatuses, prices };
}

function serviceDeliveryPayload(dueDates: Dates, deliveryStatuses: DeliveryStatuses, prices: Prices) {
  const serviceNames = new Set([...Object.keys(dueDates), ...Object.keys(deliveryStatuses), ...Object.keys(prices)]);
  return Object.fromEntries(Array.from(serviceNames, (service) => [service, {
    dueDate: dueDates[service] || "",
    status: deliveryStatuses[service] || "production",
    price: prices[service] ?? null,
  }]));
}

function nextProductionDelivery(dueDates: Dates, deliveryStatuses: DeliveryStatuses) {
  return Object.entries(dueDates)
    .filter(([service, date]) => date && (deliveryStatuses[service] || "production") === "production")
    .sort((a, b) => a[1].localeCompare(b[1]))[0] || null;
}
function monthLabel(value: string) {
  const [year, month] = value.split("-");
  return `${year} 年 ${Number(month)} 月`;
}

function monthToDateInput(value: string | null) {
  return value ? `${value}-01` : "";
}

function dateInputToMonth(value: FormDataEntryValue | null) {
  return typeof value === "string" && value ? value.slice(0, 7) : "";
}

function PlanPeriodDateFields({ startMonth, endMonth = null }: { startMonth: string; endMonth?: string | null }) {
  const [startDate, setStartDate] = useState(monthToDateInput(startMonth));
  const [endDate, setEndDate] = useState(monthToDateInput(endMonth));

  function changeStartDate(value: string) {
    setStartDate(value);
    setEndDate((current) => current && current < value ? "" : current);
  }

  return <div className="plan-period-fields">
    <label><span>開始月份</span><input name="startDate" type="date" value={startDate} required aria-label="開始月份（可選年份）" onChange={(event) => changeStartDate(event.target.value)} /></label>
    <label><span>結束月份（選填）</span><input name="endDate" type="date" min={startDate} value={endDate} aria-label="結束月份（可選年份）" onChange={(event) => setEndDate(event.target.value)} /></label>
  </div>;
}

function AutoSavePlanEditor({ plan, busy, onSave }: { plan: Plan; busy: boolean; onSave: (update: PlanSettingsUpdate) => Promise<boolean> }) {
  const savedDraft = () => ({
    planName: plan.planName,
    monthlyFee: String(plan.monthlyFee),
    paymentDay: String(plan.paymentDay),
    startDate: monthToDateInput(plan.startMonth),
    endDate: monthToDateInput(plan.endMonth),
  });
  const [draft, setDraft] = useState(savedDraft);

  useEffect(() => {
    setDraft(savedDraft());
  }, [plan.id, plan.planName, plan.monthlyFee, plan.paymentDay, plan.startMonth, plan.endMonth]);

  async function save(update: PlanSettingsUpdate) {
    const saved = await onSave(update);
    if (!saved) setDraft(savedDraft());
  }

  function changePlanName(planName: string) {
    setDraft((current) => ({ ...current, planName }));
    if (planName !== plan.planName) void save({ planName });
  }

  function saveMonthlyFee() {
    const monthlyFee = Math.round(Number(draft.monthlyFee));
    if (!draft.monthlyFee || !Number.isFinite(monthlyFee) || monthlyFee < 0) {
      setDraft((current) => ({ ...current, monthlyFee: String(plan.monthlyFee) }));
      return;
    }
    if (monthlyFee !== plan.monthlyFee) void save({ monthlyFee });
  }

  function savePaymentDay() {
    const paymentDay = Math.round(Number(draft.paymentDay));
    if (!draft.paymentDay || !Number.isFinite(paymentDay) || paymentDay < 1 || paymentDay > 28) {
      setDraft((current) => ({ ...current, paymentDay: String(plan.paymentDay) }));
      return;
    }
    if (paymentDay !== plan.paymentDay) void save({ paymentDay });
  }

  function changeStartDate(startDate: string) {
    const endDate = draft.endDate && draft.endDate < startDate ? "" : draft.endDate;
    setDraft((current) => ({ ...current, startDate, endDate }));
    if (!startDate) return;
    const update: PlanSettingsUpdate = { startMonth: dateInputToMonth(startDate) };
    if (endDate !== draft.endDate) update.endMonth = null;
    void save(update);
  }

  function changeEndDate(endDate: string) {
    setDraft((current) => ({ ...current, endDate }));
    void save({ endMonth: dateInputToMonth(endDate) || null });
  }

  return <div className="plan-editor" aria-label="方案設定自動儲存">
    <label><span>方案名稱</span><select value={draft.planName} required disabled={busy} onChange={(event) => changePlanName(event.target.value)}><option value="" disabled>{monthlyPlanRules.some((rule) => rule.name === plan.planName) ? "選擇既有方案" : `請重新選擇（目前：${plan.planName}）`}</option>{monthlyPlanRules.map((rule) => <option key={rule.name} value={rule.name}>{rule.name}｜{rule.description}</option>)}</select></label>
    <div><label><span>月費</span><input type="number" min="0" step="100" required disabled={busy} value={draft.monthlyFee} onChange={(event) => setDraft((current) => ({ ...current, monthlyFee: event.target.value }))} onBlur={saveMonthlyFee} /></label><label><span>收款日</span><input type="number" min="1" max="28" required disabled={busy} value={draft.paymentDay} onChange={(event) => setDraft((current) => ({ ...current, paymentDay: event.target.value }))} onBlur={savePaymentDay} /></label></div>
    <div className="plan-period-fields">
      <label><span>開始月份</span><input type="date" value={draft.startDate} required disabled={busy} aria-label="開始月份（可選年份）" onChange={(event) => changeStartDate(event.target.value)} /></label>
      <label><span>結束月份（選填）</span><input type="date" min={draft.startDate} value={draft.endDate} disabled={busy} aria-label="結束月份（可選年份）" onChange={(event) => changeEndDate(event.target.value)} /></label>
    </div>
    <p className="plan-period-note">合作狀態依月份自動顯示；合作期間內回看皆會顯示「合作中」。</p>
    <small className="plan-autosave-note" aria-live="polite">{busy ? "自動儲存中…" : "欄位變更後自動儲存"}</small>
  </div>;
}

function setMonthYear(value: string, year: number) {
  return `${year}-${value.slice(5, 7)}`;
}

export default function MonthlyDashboard({ displayName }: { displayName: string }) {
  const monthTabsRef = useRef<HTMLDivElement>(null);
  const monthDragRef = useRef({ active: false, pointerId: -1, startX: 0, scrollLeft: 0, moved: false });
  const markingViewedRef = useRef<Set<string>>(new Set());
  const [month, setMonth] = useState(currentMonth);
  const [monthSelected, setMonthSelected] = useState(true);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createStartMonth, setCreateStartMonth] = useState(currentMonth);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [quotaDraft, setQuotaDraft] = useState<Numbers>({});
  const [quotaDirty, setQuotaDirty] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [contactDraft, setContactDraft] = useState("");
  const [contactEditing, setContactEditing] = useState(false);
  const [copiedContactId, setCopiedContactId] = useState<string | null>(null);
  const [summaryFilter, setSummaryFilter] = useState<SummaryFilter | null>(null);
  const [yearlySummary, setYearlySummary] = useState<YearlySummary>({ year: currentMonth().slice(0, 4), newCount: 0, activeCount: 0, pausedCount: 0, endedCount: 0, unpaidCount: 0 });
  const [yearlyRecords, setYearlyRecords] = useState<YearlyRecord[]>([]);

  const load = useCallback(async () => {
    setMessage("");
    try {
      const response = await fetch(`/api/monthly-plans?month=${encodeURIComponent(month)}`, { headers: { accept: "application/json" } });
      const payload = await response.json() as { plans?: ApiPlan[]; yearlySummary?: YearlySummary; yearlyRecords?: YearlyRecord[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "無法載入月方案");
      const nextPlans = (payload.plans || []).map((plan) => {
        const deliveries = parseServiceDeliveries(plan.dueDatesJson);
        return {
          ...plan,
          quotas: parseNumbers(plan.quotasJson),
          usage: parseNumbers(plan.usageJson),
          ...deliveries,
          paymentStatus: plan.paymentStatus || "unpaid",
        };
      });
      setPlans(nextPlans);
      if (payload.yearlySummary) setYearlySummary(payload.yearlySummary);
      setYearlyRecords(payload.yearlyRecords || []);
      const requestedPlanId = new URLSearchParams(window.location.search).get("plan");
      setSelectedId((current) => {
        if (current && nextPlans.some((plan) => plan.id === current)) return current;
        return requestedPlanId && nextPlans.some((plan) => plan.id === requestedPlanId) ? requestedPlanId : null;
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "無法載入月方案。");
    }
  }, [month]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setDeleteArmed(false); }, [selectedId]);
  useEffect(() => { setSummaryFilter(null); }, [month]);
  useEffect(() => {
    const tabs = monthTabsRef.current;
    if (!tabs || !monthSelected) return;
    let frame = 0;
    const revealSelectedMonth = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const activeMonth = tabs.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!activeMonth) return;
        const tabsRect = tabs.getBoundingClientRect();
        const activeRect = activeMonth.getBoundingClientRect();
        const activeCenter = activeRect.left - tabsRect.left + tabs.scrollLeft + activeRect.width / 2;
        tabs.scrollTo({ left: Math.max(0, activeCenter - tabs.clientWidth / 2), behavior: "auto" });
      });
    };
    revealSelectedMonth();
    const handleMonthWheel = (event: globalThis.WheelEvent) => {
      if (tabs.scrollWidth <= tabs.clientWidth) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      tabs.scrollLeft += delta;
    };
    tabs.addEventListener("wheel", handleMonthWheel, { passive: false });
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(revealSelectedMonth);
    resizeObserver?.observe(tabs);
    return () => {
      window.cancelAnimationFrame(frame);
      tabs.removeEventListener("wheel", handleMonthWheel);
      resizeObserver?.disconnect();
    };
  }, [monthSelected, month]);

  const selected = plans.find((plan) => plan.id === selectedId) || null;
  const selectedNextDelivery = selected ? nextProductionDelivery(selected.dueDates, selected.deliveryStatuses) : null;
  useEffect(() => {
    if (!selected || selected.viewedAt || selected.status !== "new" || markingViewedRef.current.has(selected.id)) return;
    const planId = selected.id;
    const viewedAt = new Date().toISOString();
    markingViewedRef.current.add(planId);
    setPlans((current) => current.map((plan) => plan.id === planId ? { ...plan, viewedAt } : plan));
    fetch(`/api/monthly-plans/${encodeURIComponent(planId)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ markViewed: true }),
    }).then((response) => {
      if (!response.ok) throw new Error("無法更新已讀狀態");
      window.dispatchEvent(new Event("sam-admin-unread-updated"));
    }).catch(() => {
      setMessage("已開啟月方案，但未讀數量暫時無法更新，請稍後再試。");
    }).finally(() => {
      markingViewedRef.current.delete(planId);
    });
  }, [selected]);
  useEffect(() => {
    setQuotaDraft(selected ? { ...selected.quotas } : {});
    setQuotaDirty(false);
  }, [selected?.id, selected?.quotas]);
  useEffect(() => {
    setNameDraft(selected?.clientName || "");
    setContactDraft(selected?.contact || "");
    setContactEditing(false);
  }, [selected?.id, selected?.clientName, selected?.contact]);
  const monthlySummary = {
    newCount: plans.filter((plan) => plan.status === "new").length,
    activeCount: plans.filter((plan) => plan.status === "active").length,
    pausedCount: plans.filter((plan) => plan.status === "paused").length,
    endedCount: plans.filter((plan) => plan.status === "ended").length,
    unpaidCount: plans.filter((plan) => plan.paymentStatus !== "paid" && plan.status !== "ended").length,
  };
  const displayedSummary = monthSelected ? monthlySummary : yearlySummary;
  const { newCount, activeCount, pausedCount, endedCount, unpaidCount } = displayedSummary;
  const yearlyDetailTotal = summaryFilter === "new" ? newCount
    : summaryFilter === "active" ? activeCount
      : summaryFilter === "paused" ? pausedCount
        : summaryFilter === "ended" ? endedCount
          : summaryFilter === "unpaid" ? unpaidCount : 0;
  const yearlyDetailItems = (() => {
    if (!summaryFilter) return [] as YearlyDetailItem[];
    if (monthSelected) {
      return plans.filter((plan) => summaryFilter === "unpaid"
        ? plan.paymentStatus !== "paid" && plan.status !== "ended"
        : plan.status === summaryFilter).map((plan) => {
        const nextDelivery = nextProductionDelivery(plan.dueDates, plan.deliveryStatuses);
        return {
          planId: plan.id,
          clientName: plan.clientName,
          planName: plan.planName,
          targetMonth: month,
          status: plan.status,
          paymentStatus: plan.paymentStatus,
          nextDeliveryDate: nextDelivery?.[1] || "",
          nextDeliveryService: nextDelivery?.[0] || "",
        };
      }).sort((a, b) => a.clientName.localeCompare(b.clientName, "zh-Hant"));
    }
    return yearlyRecords.flatMap((record) => {
      if (!record.month || !record.month.startsWith(`${yearlySummary.year}-`) || record.month < record.startMonth || (record.endMonth && record.month > record.endMonth)) return [];
      const matches = summaryFilter === "unpaid"
        ? record.paymentStatus !== "paid" && record.status !== "ended"
        : record.status === summaryFilter;
      if (!matches) return [];
      const nextDelivery = nextProductionDelivery(record.dueDates, record.deliveryStatuses);
      return [{
        planId: record.planId,
        clientName: record.clientName,
        planName: record.planName,
        targetMonth: record.month,
        status: record.status,
        paymentStatus: record.paymentStatus || "unpaid",
        nextDeliveryDate: nextDelivery?.[1] || "",
        nextDeliveryService: nextDelivery?.[0] || "",
      }];
    }).sort((a, b) => b.targetMonth.localeCompare(a.targetMonth) || a.clientName.localeCompare(b.clientName, "zh-Hant"));
  })();
  const yearlyDetailGroups = (() => {
    if (!summaryFilter || yearlyDetailItems.length === 0) return [] as YearlyDetailGroup[];
    if (monthSelected) return [{ month, items: yearlyDetailItems }];
    const grouped = new Map<string, YearlyDetailItem[]>();
    yearlyDetailItems.forEach((item) => grouped.set(item.targetMonth, [...(grouped.get(item.targetMonth) || []), item]));
    return Array.from(grouped, ([groupMonth, items]) => ({ month: groupMonth, items }))
      .sort((a, b) => b.month.localeCompare(a.month));
  })();
  const selectedYear = Number(month.slice(0, 4));
  const monthTabs = Array.from({ length: 12 }, (_, index) => `${selectedYear}-${String(index + 1).padStart(2, "0")}`);

  function openCreatePlan() {
    setCreateStartMonth(month);
    setCreateOpen(true);
  }

  function toggleSummaryFilter(filter: SummaryFilter) {
    setSummaryFilter((current) => current === filter ? null : filter);
  }

  function selectMonth(value: string) {
    setSummaryFilter(null);
    if (monthSelected && month === value) {
      setMonthSelected(false);
      return;
    }
    if (month !== value) setMonth(value);
    setMonthSelected(true);
  }

  function startMonthDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const tabs = monthTabsRef.current;
    if (!tabs || tabs.scrollWidth <= tabs.clientWidth) return;
    monthDragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      scrollLeft: tabs.scrollLeft,
      moved: false,
    };
  }

  function moveMonthDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const tabs = monthTabsRef.current;
    const drag = monthDragRef.current;
    if (!tabs || !drag.active || drag.pointerId !== event.pointerId) return;
    const distance = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(distance) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      tabs.setPointerCapture(event.pointerId);
    }
    tabs.classList.add("is-dragging");
    tabs.scrollLeft = drag.scrollLeft - distance;
    event.preventDefault();
  }

  function endMonthDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const tabs = monthTabsRef.current;
    const drag = monthDragRef.current;
    if (!tabs || !drag.active || drag.pointerId !== event.pointerId) return;
    drag.active = false;
    if (tabs.hasPointerCapture(event.pointerId)) tabs.releasePointerCapture(event.pointerId);
    tabs.classList.remove("is-dragging");
    if (drag.moved) window.setTimeout(() => { monthDragRef.current.moved = false; }, 0);
  }

  function cancelMonthDrag(event: ReactPointerEvent<HTMLDivElement>) {
    endMonthDrag(event);
    monthDragRef.current.moved = false;
  }

  function openYearlyPlan(item: YearlyDetailItem) {
    setSelectedId(item.planId);
    setMonthSelected(true);
    if (month !== item.targetMonth) setMonth(item.targetMonth);
  }

  async function send(url: string, init: RequestInit, reloadAfter = true) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(url, { ...init, headers: { "content-type": "application/json", accept: "application/json", ...(init.headers || {}) } });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || "儲存失敗");
      if (reloadAfter) await load();
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "儲存失敗。");
      return false;
    } finally { setBusy(false); }
  }

  async function createPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quotas = Object.fromEntries(services.map((service) => [service, Number(form.get(`quota:${service}`) || 0)]).filter(([, value]) => Number(value) > 0));
    const ok = await send("/api/monthly-plans", {
      method: "POST",
      body: JSON.stringify({
        clientName: form.get("clientName"), company: form.get("company"), contact: form.get("contact"),
        planName: form.get("planName"), monthlyFee: Number(form.get("monthlyFee")),
        startMonth: dateInputToMonth(form.get("startDate")), endMonth: dateInputToMonth(form.get("endDate")) || null,
        paymentDay: Number(form.get("paymentDay")), quotas,
      }),
    });
    if (ok) setCreateOpen(false);
  }

  async function updateUsage(service: string, delta: number) {
    if (!selected) return;
    const usage = { ...selected.usage, [service]: Math.max(0, (selected.usage[service] || 0) + delta) };
    setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, usage } : plan));
    await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}/cycle`, { method: "PATCH", body: JSON.stringify({ month, usage }) });
  }

  async function updatePayment(plan: Plan, paymentStatus: PaymentStatus) {
    const previousStatus = plan.paymentStatus;
    setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, paymentStatus } : item));
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(plan.id)}/cycle`, { method: "PATCH", body: JSON.stringify({ month, paymentStatus }) });
    if (!updated) {
      setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, paymentStatus: previousStatus } : item));
    }
  }

  async function updateMonthStatus(plan: Plan, status: PlanStatus) {
    const previousStatus = plan.status;
    setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, status } : item));
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(plan.id)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month, status }),
    });
    if (!updated) {
      setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, status: previousStatus } : item));
    }
  }

  async function updateYearlyStatus(item: YearlyDetailItem, status: PlanStatus) {
    await send(`/api/monthly-plans/${encodeURIComponent(item.planId)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month: item.targetMonth, status }),
    });
  }

  async function updateYearlyPayment(item: YearlyDetailItem, paymentStatus: PaymentStatus) {
    await send(`/api/monthly-plans/${encodeURIComponent(item.planId)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month: item.targetMonth, paymentStatus }),
    });
  }

  function addQuotaService(service: string) {
    if (!service || Object.prototype.hasOwnProperty.call(quotaDraft, service)) return;
    setQuotaDraft((current) => ({ ...current, [service]: 1 }));
    setQuotaDirty(true);
  }

  function updateQuota(service: string, amount: number) {
    setQuotaDraft((current) => ({ ...current, [service]: Math.min(999, Math.max(1, Math.round(amount) || 1)) }));
    setQuotaDirty(true);
  }

  function removeQuotaService(service: string) {
    if (!selected) return;
    const hasCurrentRecords = (selected.usage[service] || 0) > 0 || Boolean(selected.dueDates[service]) || selected.prices[service] !== null && selected.prices[service] !== undefined;
    if (hasCurrentRecords && !window.confirm(`${service}已有本月使用量或交期，確定仍要移除嗎？`)) return;
    setQuotaDraft((current) => {
      const next = { ...current };
      delete next[service];
      return next;
    });
    setQuotaDirty(true);
  }

  async function saveQuotas() {
    if (!selected) return;
    if (!Object.keys(quotaDraft).length) {
      setMessage("請至少保留一個服務項目。");
      return;
    }
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ quotas: quotaDraft, effectiveMonth: month }),
    });
    if (updated) setQuotaDirty(false);
  }

  async function updateDueDate(service: string, dueDate: string) {
    if (!selected) return;
    const previousDueDates = selected.dueDates;
    const previousDeliveryStatuses = selected.deliveryStatuses;
    const dueDates = { ...selected.dueDates };
    const deliveryStatuses = { ...selected.deliveryStatuses, [service]: selected.deliveryStatuses[service] || "production" as DeliveryStatus };
    if (dueDate) dueDates[service] = dueDate;
    else delete dueDates[service];
    setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, dueDates, deliveryStatuses } : plan));
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month, serviceDeliveries: serviceDeliveryPayload(dueDates, deliveryStatuses, selected.prices) }),
    });
    if (!updated) {
      setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, dueDates: previousDueDates, deliveryStatuses: previousDeliveryStatuses } : plan));
    }
  }

  async function updateDeliveryStatus(service: string, status: DeliveryStatus) {
    if (!selected) return;
    const previousDeliveryStatuses = selected.deliveryStatuses;
    const deliveryStatuses = { ...selected.deliveryStatuses, [service]: status };
    setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, deliveryStatuses } : plan));
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month, serviceDeliveries: serviceDeliveryPayload(selected.dueDates, deliveryStatuses, selected.prices) }),
    });
    if (!updated) {
      setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, deliveryStatuses: previousDeliveryStatuses } : plan));
    }
  }

  async function updateServicePrice(service: string, value: string) {
    if (!selected) return;
    const numericValue = value.trim() === "" ? null : Number(value);
    if (numericValue !== null && (!Number.isFinite(numericValue) || numericValue < 0 || numericValue > 99_999_999)) {
      setMessage("請輸入正確的服務價格。");
      return;
    }
    const previousPrices = selected.prices;
    const prices = { ...selected.prices };
    if (numericValue === null) delete prices[service];
    else prices[service] = Math.round(numericValue);
    setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, prices } : plan));
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month, serviceDeliveries: serviceDeliveryPayload(selected.dueDates, selected.deliveryStatuses, prices) }),
    });
    if (!updated) {
      setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, prices: previousPrices } : plan));
    }
  }

  async function importMonthlyQuote(items: QuoteImportItem[]) {
    if (!selected || busy || items.length === 0) return false;
    const nextQuotas = { ...quotaDraft };
    const existingServiceNames = new Map(Object.keys(nextQuotas).map((service) => [quoteServiceKey(service), service]));
    const prices = { ...selected.prices };
    items.forEach((item) => {
      const key = quoteServiceKey(item.service);
      let service = existingServiceNames.get(key);
      if (!service && Object.keys(nextQuotas).length < 30) {
        service = item.service;
        nextQuotas[service] = 1;
        existingServiceNames.set(key, service);
      }
      if (service) prices[service] = item.price;
    });
    setQuotaDraft(nextQuotas);
    setQuotaDirty(true);
    setPlans((current) => current.map((plan) => plan.id === selected.id ? { ...plan, prices } : plan));
    const quotasSaved = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ quotas: nextQuotas, effectiveMonth: month }),
    }, false);
    if (!quotasSaved) return false;
    const pricesSaved = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}/cycle`, {
      method: "PATCH",
      body: JSON.stringify({ month, serviceDeliveries: serviceDeliveryPayload(selected.dueDates, selected.deliveryStatuses, prices) }),
    });
    if (!pricesSaved) {
      await load();
      return false;
    }
    setQuotaDirty(false);
    return true;
  }

  async function updatePlanSettings(planId: string, update: PlanSettingsUpdate) {
    return send(`/api/monthly-plans/${encodeURIComponent(planId)}`, {
      method: "PATCH",
      body: JSON.stringify(update),
    });
  }

  async function copyPlanContact(plan: Plan) {
    if (!plan.contact) return;
    try {
      await navigator.clipboard.writeText(plan.contact);
      setCopiedContactId(plan.id);
      window.setTimeout(() => setCopiedContactId((current) => current === plan.id ? null : current), 1800);
    } catch {
      setMessage("無法自動複製，請手動選取聯絡方式。");
    }
  }

  async function savePlanContact() {
    if (!selected) return;
    const clientName = nameDraft.trim();
    if (!clientName) {
      setMessage("客戶名稱不可空白。");
      return;
    }
    const updated = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ clientName, contact: contactDraft.trim() }),
    });
    if (updated) setContactEditing(false);
  }

  function handlePlanContactBlur(event: ReactFocusEvent<HTMLFormElement>) {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    if (nextTarget instanceof HTMLElement && nextTarget.dataset.clientEditCancel === "true") return;
    void savePlanContact();
  }

  async function deletePlan() {
    if (!selected) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    const deleted = await send(`/api/monthly-plans/${encodeURIComponent(selected.id)}`, { method: "DELETE" });
    if (deleted) setSelectedId(null);
  }

  return (
    <main className="inquiry-app monthly-app">
      <AdminSidebar active="monthly" displayName={displayName} />

      <section className="inquiry-main monthly-main">
        <header className="admin-header monthly-header">
          <div><p>固定合作管理</p><h1>月方案</h1><span className="admin-header-subtitle">每月只看額度、交期與收款，快速掌握進度。</span></div>
          <div className="monthly-header-actions"><button className="primary-admin-button" type="button" onClick={openCreatePlan}>新增月方案</button></div>
        </header>
        {message && <div className="admin-sync-note" role="status">{message}</div>}
        <nav className="inquiry-month-tabs-panel" aria-label="選擇月份">
          <div className="inquiry-month-year-switcher">
            <button type="button" onClick={() => setMonth(setMonthYear(month, selectedYear - 1))}>上一年</button>
            <strong>{selectedYear} 年</strong>
            <button type="button" onClick={() => setMonth(setMonthYear(month, selectedYear + 1))}>下一年</button>
          </div>
          <div
            ref={monthTabsRef}
            className="inquiry-month-tabs"
            role="tablist"
            aria-label={`${selectedYear} 年月份`}
            onPointerDown={startMonthDrag}
            onPointerMove={moveMonthDrag}
            onPointerUp={endMonthDrag}
            onPointerCancel={cancelMonthDrag}
            onClickCapture={(event) => {
              if (!monthDragRef.current.moved) return;
              event.preventDefault();
              event.stopPropagation();
              monthDragRef.current.moved = false;
            }}
          >
            {monthTabs.map((value, index) => <button
              key={value}
              className={monthSelected && month === value ? "is-active" : ""}
              type="button"
              role="tab"
              aria-selected={monthSelected && month === value}
              onClick={() => selectMonth(value)}
            >{index + 1} 月</button>)}
          </div>
        </nav>
        <section className="monthly-metrics" aria-label="月方案摘要">
          <button className={`is-new ${summaryFilter === "new" ? "is-active" : ""}`.trim()} type="button" aria-pressed={summaryFilter === "new"} onClick={() => toggleSummaryFilter("new")}><span>新需求</span><strong>{newCount}</strong><small>{monthSelected ? "查看本月明細" : "查看全年明細"}</small></button>
          <button className={summaryFilter === "active" ? "is-active" : ""} type="button" aria-pressed={summaryFilter === "active"} onClick={() => toggleSummaryFilter("active")}><span>進行中</span><strong>{activeCount}</strong><small>{monthSelected ? "查看本月明細" : "查看全年明細"}</small></button>
          <button className={`is-paused ${summaryFilter === "paused" ? "is-active" : ""}`.trim()} type="button" aria-pressed={summaryFilter === "paused"} onClick={() => toggleSummaryFilter("paused")}><span>暫緩</span><strong>{pausedCount}</strong><small>{monthSelected ? "查看本月明細" : "查看全年明細"}</small></button>
          <button className={`is-ended ${summaryFilter === "ended" ? "is-active" : ""}`.trim()} type="button" aria-pressed={summaryFilter === "ended"} onClick={() => toggleSummaryFilter("ended")}><span>已結束</span><strong>{endedCount}</strong><small>{monthSelected ? "查看本月明細" : "查看全年明細"}</small></button>
          <button className={`${unpaidCount ? "is-alert " : ""}${summaryFilter === "unpaid" ? "is-active" : ""}`.trim()} type="button" aria-pressed={summaryFilter === "unpaid"} onClick={() => toggleSummaryFilter("unpaid")}><span>待收款</span><strong>{unpaidCount}</strong><small>{monthSelected ? "查看本月明細" : "查看全年明細"}</small></button>
        </section>

        <section className="monthly-panel">
          <div className="monthly-panel-heading"><div><h2>{summaryFilter ? `${monthSelected ? `${Number(month.slice(5))} 月` : "全年"}${summaryFilterLabels[summaryFilter]}明細` : monthSelected ? `${monthLabel(month)}合作方案` : "全年統計"}</h2><span>{summaryFilter ? `${yearlyDetailTotal} ${monthSelected ? "個方案" : "筆紀錄"}` : monthSelected ? `${plans.length} 個方案` : "點選狀態查看案件"}</span></div>{summaryFilter && <button type="button" onClick={() => setSummaryFilter(null)}>{monthSelected ? "返回月份清單" : "返回全年統計"}</button>}</div>
          {summaryFilter ? (yearlyDetailItems.length ? <div className={`yearly-detail-groups${monthSelected ? " is-month" : ""}`}>
            {yearlyDetailGroups.map((group) => <section className="yearly-detail-month" key={group.month}>
              {!monthSelected && <header className="yearly-detail-month-heading"><h3>{Number(group.month.slice(5))} 月</h3><span>{group.items.length} 筆</span></header>}
              <div className="yearly-detail-list">
                {group.items.map((item) => <article
                  className="yearly-detail-row"
                  key={`${item.planId}:${item.targetMonth}`}
                  tabIndex={0}
                  aria-label={`開啟${item.clientName}${Number(item.targetMonth.slice(5))}月月方案編輯`}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("select")) return;
                    openYearlyPlan(item);
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                    event.preventDefault();
                    openYearlyPlan(item);
                  }}
                >
                  <div className="monthly-client"><i>{item.clientName.slice(0, 1)}</i><span><strong>{item.clientName}</strong><small>{item.planName}</small></span></div>
                  <label className="yearly-status-select"><small>合作狀態</small><select className={`plan-status-select ${item.status}`} value={item.status} disabled={busy} onChange={(event) => updateYearlyStatus(item, event.target.value as PlanStatus)} aria-label={`${item.clientName}${item.targetMonth}合作狀態`}>{(Object.keys(planLabels) as PlanStatus[]).map((status) => <option key={status} value={status}>{planLabels[status]}</option>)}</select></label>
                  <div className="yearly-next-delivery"><small>最近交期</small><strong>{item.nextDeliveryDate || "尚未安排"}</strong><em>{item.nextDeliveryService || "可在服務項目設定"}</em></div>
                  <label className={`yearly-payment-select is-${item.paymentStatus}`}><small>收款狀態</small><select value={item.paymentStatus} disabled={busy} onChange={(event) => updateYearlyPayment(item, event.target.value as PaymentStatus)} aria-label={`${item.clientName}${item.targetMonth}收款狀態`}>{(Object.keys(paymentLabels) as PaymentStatus[]).map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}</select></label>
                </article>)}
              </div>
            </section>)}
          </div> : <div className="monthly-empty"><span>◎</span><h3>{monthSelected ? "本月沒有符合的案件" : "全年沒有符合的紀錄"}</h3><p>{monthSelected ? "可點選其他狀態，或返回月份清單。" : "可點選其他狀態，或選擇月份查看當月案件。"}</p></div>) : monthSelected ? (plans.length ? <div className="monthly-list">
            {plans.map((plan) => {
              const scheduledServices = Object.entries(plan.dueDates).filter(([, date]) => date).sort((a, b) => a[1].localeCompare(b[1]));
              const nextDelivery = nextProductionDelivery(plan.dueDates, plan.deliveryStatuses);
              const quotaTotal = Object.values(plan.quotas).reduce((sum, value) => sum + value, 0);
              const usedTotal = Object.values(plan.usage).reduce((sum, value) => sum + value, 0);
              return <article
                className="monthly-row unified-case-row"
                key={plan.id}
                tabIndex={0}
                aria-label={`開啟${plan.clientName}月方案編輯`}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("select, label, input, button, a")) return;
                  setSelectedId(plan.id);
                }}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                  event.preventDefault();
                  setSelectedId(plan.id);
                }}
              >
                <div className="monthly-client unified-case-client"><i>{plan.clientName.slice(0, 1)}</i><span><strong>{plan.clientName}</strong><small>{plan.company || "個人委託"}</small></span></div>
                <span className="unified-case-field unified-case-primary"><small>方案</small><strong>{plan.planName}</strong><em>{money.format(plan.monthlyFee)}／月</em></span>
                <span className="unified-case-field unified-case-secondary"><small>本月額度</small><strong>{usedTotal}／{quotaTotal || "—"}</strong><em>{scheduledServices.length} 項已排交期</em></span>
                <span className="unified-case-field unified-case-delivery"><small>最近交期</small><strong>{nextDelivery?.[1] || "尚未安排"}</strong><em>{nextDelivery?.[0] || "可在服務項目設定"}</em></span>
                <label className={`monthly-row-payment unified-case-field unified-case-payment is-${plan.paymentStatus}`}><small>收款狀態</small><select value={plan.paymentStatus} disabled={busy} onChange={(event) => updatePayment(plan, event.target.value as PaymentStatus)} aria-label={`${plan.clientName}本月收款狀態`}>{(Object.keys(paymentLabels) as PaymentStatus[]).map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}</select><em>每月 {plan.paymentDay} 日</em></label>
                <div className="unified-case-actions"><select className={`plan-status-select unified-case-status-select ${plan.status}`} value={plan.status} disabled={busy} onChange={(event) => updateMonthStatus(plan, event.target.value as PlanStatus)} aria-label={`${plan.clientName}${monthLabel(month)}合作狀態`}>{(Object.keys(planLabels) as PlanStatus[]).map((status) => <option key={status} value={status}>{planLabels[status]}</option>)}</select></div>
              </article>;
            })}
          </div> : <div className="monthly-empty"><span>◎</span><h3>這個月份還沒有月方案</h3><p>按「新增月方案」直接輸入客戶資料即可建立。</p><button type="button" onClick={openCreatePlan}>新增第一個方案</button></div>) : <div className="monthly-empty yearly-overview-empty"><span>◎</span><h3>目前顯示全年統計</h3><p>點選上方狀態查看全年案件，或選擇月份查看當月清單。</p></div>}
        </section>
      </section>

      {createOpen && <div className="monthly-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateOpen(false); }}>
        <form className="monthly-modal" onSubmit={createPlan}>
          <header><div><span>月方案</span><h2>新增合作方案</h2></div><button type="button" aria-label="關閉" onClick={() => setCreateOpen(false)}>×</button></header>
          <div className="monthly-form-grid">
            <label><span>客戶名稱</span><input name="clientName" required maxLength={80} placeholder="例如：王小姐" /></label>
            <label><span>品牌／公司（選填）</span><input name="company" maxLength={120} placeholder="可留空" /></label>
            <label className="wide"><span>聯絡方式（選填）</span><input name="contact" maxLength={180} placeholder="LINE、電話或 Email" /></label>
            <label><span>方案名稱</span><select name="planName" required defaultValue=""><option value="" disabled>選擇既有方案</option>{monthlyPlanRules.map((rule) => <option key={rule.name} value={rule.name}>{rule.name}｜{rule.description}</option>)}</select></label>
            <label><span>每月費用</span><input name="monthlyFee" required type="number" min="0" step="100" placeholder="30000" /></label>
            <PlanPeriodDateFields startMonth={createStartMonth} />
            <label><span>每月收款日</span><input name="paymentDay" required type="number" min="1" max="28" defaultValue="5" /></label>
          </div>
          <fieldset className="quota-editor"><legend>每月服務額度 <small>只填有包含的項目</small></legend><div>{services.map((service) => <label key={service}><span>{service}</span><input name={`quota:${service}`} type="number" min="0" max="999" defaultValue="0" aria-label={`${service}每月額度`} /></label>)}</div></fieldset>
          <footer><button type="button" onClick={() => setCreateOpen(false)}>取消</button><button type="submit" disabled={busy}>{busy ? "建立中…" : "建立方案"}</button></footer>
        </form>
      </div>}

      {selected && <div className="monthly-overlay drawer-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedId(null); }}>
        <aside className="monthly-drawer unified-case-drawer" aria-label={`${selected.clientName}月方案內容`}>
          <header className="unified-drawer-header"><div><span>月方案</span><h2>{selected.clientName}</h2><p>{monthLabel(month)}・{selected.company || "個人委託"}</p></div><button type="button" aria-label="關閉" onClick={() => setSelectedId(null)}>×</button></header>
          <div className="unified-drawer-body">
          <section className="drawer-common-controls unified-drawer-summary" aria-label="月方案快速管理">
            <label className="drawer-field">
              <span>案件狀態</span>
              <select className={`plan-status-select ${selected.status}`} value={selected.status} disabled={busy} onChange={(event) => updateMonthStatus(selected, event.target.value as PlanStatus)} aria-label={`${selected.clientName}${monthLabel(month)}案件狀態`}>{(Object.keys(planLabels) as PlanStatus[]).map((status) => <option key={status} value={status}>{planLabels[status]}</option>)}</select>
            </label>
            <div className="drawer-field drawer-readonly"><span>最近交期</span><strong>{selectedNextDelivery?.[1] || "尚未安排"}</strong></div>
            <label className={`drawer-field drawer-payment is-${selected.paymentStatus}`}>
              <span>收款狀態</span>
              <select value={selected.paymentStatus} disabled={busy} onChange={(event) => updatePayment(selected, event.target.value as PaymentStatus)} aria-label={`${selected.clientName}本月收款狀態`}>
                {(Object.keys(paymentLabels) as PaymentStatus[]).map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}
              </select>
            </label>
          </section>
          <section className="drawer-section drawer-contact-summary unified-drawer-section">
            <div className="drawer-title unified-drawer-section-heading"><div><span>客戶資料</span><h3>名稱與聯絡方式</h3></div><button className="drawer-contact-edit" type="button" data-client-edit-cancel={contactEditing ? "true" : undefined} disabled={busy} onClick={() => {
              if (contactEditing) {
                setNameDraft(selected.clientName);
                setContactDraft(selected.contact || "");
              }
              setContactEditing((current) => !current);
            }}>{contactEditing ? "取消" : "編輯"}</button></div>
            <button className={`drawer-contact-copy unified-contact-card${copiedContactId === selected.id ? " is-copied" : ""}`} type="button" disabled={!selected.contact} onClick={() => copyPlanContact(selected)} title={selected.contact ? "點擊複製聯絡方式" : "尚未填寫聯絡方式"}><span>{selected.contact || "尚未填寫"}</span><small aria-live="polite">{copiedContactId === selected.id ? "已複製" : selected.contact ? "點擊複製" : "尚未填寫"}</small></button>
            {contactEditing && <form className="drawer-contact-editor" onSubmit={(event) => { event.preventDefault(); void savePlanContact(); }} onBlur={handlePlanContactBlur}><label><span>客戶名稱</span><input value={nameDraft} required maxLength={100} onChange={(event) => setNameDraft(event.target.value)} placeholder="輸入客戶名稱" aria-label="編輯客戶名稱" /></label><label><span>聯絡方式</span><input value={contactDraft} maxLength={180} onChange={(event) => setContactDraft(event.target.value)} placeholder="LINE、電話或 Email" aria-label="編輯聯絡方式" /></label><small className="client-editor-note">離開欄位後自動儲存</small></form>}
          </section>
          <section className="drawer-section service-editor-section unified-drawer-section"><div className="drawer-title unified-drawer-section-heading"><div><span>本月使用量、交付日期與狀態</span><h3>服務項目</h3></div>
            <label className="add-service-select"><span>新增服務</span><select value="" disabled={busy || services.every((service) => Object.prototype.hasOwnProperty.call(quotaDraft, service))} onChange={(event) => addQuotaService(event.target.value)} aria-label="新增服務項目"><option value="">＋ 新增服務</option>{services.filter((service) => !Object.prototype.hasOwnProperty.call(quotaDraft, service)).map((service) => <option key={service} value={service}>{service}</option>)}</select></label>
          </div>
            <div className="service-quota-list">{Object.keys(quotaDraft).length ? Object.entries(quotaDraft).map(([service, quota]) => {
              const savedService = Object.prototype.hasOwnProperty.call(selected.quotas, service);
              const deliveryStatus = selected.deliveryStatuses[service] || "production";
              return <article className={`monthly-service-card unified-service-card is-${deliveryStatus}`} key={service}>
                <div className="unified-service-heading"><strong>{service}</strong><button className="remove-service-button" type="button" disabled={busy} onClick={() => removeQuotaService(service)}>移除</button></div>
                <div className="service-controls unified-service-controls">
                  <label className="quota-input"><span>每月額度</span><input type="number" min="1" max="999" value={quota} onChange={(event) => updateQuota(service, Number(event.target.value))} aria-label={`${service}每月額度`} /></label>
                  <div className="service-usage"><span>本月已用</span>{savedService ? <span className="counter"><button type="button" disabled={busy || !(selected.usage[service] || 0)} onClick={() => updateUsage(service, -1)}>−</button><b>{selected.usage[service] || 0}</b><button type="button" disabled={busy} onClick={() => updateUsage(service, 1)}>＋</button></span> : <small>儲存後可使用</small>}</div>
                  <label className="service-price"><span>價格</span><input key={`${selected.id}:${month}:${service}:${selected.prices[service] ?? ""}`} type="number" min="0" max="99999999" step="100" inputMode="numeric" defaultValue={savedService ? selected.prices[service] ?? "" : ""} disabled={busy || !savedService} placeholder="未設定" onBlur={(event) => { void updateServicePrice(service, event.target.value); }} aria-label={`${service}價格`} /></label>
                  <label className="service-due-date"><span>交付日期</span><input type="date" value={savedService ? selected.dueDates[service] || "" : ""} disabled={busy || !savedService} onChange={(event) => updateDueDate(service, event.target.value)} aria-label={`${service}交付日期`} /></label>
                  <label className="service-delivery-status"><span>交付狀態</span><select value={deliveryStatus} disabled={busy || !savedService} onChange={(event) => updateDeliveryStatus(service, event.target.value as DeliveryStatus)} aria-label={`${service}交付狀態`}>{(Object.keys(deliveryStatusLabels) as DeliveryStatus[]).map((status) => <option key={status} value={status}>{deliveryStatusLabels[status]}</option>)}</select></label>
                </div>
              </article>;
            }) : <p className="drawer-empty">尚未加入服務項目。</p>}</div>
            {quotaDirty && <div className="service-save-bar"><span>將從 {monthLabel(month)}起套用，舊月份不變。</span><button type="button" disabled={busy} onClick={saveQuotas}>{busy ? "儲存中…" : "儲存服務項目"}</button></div>}
          </section>
          <section className="plan-settings unified-drawer-section" aria-labelledby="plan-settings-title">
            <div className="plan-settings-heading unified-drawer-section-heading"><span><strong id="plan-settings-title">方案設定</strong><small>月費、收款日與合作期間</small></span></div>
            <AutoSavePlanEditor plan={selected} busy={busy} onSave={(update) => updatePlanSettings(selected.id, update)} />
            <section className="delete-plan-section"><div><strong>刪除月方案</strong><small>方案與每月紀錄會一併刪除。</small></div><button className={deleteArmed ? "is-armed" : ""} type="button" disabled={busy} onClick={deletePlan}>{deleteArmed ? "再次確認刪除" : "刪除月方案"}</button></section>
          </section>
          <ExcelQuoteImport disabled={busy} onApply={importMonthlyQuote} />
          </div>
          <footer className="quick-detail-footer unified-drawer-footer">
            <button className="quick-detail-primary" type="button" disabled={busy} onClick={() => setSelectedId(null)}>{busy ? "儲存中…" : "完成"}</button>
          </footer>
        </aside>
      </div>}
    </main>
  );
}
