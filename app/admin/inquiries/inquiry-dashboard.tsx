"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import AdminSidebar from "../admin-sidebar";
import ExcelQuoteImport, { type QuoteImportItem } from "../excel-quote-import";
import { quoteServiceKey } from "../quote-import-parser.mjs";
import { compactInquirySummary } from "./compact-summary";
import { caseStageLabels, editableCaseStages, getReplyStatusForStage, normalizeCaseStage, type CaseStage } from "./workflow-options";
import { inquiryServiceGroups as manualServiceGroups } from "./service-options";

type InquiryStatus = CaseStage;
type ReplyStatus = "needs_reply" | "waiting_client" | "client_replied" | "scheduled" | "paused" | "completed";
type PaymentStatus = "unpaid" | "deposit" | "paid";
type ServiceDeliveryStatus = "production" | "waiting_reply" | "delivered";
type StatusView = "todo" | "active" | "done" | "all";
type DateFilter = "all" | "today" | "week" | "month";
type MetricView = "new" | "active" | "done";

type ServiceDelivery = {
  service: string;
  dueDate: string;
  status: ServiceDeliveryStatus;
  price: number | null;
};

type Inquiry = {
  id: string;
  client: string;
  company: string;
  email: string;
  contact: string;
  projectType: string;
  services: string[];
  serviceDeliveries: ServiceDelivery[];
  estimateLow: number;
  estimateHigh: number;
  estimate: string;
  budgetValue: number | null;
  budget: string;
  submittedAt: string;
  submittedTime: number;
  relativeTime: string;
  status: InquiryStatus;
  replyStatus: ReplyStatus;
  assignee: string;
  lastContactAt: string;
  deliveryDueDate: string;
  paymentStatus: PaymentStatus;
  nextAction: string;
  summary: string[];
  note: string;
  viewedAt: string | null;
  persisted?: boolean;
};

type ApiInquiry = {
  id: string;
  submittedAt: string;
  clientName: string;
  company: string;
  email: string;
  contact: string;
  projectType: string;
  servicesJson: string;
  serviceDeliveriesJson: string;
  estimateLow: number;
  estimateHigh: number;
  budget: number | null;
  summaryJson: string;
  status: string;
  replyStatus: ReplyStatus;
  assignee: string;
  lastContactAt: string | null;
  deliveryDueDate: string | null;
  paymentStatus: PaymentStatus | null;
  nextAction: string;
  note: string;
  viewedAt: string | null;
};

type MetricCustomerItem = {
  id: string;
  name: string;
  detail: string;
  meta: string;
  inquiry: Inquiry;
};

type InquiryMonthGroup = {
  month: string;
  inquiries: Inquiry[];
};

// Preview mode intentionally starts empty. Inquiry examples previously used realistic
// contact details, which should not be published in a public source repository.
const sampleInquiries: Inquiry[] = [];

const statusLabels = caseStageLabels;

const paymentStatusLabels: Record<PaymentStatus, string> = {
  unpaid: "未付款",
  deposit: "已交訂金",
  paid: "已支付全額",
};

const serviceDeliveryStatusLabels: Record<ServiceDeliveryStatus, string> = {
  production: "製作中",
  waiting_reply: "待回覆",
  delivered: "已交付",
};

const filters: Array<{ key: StatusView; label: string }> = [
  { key: "all", label: "全部" },
  { key: "todo", label: "新需求" },
  { key: "active", label: "進行中" },
  { key: "done", label: "已完成" },
];

const dateFilterLabels: Record<DateFilter, string> = {
  all: "不限時間",
  today: "今天收到",
  week: "最近 7 天",
  month: "最近 30 天",
};

const editableStatuses = editableCaseStages;
const availableInquiryServices = manualServiceGroups.flatMap((group) => [...group.services]);

const currency = new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", maximumFractionDigits: 0 });

function isSingleInquiry(row: Pick<ApiInquiry, "projectType">) {
  const projectType = row.projectType.trim().toLowerCase();
  return projectType !== "月方案" && projectType !== "monthly";
}

function safeStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function safeServiceDeliveries(value: string, services: string[], legacyDueDate: string | null) {
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(value || "[]");
  } catch {
    parsed = [];
  }
  const allowedStatuses = new Set<ServiceDeliveryStatus>(["production", "waiting_reply", "delivered"]);
  const savedItems = Array.isArray(parsed) ? parsed.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const candidate = item as { service?: unknown; dueDate?: unknown; status?: unknown; price?: unknown };
    const service = typeof candidate.service === "string" ? candidate.service.trim() : "";
    const dueDate = typeof candidate.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(candidate.dueDate) ? candidate.dueDate : "";
    const status = typeof candidate.status === "string" && allowedStatuses.has(candidate.status as ServiceDeliveryStatus)
      ? candidate.status as ServiceDeliveryStatus
      : "production";
    const priceValue = candidate.price === null || candidate.price === undefined || candidate.price === "" ? null : Number(candidate.price);
    const price = priceValue !== null && Number.isFinite(priceValue) && priceValue >= 0 ? Math.round(priceValue) : null;
    return service ? [{ service, dueDate, status, price }] : [];
  }) : [];
  const savedByService = new Map(savedItems.map((item) => [item.service, item]));
  return services.map((service, index) => savedByService.get(service) ?? {
    service,
    dueDate: index === 0 && legacyDueDate ? legacyDueDate : "",
    status: "production" as ServiceDeliveryStatus,
    price: null,
  });
}

function nextProductionDelivery(items: ServiceDelivery[]) {
  return items
    .filter((item) => item.status === "production" && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate))
    .map((item) => item.dueDate)
    .sort((left, right) => left.localeCompare(right))[0] ?? "";
}

function formatTaipeiDateTime(value: string) {
  if (!value) return "尚未設定";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "尚未設定";
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function taipeiDateKey(value: string | number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function currentMonth() {
  return taipeiDateKey(Date.now()).slice(0, 7);
}

function setMonthYear(value: string, year: number) {
  return `${year}-${value.slice(5, 7)}`;
}

function toInquiry(row: ApiInquiry): Inquiry {
  const submittedDate = new Date(row.submittedAt);
  const dateTime = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(submittedDate);
  const ageMinutes = Math.max(0, Math.round((Date.now() - submittedDate.getTime()) / 60_000));
  const relativeTime = ageMinutes < 60 ? `${Math.max(1, ageMinutes)} 分鐘前` : ageMinutes < 24 * 60 ? `${Math.floor(ageMinutes / 60)} 小時前` : `${Math.floor(ageMinutes / 1440)} 天前`;
  const services = safeStringArray(row.servicesJson);
  const serviceDeliveries = safeServiceDeliveries(row.serviceDeliveriesJson, services, row.deliveryDueDate);
  return {
    id: row.id,
    client: row.clientName,
    company: row.company || "個人委託",
    email: row.email,
    contact: row.contact || row.email || "未填寫",
    projectType: row.projectType,
    services,
    serviceDeliveries,
    estimateLow: row.estimateLow,
    estimateHigh: row.estimateHigh,
    estimate: row.estimateLow === 0 && row.estimateHigh === 0 ? "尚未估價" : `${currency.format(row.estimateLow)} – ${currency.format(row.estimateHigh)}`,
    budgetValue: row.budget,
    budget: row.budget ? currency.format(row.budget) : "未設定",
    submittedAt: dateTime,
    submittedTime: submittedDate.getTime(),
    relativeTime,
    status: normalizeCaseStage(row.status, row.nextAction),
    replyStatus: row.replyStatus || "needs_reply",
    assignee: row.assignee,
    lastContactAt: row.lastContactAt || "",
    deliveryDueDate: nextProductionDelivery(serviceDeliveries),
    paymentStatus: row.paymentStatus || "unpaid",
    nextAction: row.nextAction || "",
    summary: compactInquirySummary(safeStringArray(row.summaryJson)),
    note: row.note,
    viewedAt: row.viewedAt || null,
    persisted: true,
  };
}

function StatusEditor({ inquiry, updating, onChange }: { inquiry: Inquiry; updating: boolean; onChange: (status: InquiryStatus) => void }) {
  return (
    <div
      className={`status-editor status-${inquiry.status}${updating ? " is-updating" : ""}`}
      aria-busy={updating}
    >
      <span className="status-editor-value"><i />{statusLabels[inquiry.status]}</span>
      <span className="status-editor-chevron" aria-hidden="true">{updating ? "…" : "⌄"}</span>
      <select
        value={inquiry.status}
        disabled={updating}
        aria-label={`修改 ${inquiry.client} 的狀態`}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        onChange={(event) => onChange(event.target.value as InquiryStatus)}
      >
        {editableStatuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
      </select>
    </div>
  );
}

export default function InquiryDashboard({ displayName, previewMode }: { displayName: string; previewMode: boolean }) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const monthTabsRef = useRef<HTMLDivElement>(null);
  const monthDragRef = useRef({ active: false, pointerId: -1, startX: 0, scrollLeft: 0, moved: false });
  const [inquiries, setInquiries] = useState<Inquiry[]>(() => previewMode ? sampleInquiries : []);
  const [monthlyUnreadCount, setMonthlyUnreadCount] = useState(0);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [monthSelected, setMonthSelected] = useState(true);
  const [selectedMetric, setSelectedMetric] = useState<MetricView | null>(null);
  const [activeFilter, setActiveFilter] = useState<StatusView>("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [createCustomerOpen, setCreateCustomerOpen] = useState(false);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [createCustomerError, setCreateCustomerError] = useState("");
  const [manualServices, setManualServices] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState("");
  const [updatingStatuses, setUpdatingStatuses] = useState<Set<string>>(() => new Set());
  const [detailInquiryId, setDetailInquiryId] = useState<string | null>(null);
  const [detailServicesDraft, setDetailServicesDraft] = useState<ServiceDelivery[]>([]);
  const [detailEstimateLow, setDetailEstimateLow] = useState("");
  const [detailEstimateHigh, setDetailEstimateHigh] = useState("");
  const [detailBudget, setDetailBudget] = useState("");
  const [detailNoteDraft, setDetailNoteDraft] = useState("");
  const [detailNameDraft, setDetailNameDraft] = useState("");
  const [detailContactDraft, setDetailContactDraft] = useState("");
  const [detailContactEditing, setDetailContactEditing] = useState(false);
  const [copiedContactId, setCopiedContactId] = useState<string | null>(null);
  const [dashboardNow] = useState(() => new Date().getTime());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/inquiries", { headers: { accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("無法同步資料庫");
        return response.json() as Promise<{ inquiries?: ApiInquiry[]; monthlyPlans?: Array<{ id: string; status?: string; viewedAt?: string | null }> }>;
      })
      .then((payload) => {
        if (cancelled) return;
        const persistedInquiries = (payload.inquiries ?? []).filter(isSingleInquiry).map(toInquiry);
        if (persistedInquiries.length > 0 || !previewMode) {
          setInquiries(persistedInquiries);
        }
        setMonthlyUnreadCount((payload.monthlyPlans ?? []).filter((plan) => plan.status === "new" && !plan.viewedAt).length);
      })
      .catch(() => {
        if (!cancelled) setLoadError("目前顯示預覽資料，稍後會自動連上正式回覆。 ");
      });
    return () => { cancelled = true; };
  }, [previewMode]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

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
        const centeredLeft = activeCenter - tabs.clientWidth / 2;
        tabs.scrollTo({ left: Math.max(0, centeredLeft), behavior: "auto" });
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
  }, [monthSelected, selectedMonth]);

  useEffect(() => {
    function closeQuickDetail(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDetailInquiryId(null);
        if (!creatingCustomer) {
          setCreateCustomerOpen(false);
          setManualServices([]);
        }
      }
    }
    window.addEventListener("keydown", closeQuickDetail);
    return () => window.removeEventListener("keydown", closeQuickDetail);
  }, [creatingCustomer]);

  const selectedYear = Number(selectedMonth.slice(0, 4));
  const monthTabs = Array.from({ length: 12 }, (_, index) => `${selectedYear}-${String(index + 1).padStart(2, "0")}`);
  const periodInquiries = useMemo(() => inquiries.filter((inquiry) => {
    const inquiryMonth = taipeiDateKey(inquiry.submittedTime).slice(0, 7);
    return monthSelected ? inquiryMonth === selectedMonth : inquiryMonth.startsWith(`${selectedYear}-`);
  }), [inquiries, monthSelected, selectedMonth, selectedYear]);

  const filteredInquiries = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("zh-Hant");
    const startOfToday = new Date(dashboardNow);
    startOfToday.setHours(0, 0, 0, 0);
    return periodInquiries.filter((inquiry) => {
      const matchesStatus = activeFilter === "all"
        || (activeFilter === "todo" && ["needs_reply", "client_replied"].includes(inquiry.replyStatus))
        || (activeFilter === "active" && ["negotiating", "confirmed", "production", "delivery"].includes(inquiry.status))
        || (activeFilter === "done" && (inquiry.replyStatus === "completed" || ["completed", "lost", "archived"].includes(inquiry.status)));
      const matchesDate = dateFilter === "all"
        || (dateFilter === "today" && inquiry.submittedTime >= startOfToday.getTime())
        || (dateFilter === "week" && inquiry.submittedTime >= dashboardNow - 7 * 24 * 60 * 60 * 1000)
        || (dateFilter === "month" && inquiry.submittedTime >= dashboardNow - 30 * 24 * 60 * 60 * 1000);
      const searchable = [inquiry.client, inquiry.company, inquiry.email, inquiry.contact, inquiry.id, ...inquiry.services]
        .join(" ")
        .toLocaleLowerCase("zh-Hant");
      return matchesStatus && matchesDate && (!keyword || searchable.includes(keyword));
    }).sort((left, right) => {
      const urgency = (inquiry: Inquiry) => {
        if (inquiry.replyStatus === "client_replied") return 0;
        if (inquiry.replyStatus === "needs_reply") return 1;
        return 2;
      };
      return urgency(left) - urgency(right) || right.submittedTime - left.submittedTime;
    });
  }, [activeFilter, dashboardNow, dateFilter, periodInquiries, search]);

  const detailInquiry = inquiries.find((inquiry) => inquiry.id === detailInquiryId) ?? null;

  useEffect(() => {
    const inquiry = inquiries.find((item) => item.id === detailInquiryId);
    if (!inquiry) return;
    setDetailServicesDraft(inquiry.serviceDeliveries.map((item) => ({ ...item })));
    setDetailEstimateLow(inquiry.estimateLow ? String(inquiry.estimateLow) : "");
    setDetailEstimateHigh(inquiry.estimateHigh ? String(inquiry.estimateHigh) : "");
    setDetailBudget(inquiry.budgetValue === null ? "" : String(inquiry.budgetValue));
    setDetailNoteDraft(inquiry.note);
    setDetailNameDraft(inquiry.client);
    setDetailContactDraft(inquiry.contact === "未填寫" ? "" : inquiry.contact);
    setDetailContactEditing(false);
  }, [detailInquiryId]);

  const singleUnreadCount = inquiries.filter((inquiry) => inquiry.status === "new" && !inquiry.viewedAt).length;
  const totalUnreadCount = singleUnreadCount + monthlyUnreadCount;
  const activeInquiries = periodInquiries.filter((inquiry) => ["negotiating", "confirmed", "production", "delivery"].includes(inquiry.status));
  const newInquiries = periodInquiries.filter((inquiry) => inquiry.status === "new");
  const singleActiveCount = activeInquiries.length;
  const completedInquiries = periodInquiries.filter((inquiry) => inquiry.replyStatus === "completed" || inquiry.status === "completed");
  const completedCount = periodInquiries.filter((inquiry) => inquiry.replyStatus === "completed" || ["completed", "lost", "archived"].includes(inquiry.status)).length;
  const todoCount = periodInquiries.filter((inquiry) => ["needs_reply", "client_replied"].includes(inquiry.replyStatus)).length;
  const customerKeys = periodInquiries
    .map((inquiry) => inquiry.contact !== "未填寫" ? inquiry.contact : `${inquiry.client}|${inquiry.company}`)
    .map((value) => value.trim().toLocaleLowerCase("zh-Hant"));
  const customerCount = new Set(customerKeys).size;
  const singleMetricItem = (inquiry: Inquiry, detail: string, meta: string): MetricCustomerItem => ({
    id: inquiry.id,
    name: inquiry.client,
    detail,
    meta,
    inquiry,
  });
  const metricItems: Record<MetricView, MetricCustomerItem[]> = {
    new: newInquiries.map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", "新需求")),
    active: activeInquiries.map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", statusLabels[inquiry.status])),
    done: completedInquiries.map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", "已完成")),
  };
  const metricLabels: Record<MetricView, string> = { new: "新需求", active: "進行中", done: "已完成" };
  const activeMetricItems = selectedMetric ? metricItems[selectedMetric] : [];
  const visibleInquiries = selectedMetric ? activeMetricItems.map((item) => item.inquiry) : filteredInquiries;
  const yearlyMetricGroups = (() => {
    if (monthSelected || !selectedMetric) return [] as InquiryMonthGroup[];
    const grouped = new Map<string, Inquiry[]>();
    activeMetricItems.forEach(({ inquiry }) => {
      const inquiryMonth = taipeiDateKey(inquiry.submittedTime).slice(0, 7);
      grouped.set(inquiryMonth, [...(grouped.get(inquiryMonth) || []), inquiry]);
    });
    return Array.from(grouped, ([month, groupedInquiries]) => ({
      month,
      inquiries: groupedInquiries.sort((left, right) => right.submittedTime - left.submittedTime),
    })).sort((left, right) => right.month.localeCompare(left.month));
  })();
  const todayParts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).formatToParts(new Date(dashboardNow));
  const todayPart = (type: Intl.DateTimeFormatPartTypes) => todayParts.find((part) => part.type === type)?.value ?? "";
  const todayLabel = `${todayPart("year")}年${todayPart("month")}月${todayPart("day")}日・${todayPart("weekday")}`;
  const extraFilterCount = Number(dateFilter !== "all");
  const hasActiveFilters = dateFilter !== "all" || search.trim().length > 0;

  function resetFilters() {
    setDateFilter("all");
  }

  function clearAllFilters() {
    resetFilters();
    setActiveFilter("all");
    setSearch("");
  }

  function selectInquiryMonth(value: string) {
    setSelectedMetric(null);
    if (monthSelected && selectedMonth === value) {
      setMonthSelected(false);
      return;
    }
    if (selectedMonth !== value) setSelectedMonth(value);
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

  async function markInquiryViewed(inquiry: Inquiry) {
    if (inquiry.viewedAt || inquiry.status !== "new" || !inquiry.persisted) return;
    const viewedAt = new Date().toISOString();
    setInquiries((current) => current.map((item) => item.id === inquiry.id ? { ...item, viewedAt } : item));
    try {
      const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ markViewed: true }),
      });
      if (!response.ok) throw new Error("無法更新已讀狀態");
      window.dispatchEvent(new Event("sam-admin-unread-updated"));
    } catch {
      setInquiries((current) => current.map((item) => item.id === inquiry.id && item.viewedAt === viewedAt ? { ...item, viewedAt: null } : item));
      setLoadError("已開啟需求，但未讀數量暫時無法更新，請稍後再試。");
    }
  }

  function openInquiryDetail(inquiry: Inquiry) {
    setDetailInquiryId(inquiry.id);
    void markInquiryViewed(inquiry);
  }

  function renderInquiryRow(inquiry: Inquiry) {
    return (
      <article
        className="single-request-row unified-case-row"
        key={inquiry.id}
        tabIndex={0}
        aria-label={`開啟 ${inquiry.client} 的單次需求編輯`}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("button, select, input, a")) return;
          openInquiryDetail(inquiry);
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          openInquiryDetail(inquiry);
        }}
      >
        <button className="single-request-client unified-case-client" type="button" onClick={() => openInquiryDetail(inquiry)} aria-label={`查看 ${inquiry.client} 的需求`}>
          <span className="client-avatar">{inquiry.client.slice(0, 1)}</span>
          <span><strong>{inquiry.client}</strong><small>{inquiry.company}</small></span>
        </button>
        <span className="single-request-services unified-case-field unified-case-primary"><small>服務項目</small><strong>{inquiry.services.slice(0, 2).join("、") || "需求待確認"}</strong>{inquiry.services.length > 2 && <em>另有 {inquiry.services.length - 2} 項</em>}</span>
        <span className="single-request-estimate unified-case-field unified-case-secondary"><small>網站初估</small><strong>{inquiry.estimate}</strong><em>{inquiry.budget === "未設定" ? "客戶預算未設定" : `預算 ${inquiry.budget}`}</em></span>
        <span className="single-request-delivery unified-case-field unified-case-delivery"><small>最近交期</small><strong>{inquiry.deliveryDueDate || "尚未安排"}</strong><em>{inquiry.deliveryDueDate ? "依製作中項目帶入" : "可在服務項目設定"}</em></span>
        <label className={`single-request-payment unified-case-field unified-case-payment is-${inquiry.paymentStatus}`}><small>收款狀態</small><select value={inquiry.paymentStatus} disabled={updatingStatuses.has(inquiry.id)} onChange={(event) => { void updateInquiryFields(inquiry, { paymentStatus: event.target.value as PaymentStatus }); }} aria-label={`${inquiry.client} 收款狀態`}>
          {(Object.keys(paymentStatusLabels) as PaymentStatus[]).map((status) => <option key={status} value={status}>{paymentStatusLabels[status]}</option>)}
        </select></label>
        <div className="unified-case-actions">
          <StatusEditor inquiry={inquiry} updating={updatingStatuses.has(inquiry.id)} onChange={(status) => updateInquiryStatus(inquiry, status)} />
          <button className="single-request-edit" type="button" onClick={() => openInquiryDetail(inquiry)}>編輯</button>
        </div>
      </article>
    );
  }

  async function copyContact(inquiry: Inquiry) {
    try {
      await navigator.clipboard.writeText(inquiry.contact);
      setCopiedContactId(inquiry.id);
      window.setTimeout(() => setCopiedContactId((current) => current === inquiry.id ? null : current), 1800);
    } catch {
      setLoadError("無法自動複製，請手動選取聯絡方式。");
    }
  }

  async function createManualCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const initialNeed = String(formData.get("initialNeed") ?? "").trim();
    const optionalAmount = (name: string) => {
      const rawValue = String(formData.get(name) ?? "").trim();
      if (!rawValue) return undefined;
      const amount = Number(rawValue);
      return Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : undefined;
    };
    const enteredEstimateLow = optionalAmount("estimateLow");
    const enteredEstimateHigh = optionalAmount("estimateHigh");
    const estimateLow = enteredEstimateLow ?? enteredEstimateHigh ?? 0;
    const estimateHigh = enteredEstimateHigh ?? enteredEstimateLow ?? 0;
    const budget = optionalAmount("budget");
    if (estimateHigh < estimateLow) {
      setCreateCustomerError("初估最高金額不可低於最低金額。");
      return;
    }
    setCreatingCustomer(true);
    setCreateCustomerError("");
    try {
      const response = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          source: "admin",
          clientName: String(formData.get("clientName") ?? ""),
          company: String(formData.get("company") ?? ""),
          contact: String(formData.get("contact") ?? ""),
          projectType: String(formData.get("projectType") ?? "尚未確認"),
          estimateLow,
          estimateHigh,
          budget,
          services: manualServices.length > 0 ? manualServices : ["需求待確認"],
          summary: initialNeed ? [`初步需求：${initialNeed}`] : [],
        }),
      });
      const payload = await response.json() as { inquiry?: ApiInquiry; error?: string };
      if (!response.ok || !payload.inquiry) throw new Error(payload.error || "新增客戶失敗，請再試一次。");
      const createdInquiry = toInquiry(payload.inquiry);
      setInquiries((current) => [createdInquiry, ...current]);
      setActiveFilter("todo");
      setCreateCustomerOpen(false);
      setManualServices([]);
      setDetailInquiryId(createdInquiry.id);
      form.reset();
    } catch (error) {
      setCreateCustomerError(error instanceof Error ? error.message : "新增客戶失敗，請再試一次。");
    } finally {
      setCreatingCustomer(false);
    }
  }

  function toggleManualService(service: string) {
    setManualServices((current) => {
      if (service === "需求待確認") return current.includes(service) ? [] : [service];
      if (current.includes(service)) return current.filter((item) => item !== service);
      return [...current.filter((item) => item !== "需求待確認"), service];
    });
  }

  function addDetailService(service: string) {
    if (!service || detailServicesDraft.some((item) => item.service === service)) return;
    const nextItems: ServiceDelivery[] = [
      ...detailServicesDraft.filter((item) => item.service !== "需求待確認"),
      { service, dueDate: "", status: "production", price: null },
    ];
    setDetailServicesDraft(nextItems);
    void autoSaveDetailServices(nextItems);
  }

  function removeDetailService(service: string) {
    if (detailServicesDraft.length <= 1) {
      setLoadError("請至少保留一個服務項目。");
      return;
    }
    const nextItems = detailServicesDraft.filter((item) => item.service !== service);
    setDetailServicesDraft(nextItems);
    void autoSaveDetailServices(nextItems);
  }

  function updateDetailService(service: string, patch: Partial<Pick<ServiceDelivery, "dueDate" | "status">>) {
    const nextItems = detailServicesDraft.map((item) => item.service === service ? { ...item, ...patch } : item);
    setDetailServicesDraft(nextItems);
    void autoSaveDetailServices(nextItems);
  }

  function changeDetailServicePrice(service: string, value: string) {
    const numericValue = value === "" ? null : Number(value);
    if (numericValue !== null && (!Number.isFinite(numericValue) || numericValue < 0)) return;
    const price = numericValue === null ? null : Math.min(99_999_999, Math.round(numericValue));
    setDetailServicesDraft((current) => current.map((item) => item.service === service ? { ...item, price } : item));
  }

  async function autoSaveDetailServices(nextItems: ServiceDelivery[]) {
    if (!detailInquiry || nextItems.length === 0) return;
    const updated = await updateInquiryFields(detailInquiry, {
      services: nextItems.map((item) => item.service),
      serviceDeliveries: nextItems,
    });
    if (!updated) setDetailServicesDraft(detailInquiry.serviceDeliveries.map((item) => ({ ...item })));
  }

  async function importDetailQuote(items: QuoteImportItem[]) {
    if (!detailInquiry || updatingStatuses.has(detailInquiry.id) || items.length === 0) return false;
    const importedByKey = new Map(items.map((item) => [quoteServiceKey(item.service), item]));
    const nextItems = detailServicesDraft
      .filter((item) => item.service !== "需求待確認" || items.length === 0)
      .map((item) => {
        const imported = importedByKey.get(quoteServiceKey(item.service));
        if (!imported) return item;
        importedByKey.delete(quoteServiceKey(item.service));
        return { ...item, price: imported.price };
      });
    importedByKey.forEach((item) => {
      if (nextItems.length < 30) nextItems.push({ service: item.service, dueDate: "", status: "production", price: item.price });
    });
    if (!nextItems.length) return false;
    setDetailServicesDraft(nextItems);
    const updated = await updateInquiryFields(detailInquiry, {
      services: nextItems.map((item) => item.service),
      serviceDeliveries: nextItems,
    });
    if (!updated) setDetailServicesDraft(detailInquiry.serviceDeliveries.map((item) => ({ ...item })));
    return updated;
  }

  async function saveDetailAndClose() {
    if (!detailInquiry) return;
    const estimateLow = detailEstimateLow ? Number(detailEstimateLow) : 0;
    const estimateHigh = detailEstimateHigh ? Number(detailEstimateHigh) : 0;
    const budgetValue = detailBudget ? Number(detailBudget) : null;
    if (![estimateLow, estimateHigh].every((value) => Number.isFinite(value) && value >= 0) || (budgetValue !== null && (!Number.isFinite(budgetValue) || budgetValue < 0))) {
      setLoadError("請輸入正確的金額。");
      return;
    }
    if (estimateHigh < estimateLow) {
      setLoadError("網站初估最高金額不可低於最低金額。");
      return;
    }
    const note = detailNoteDraft.trim();
    const hasChanges = estimateLow !== detailInquiry.estimateLow
      || estimateHigh !== detailInquiry.estimateHigh
      || budgetValue !== detailInquiry.budgetValue
      || note !== detailInquiry.note;
    if (!hasChanges) {
      setDetailInquiryId(null);
      return;
    }
    const updated = await updateInquiryFields(detailInquiry, { estimateLow, estimateHigh, budgetValue, note });
    if (updated) setDetailInquiryId(null);
  }

  async function saveDetailContact() {
    if (!detailInquiry) return;
    const client = detailNameDraft.trim();
    const contact = detailContactDraft.trim();
    if (!client) {
      setLoadError("客戶名稱不可空白。");
      return;
    }
    if (!contact) {
      setLoadError("聯絡方式不可空白。");
      return;
    }
    const updated = await updateInquiryFields(detailInquiry, { client, contact });
    if (updated) setDetailContactEditing(false);
  }

  function handleDetailContactBlur(event: ReactFocusEvent<HTMLFormElement>) {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    if (nextTarget instanceof HTMLElement && nextTarget.dataset.clientEditCancel === "true") return;
    void saveDetailContact();
  }

  function exportCsv() {
    const rows = [
      ["編號", "收到時間", "客戶", "品牌／公司", "聯絡方式", "合作方式", "服務項目", "網站初估", "預算", "處理階段", "最近交期", "收款狀態", "最後聯絡", "負責人"],
      ...filteredInquiries.map((item) => [item.id, item.submittedAt, item.client, item.company, item.contact, item.projectType, item.services.join("、"), item.estimate, item.budget, statusLabels[item.status], item.deliveryDueDate || "尚未安排", paymentStatusLabels[item.paymentStatus], formatTaipeiDateTime(item.lastContactAt), item.assignee]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "客戶需求.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function updateInquiryFields(
    inquiry: Inquiry,
    patch: Partial<Pick<Inquiry, "client" | "status" | "replyStatus" | "assignee" | "lastContactAt" | "deliveryDueDate" | "paymentStatus" | "nextAction" | "note" | "services" | "serviceDeliveries" | "estimateLow" | "estimateHigh" | "budgetValue" | "contact">>,
  ) {
    if (updatingStatuses.has(inquiry.id)) return false;
    const previousInquiry = inquiry;
    const nextEstimateLow = patch.estimateLow ?? inquiry.estimateLow;
    const nextEstimateHigh = patch.estimateHigh ?? inquiry.estimateHigh;
    const nextBudgetValue = patch.budgetValue !== undefined ? patch.budgetValue : inquiry.budgetValue;
    const optimisticPatch = {
      ...patch,
      ...(patch.serviceDeliveries !== undefined ? { deliveryDueDate: nextProductionDelivery(patch.serviceDeliveries) } : {}),
      estimate: nextEstimateLow === 0 && nextEstimateHigh === 0 ? "尚未估價" : `${currency.format(nextEstimateLow)} – ${currency.format(nextEstimateHigh)}`,
      budget: nextBudgetValue === null ? "未設定" : currency.format(nextBudgetValue),
    };
    setLoadError("");
    setInquiries((current) => current.map((item) => item.id === inquiry.id ? { ...item, ...optimisticPatch } : item));

    if (!inquiry.persisted) return true;

    setUpdatingStatuses((current) => new Set(current).add(inquiry.id));
    try {
      const { client, services, serviceDeliveries, budgetValue, ...fieldPatch } = patch;
      const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          ...fieldPatch,
          ...(client !== undefined ? { clientName: client } : {}),
          ...(services !== undefined ? { servicesJson: JSON.stringify(services) } : {}),
          ...(serviceDeliveries !== undefined ? { serviceDeliveriesJson: JSON.stringify(serviceDeliveries) } : {}),
          ...(budgetValue !== undefined ? { budget: budgetValue } : {}),
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "更新客戶進度失敗。");
      }
      return true;
    } catch (error) {
      setInquiries((current) => current.map((item) => item.id === inquiry.id ? previousInquiry : item));
      setLoadError(error instanceof Error ? error.message : "更新客戶進度失敗，請稍後再試。");
      return false;
    } finally {
      setUpdatingStatuses((current) => {
        const next = new Set(current);
        next.delete(inquiry.id);
        return next;
      });
    }
  }

  async function updateInquiryStatus(inquiry: Inquiry, nextStatus: InquiryStatus) {
    if (nextStatus === inquiry.status) return;
    await updateInquiryFields(inquiry, { status: nextStatus, replyStatus: getReplyStatusForStage(nextStatus) });
  }

  return (
    <main className="inquiry-app">
      <AdminSidebar active="inquiries" displayName={displayName} totalUnreadCount={totalUnreadCount} singleUnreadCount={singleUnreadCount} monthlyUnreadCount={monthlyUnreadCount} />

      <section className="inquiry-main">
        <header className="admin-header">
          <div>
            <p>{todayLabel}</p>
            <h1>單次需求工作台</h1>
            <span className="admin-header-subtitle">{customerCount} 位客戶・{periodInquiries.length} 筆單次需求</span>
          </div>
          <div className="header-actions">
            <label className="admin-search">
              <span aria-hidden="true">⌕</span>
              <span className="sr-only">搜尋客戶需求</span>
              <input ref={searchInputRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜尋姓名、品牌或需求…" />
              <kbd>⌘ K</kbd>
            </label>
            <button className="primary-admin-button" type="button" onClick={() => { setCreateCustomerError(""); setCreateCustomerOpen(true); }}>新增客戶</button>
          </div>
        </header>

        {loadError && <div className="admin-sync-note" role="status">{loadError}</div>}

        <nav className="inquiry-month-tabs-panel" aria-label="選擇單次需求月份">
          <div className="inquiry-month-year-switcher">
            <button type="button" onClick={() => { setSelectedMetric(null); setSelectedMonth(setMonthYear(selectedMonth, selectedYear - 1)); }}>上一年</button>
            <strong>{selectedYear} 年</strong>
            <button type="button" onClick={() => { setSelectedMetric(null); setSelectedMonth(setMonthYear(selectedMonth, selectedYear + 1)); }}>下一年</button>
          </div>
          <div
            ref={monthTabsRef}
            className="inquiry-month-tabs"
            role="tablist"
            aria-label={`${selectedYear} 年單次需求月份`}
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
              className={monthSelected && selectedMonth === value ? "is-active" : ""}
              type="button"
              role="tab"
              aria-selected={monthSelected && selectedMonth === value}
              onClick={() => selectInquiryMonth(value)}
            >{index + 1} 月</button>)}
          </div>
        </nav>

        <section className="metric-overview" id="overview" aria-label="需求處理摘要">
          <div className="metric-grid">
            <button className={`metric-card is-clickable is-new${selectedMetric === "new" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "new"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "new" ? null : "new")}>
              <span className="metric-icon" aria-hidden="true">新</span>
              <div><span>新需求</span><strong>{newInquiries.length}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
            <button className={`metric-card is-clickable is-progress${selectedMetric === "active" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "active"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "active" ? null : "active")}>
              <span className="metric-icon" aria-hidden="true">進</span>
              <div><span>進行中</span><strong>{singleActiveCount}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
            <button className={`metric-card is-clickable is-done${selectedMetric === "done" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "done"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "done" ? null : "done")}>
              <span className="metric-icon" aria-hidden="true">✓</span>
              <div><span>已完成</span><strong>{completedInquiries.length}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
          </div>

        </section>

        <section className="response-panel" id="customer-list" aria-live="polite">
          <div className="panel-heading">
            <div><h2>{selectedMetric ? `${monthSelected ? `${Number(selectedMonth.slice(5))} 月` : "全年"}${metricLabels[selectedMetric]}明細` : monthSelected ? `${Number(selectedMonth.slice(5))} 月客戶與需求` : "全年統計"}</h2><span>{!monthSelected && !selectedMetric ? "點選狀態查看案件" : !monthSelected && selectedMetric ? `${visibleInquiries.length} 筆紀錄` : `${visibleInquiries.length} 筆`}</span></div>
            <div className="panel-tools">
              {selectedMetric ? <button className="metric-return-button" type="button" onClick={() => setSelectedMetric(null)}>{monthSelected ? "返回月份清單" : "返回全年統計"}</button> : monthSelected ? <><div className="filter-control">
                <button className={filterOpen || extraFilterCount > 0 ? "is-active" : ""} type="button" aria-expanded={filterOpen} aria-controls="inquiry-filter-menu" onClick={() => setFilterOpen((current) => !current)}>
                  篩選{extraFilterCount > 0 && <b>{extraFilterCount}</b>} <span>{filterOpen ? "⌃" : "⌄"}</span>
                </button>
                {filterOpen && (
                  <div className="filter-popover" id="inquiry-filter-menu" role="dialog" aria-label="篩選客戶需求">
                    <div className="filter-popover-heading"><strong>篩選需求</strong><button type="button" onClick={() => setFilterOpen(false)} aria-label="關閉篩選">×</button></div>
                    <label><span>收到時間</span><select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as DateFilter)}><option value="all">不限時間</option><option value="today">今天收到</option><option value="week">最近 7 天</option><option value="month">最近 30 天</option></select></label>
                    <div className="filter-popover-actions"><button type="button" onClick={resetFilters}>清除條件</button><button type="button" onClick={() => setFilterOpen(false)}>完成</button></div>
                  </div>
                )}
              </div>
              <button type="button" onClick={exportCsv}>下載資料</button></> : null}
            </div>
          </div>

          {monthSelected && !selectedMetric && <div className="status-tabs" role="tablist" aria-label="依狀態篩選">
            {filters.map((filter) => {
              const count = filter.key === "all"
                ? periodInquiries.length
                : filter.key === "todo"
                  ? todoCount
                  : filter.key === "active"
                    ? singleActiveCount
                    : completedCount;
              return (
                <button key={filter.key} className={activeFilter === filter.key ? "is-active" : ""} type="button" role="tab" aria-selected={activeFilter === filter.key} onClick={() => setActiveFilter(filter.key)}>
                  {filter.label}<span>{count}</span>
                </button>
              );
            })}
          </div>}

          {monthSelected && !selectedMetric && hasActiveFilters && (
            <div className="active-filter-bar" aria-label="目前篩選條件">
              <span>目前顯示</span>
              {search.trim() && <button type="button" onClick={() => setSearch("")}>搜尋：{search.trim()} <i>×</i></button>}
              {dateFilter !== "all" && <button type="button" onClick={() => setDateFilter("all")}>時間：{dateFilterLabels[dateFilter]} <i>×</i></button>}
              <button className="clear-filter-button" type="button" onClick={clearAllFilters}>清除全部</button>
            </div>
          )}

          <div className="single-request-list" id="metric-customer-list">
            {(!monthSelected && !selectedMetric) ? <div className="empty-responses inquiry-year-overview"><span>◎</span><strong>目前顯示全年統計</strong><small>點選上方狀態查看全年案件，或選擇月份查看當月需求。</small></div> : (!monthSelected && selectedMetric) ? (
              <div className="inquiry-year-groups">
                {yearlyMetricGroups.map((group) => <section className="inquiry-year-month" key={group.month}>
                  <header className="inquiry-year-month-heading"><h3>{Number(group.month.slice(5))} 月</h3><span>{group.inquiries.length} 筆</span></header>
                  <div className="inquiry-year-month-list">{group.inquiries.map(renderInquiryRow)}</div>
                </section>)}
              </div>
            ) : visibleInquiries.map(renderInquiryRow)}
            {(monthSelected || selectedMetric) && visibleInquiries.length === 0 && <div className="empty-responses"><span>⌕</span><strong>{selectedMetric ? "目前沒有符合的單次需求" : "找不到符合的單次需求"}</strong><small>{selectedMetric ? "可返回目前期間查看其他案件。" : "試著清除搜尋文字或切換篩選條件。"}</small></div>}
          </div>
        </section>
      </section>

      {createCustomerOpen && (
        <div className="create-customer-layer">
          <button className="create-customer-backdrop" type="button" disabled={creatingCustomer} onClick={() => { setCreateCustomerOpen(false); setManualServices([]); }} aria-label="關閉新增客戶表單" />
          <section className="create-customer-dialog" role="dialog" aria-modal="true" aria-labelledby="create-customer-title">
            <header>
              <div><span>客戶與需求</span><h2 id="create-customer-title">新增客戶</h2></div>
              <button type="button" disabled={creatingCustomer} onClick={() => { setCreateCustomerOpen(false); setManualServices([]); }} aria-label="關閉新增客戶表單">×</button>
            </header>
            <form onSubmit={(event) => { void createManualCustomer(event); }}>
              <p>先建立基本資料，其他需求與排程可之後再補充。</p>
              <label><span>客戶名稱 *</span><input name="clientName" required maxLength={80} placeholder="例如：王小姐" /></label>
              <label><span>聯絡方式 *</span><input name="contact" required maxLength={180} placeholder="LINE、電話或 Email" /></label>
              <label><span>品牌／公司</span><input name="company" maxLength={120} placeholder="可留空" /></label>
              <input name="projectType" type="hidden" value="單次設計" />
              <fieldset className="create-customer-services">
                <legend><span>服務項目</span><small>可複選</small></legend>
                <p>先選大致項目即可，數量與規格可之後補充。</p>
                {manualServiceGroups.map((group) => (
                  <div className="create-customer-service-group" key={group.label}>
                    <strong>{group.label}</strong>
                    <div className="create-customer-service-options">
                      {group.services.map((service) => (
                        <label className={`create-customer-service-option${manualServices.includes(service) ? " is-selected" : ""}`} key={service}>
                          <input type="checkbox" name="services" value={service} checked={manualServices.includes(service)} onChange={() => toggleManualService(service)} />
                          <span>{service}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <label className={`create-customer-service-option create-customer-service-pending${manualServices.includes("需求待確認") ? " is-selected" : ""}`}>
                  <input type="checkbox" name="services" value="需求待確認" checked={manualServices.includes("需求待確認")} onChange={() => toggleManualService("需求待確認")} />
                  <span>需求待確認</span>
                </label>
                <small>若未勾選，建立後也會自動記錄為「需求待確認」。</small>
              </fieldset>
              <div className="create-customer-money-fields">
                <label><span>初估最低</span><input name="estimateLow" type="number" inputMode="numeric" min="0" step="100" placeholder="可留空" /></label>
                <label><span>初估最高</span><input name="estimateHigh" type="number" inputMode="numeric" min="0" step="100" placeholder="可留空" /></label>
              </div>
              <label><span>客戶預算</span><input name="budget" type="number" inputMode="numeric" min="0" step="100" placeholder="可留空" /></label>
              <label><span>初步需求</span><textarea name="initialNeed" rows={4} maxLength={500} placeholder="簡單記錄客戶想製作的項目，可留空" /></label>
              {createCustomerError && <div className="create-customer-error" role="status">{createCustomerError}</div>}
              <div className="create-customer-actions"><button type="button" disabled={creatingCustomer} onClick={() => { setCreateCustomerOpen(false); setManualServices([]); }}>取消</button><button type="submit" disabled={creatingCustomer}>{creatingCustomer ? "新增中…" : "建立客戶"}</button></div>
            </form>
          </section>
        </div>
      )}

      {detailInquiry && (
        <div className="quick-detail-layer">
          <button className="quick-detail-backdrop" type="button" onClick={() => setDetailInquiryId(null)} aria-label="關閉需求內容" />
          <aside className="quick-detail-panel unified-case-drawer" role="dialog" aria-modal="true" aria-labelledby="quick-detail-title">
            <header className="quick-detail-header unified-drawer-header">
              <div><span>單次需求</span><h2 id="quick-detail-title">{detailInquiry.client}</h2><p>{detailInquiry.company}</p></div>
              <button type="button" onClick={() => setDetailInquiryId(null)} aria-label="關閉需求內容">×</button>
            </header>
            <div className="quick-detail-scroll unified-drawer-body">
              <section className="drawer-common-controls unified-drawer-summary" aria-label="單次需求快速管理">
                <label className="drawer-field">
                  <span>案件狀態</span>
                  <select value={detailInquiry.status} disabled={updatingStatuses.has(detailInquiry.id)} onChange={(event) => { void updateInquiryStatus(detailInquiry, event.target.value as InquiryStatus); }}>
                    {editableCaseStages.map((stage) => <option key={stage} value={stage}>{statusLabels[stage]}</option>)}
                  </select>
                </label>
                <div className="drawer-field drawer-readonly"><span>最近交期</span><strong>{nextProductionDelivery(detailServicesDraft) || "尚未安排"}</strong></div>
                <label className={`drawer-field drawer-payment is-${detailInquiry.paymentStatus}`}><span>收款狀態</span><select value={detailInquiry.paymentStatus} disabled={updatingStatuses.has(detailInquiry.id)} onChange={(event) => { void updateInquiryFields(detailInquiry, { paymentStatus: event.target.value as PaymentStatus }); }}>{(Object.keys(paymentStatusLabels) as PaymentStatus[]).map((status) => <option key={status} value={status}>{paymentStatusLabels[status]}</option>)}</select></label>
              </section>
              <section className="quick-detail-section quick-contact-section unified-drawer-section">
                <div className="quick-detail-section-heading unified-drawer-section-heading"><div><span>客戶資料</span><h3>名稱與聯絡方式</h3></div><button className="quick-contact-edit" type="button" data-client-edit-cancel={detailContactEditing ? "true" : undefined} disabled={updatingStatuses.has(detailInquiry.id)} onClick={() => {
                  if (detailContactEditing) {
                    setDetailNameDraft(detailInquiry.client);
                    setDetailContactDraft(detailInquiry.contact === "未填寫" ? "" : detailInquiry.contact);
                  }
                  setDetailContactEditing((current) => !current);
                }}>{detailContactEditing ? "取消" : "編輯"}</button></div>
                <button className={`quick-contact-copy unified-contact-card${copiedContactId === detailInquiry.id ? " is-copied" : ""}`} type="button" onClick={() => copyContact(detailInquiry)} title="點擊複製聯絡方式"><span>{detailInquiry.contact}</span><small aria-live="polite">{copiedContactId === detailInquiry.id ? "已複製" : "點擊複製"}</small></button>
                {detailContactEditing && <form className="quick-contact-editor" onSubmit={(event) => { event.preventDefault(); void saveDetailContact(); }} onBlur={handleDetailContactBlur}><label><span>客戶名稱</span><input value={detailNameDraft} required maxLength={80} onChange={(event) => setDetailNameDraft(event.target.value)} placeholder="輸入客戶名稱" aria-label="編輯客戶名稱" /></label><label><span>聯絡方式</span><input value={detailContactDraft} required maxLength={180} onChange={(event) => setDetailContactDraft(event.target.value)} placeholder="LINE、電話或 Email" aria-label="編輯聯絡方式" /></label><small className="client-editor-note">離開欄位後自動儲存</small></form>}
              </section>
              <section className="quick-detail-section quick-service-editor unified-drawer-section">
                <div className="quick-detail-section-heading unified-drawer-section-heading"><div><span>{updatingStatuses.has(detailInquiry.id) ? "正在自動儲存…" : "變更會自動儲存"}</span><h3>服務項目</h3></div><label className="quick-add-service"><span className="sr-only">新增服務項目</span><select value="" disabled={updatingStatuses.has(detailInquiry.id)} onChange={(event) => addDetailService(event.target.value)}><option value="">＋ 新增服務</option>{[...availableInquiryServices, "需求待確認"].filter((service) => !detailServicesDraft.some((item) => item.service === service)).map((service) => <option key={service} value={service}>{service}</option>)}</select></label></div>
                <div className="quick-service-list">{detailServicesDraft.map((item) => <article className={`quick-service-item unified-service-card is-${item.status}`} key={item.service}>
                  <div className="quick-service-item-heading unified-service-heading"><strong>{item.service}</strong><button type="button" disabled={updatingStatuses.has(detailInquiry.id)} onClick={() => removeDetailService(item.service)} aria-label={`移除 ${item.service}`}>×</button></div>
                  <div className="quick-service-controls unified-service-controls">
                    <label className="service-price"><span>價格</span><input type="number" min="0" max="99999999" step="100" inputMode="numeric" value={item.price ?? ""} disabled={updatingStatuses.has(detailInquiry.id)} placeholder="未設定" onChange={(event) => changeDetailServicePrice(item.service, event.target.value)} onBlur={() => { void autoSaveDetailServices(detailServicesDraft); }} aria-label={`${item.service} 價格`} /></label>
                    <label><span>交付日期</span><input type="date" value={item.dueDate} disabled={updatingStatuses.has(detailInquiry.id)} onChange={(event) => updateDetailService(item.service, { dueDate: event.target.value })} aria-label={`${item.service} 交付日期`} /></label>
                    <label><span>交付狀態</span><select value={item.status} disabled={updatingStatuses.has(detailInquiry.id)} onChange={(event) => updateDetailService(item.service, { status: event.target.value as ServiceDeliveryStatus })} aria-label={`${item.service} 交付狀態`}>{(Object.keys(serviceDeliveryStatusLabels) as ServiceDeliveryStatus[]).map((status) => <option key={status} value={status}>{serviceDeliveryStatusLabels[status]}</option>)}</select></label>
                  </div>
                </article>)}</div>
              </section>
              <section className="quick-detail-section unified-drawer-section">
                <div className="quick-detail-section-heading unified-drawer-section-heading"><div><span>客戶填寫內容</span><h3>需求摘要</h3></div></div>
                <ul className="quick-detail-summary">{detailInquiry.summary.slice(0, 3).map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
              </section>
              <section className="quick-detail-section unified-drawer-section">
                <div className="quick-detail-section-heading unified-drawer-section-heading"><div><span>按完成儲存</span><h3>金額與備註</h3></div></div>
                <div className="quick-finance-form">
                  <div className="quick-money-grid"><label><span>初估最低</span><input type="number" min="0" step="100" value={detailEstimateLow} onChange={(event) => setDetailEstimateLow(event.target.value)} /></label><label><span>初估最高</span><input type="number" min="0" step="100" value={detailEstimateHigh} onChange={(event) => setDetailEstimateHigh(event.target.value)} /></label><label><span>客戶預算</span><input type="number" min="0" step="100" value={detailBudget} onChange={(event) => setDetailBudget(event.target.value)} /></label></div>
                </div>
                <label className="quick-note-field"><span>內部備註</span><textarea rows={4} value={detailNoteDraft} onChange={(event) => setDetailNoteDraft(event.target.value)} placeholder="記錄客戶回覆或待確認事項" /></label>
              </section>
              <ExcelQuoteImport disabled={updatingStatuses.has(detailInquiry.id)} onApply={importDetailQuote} />
            </div>
            <footer className="quick-detail-footer unified-drawer-footer">
              <button className="quick-detail-primary" type="button" disabled={updatingStatuses.has(detailInquiry.id)} onClick={() => { void saveDetailAndClose(); }}>{updatingStatuses.has(detailInquiry.id) ? "儲存中…" : "完成"}</button>
            </footer>
          </aside>
        </div>
      )}
    </main>
  );
}
