"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import AdminSidebar from "../admin-sidebar";
import { compactInquirySummary } from "./compact-summary";
import { caseStageLabels, editableCaseStages, getReplyStatusForStage, normalizeCaseStage, type CaseStage } from "./workflow-options";
import { inquiryServiceGroups as manualServiceGroups } from "./service-options";

type InquiryStatus = CaseStage;
type ReplyStatus = "needs_reply" | "waiting_client" | "client_replied" | "scheduled" | "paused" | "completed";
type StatusView = "todo" | "active" | "done" | "all";
type DateFilter = "all" | "today" | "week" | "month";
type MetricView = "active" | "today" | "todo" | "done";

type Inquiry = {
  id: string;
  client: string;
  company: string;
  email: string;
  contact: string;
  projectType: string;
  services: string[];
  estimate: string;
  budget: string;
  submittedAt: string;
  submittedTime: number;
  relativeTime: string;
  status: InquiryStatus;
  replyStatus: ReplyStatus;
  assignee: string;
  lastContactAt: string;
  nextFollowUpAt: string;
  nextFollowUpTime: number | null;
  nextAction: string;
  summary: string[];
  note: string;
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
  estimateLow: number;
  estimateHigh: number;
  budget: number | null;
  summaryJson: string;
  status: string;
  replyStatus: ReplyStatus;
  assignee: string;
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  nextAction: string;
  note: string;
};

type MetricCustomerItem = {
  id: string;
  name: string;
  detail: string;
  meta: string;
  inquiry: Inquiry;
};

// Preview mode intentionally starts empty. Inquiry examples previously used realistic
// contact details, which should not be published in a public source repository.
const sampleInquiries: Inquiry[] = [];

const statusLabels = caseStageLabels;

const replyStatusLabels: Record<ReplyStatus, string> = {
  needs_reply: "待我回覆",
  waiting_client: "等待客戶",
  client_replied: "客戶已回覆",
  scheduled: "已安排處理",
  paused: "暫緩",
  completed: "已完成",
};

const filters: Array<{ key: StatusView; label: string }> = [
  { key: "all", label: "全部" },
  { key: "todo", label: "待我處理" },
  { key: "active", label: "追蹤中" },
  { key: "done", label: "已完成" },
];

const dateFilterLabels: Record<DateFilter, string> = {
  all: "不限時間",
  today: "今天收到",
  week: "最近 7 天",
  month: "最近 30 天",
};

const editableStatuses = editableCaseStages;

const currency = new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", maximumFractionDigits: 0 });

function safeStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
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

function toDateInputValue(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return taipeiDateKey(date.getTime());
}

function followUpDateToIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  return new Date(`${value}T09:00:00+08:00`).toISOString();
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
  return {
    id: row.id,
    client: row.clientName,
    company: row.company || "個人委託",
    email: row.email,
    contact: row.contact || row.email || "未填寫",
    projectType: row.projectType,
    services: safeStringArray(row.servicesJson),
    estimate: row.estimateLow === 0 && row.estimateHigh === 0 ? "尚未估價" : `${currency.format(row.estimateLow)} – ${currency.format(row.estimateHigh)}`,
    budget: row.budget ? currency.format(row.budget) : "未設定",
    submittedAt: dateTime,
    submittedTime: submittedDate.getTime(),
    relativeTime,
    status: normalizeCaseStage(row.status, row.nextAction),
    replyStatus: row.replyStatus || "needs_reply",
    assignee: row.assignee,
    lastContactAt: row.lastContactAt || "",
    nextFollowUpAt: row.nextFollowUpAt || "",
    nextFollowUpTime: row.nextFollowUpAt ? new Date(row.nextFollowUpAt).getTime() : null,
    nextAction: row.nextAction || "",
    summary: compactInquirySummary(safeStringArray(row.summaryJson)),
    note: row.note,
    persisted: true,
  };
}

function ReplyStatusBadge({ status }: { status: ReplyStatus }) {
  return <span className={`reply-status reply-${status}`}><i />{replyStatusLabels[status]}</span>;
}

function isInquiryOverdue(inquiry: Inquiry, now: number) {
  return inquiry.nextFollowUpTime !== null && inquiry.nextFollowUpTime < now && inquiry.replyStatus !== "completed";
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
  const [inquiries, setInquiries] = useState<Inquiry[]>(() => previewMode ? sampleInquiries : []);
  const [monthlyPlanCount, setMonthlyPlanCount] = useState(0);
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
  const [copiedContactId, setCopiedContactId] = useState<string | null>(null);
  const [dashboardNow] = useState(() => new Date().getTime());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/inquiries", { headers: { accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("無法同步資料庫");
        return response.json() as Promise<{ inquiries?: ApiInquiry[]; monthlyPlans?: Array<{ id: string }> }>;
      })
      .then((payload) => {
        if (cancelled) return;
        const persistedInquiries = (payload.inquiries ?? []).map(toInquiry);
        if (persistedInquiries.length > 0 || !previewMode) {
          setInquiries(persistedInquiries);
        }
        setMonthlyPlanCount(payload.monthlyPlans?.length ?? 0);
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
      const isOverdue = inquiry.nextFollowUpTime !== null
        && inquiry.nextFollowUpTime < dashboardNow
        && inquiry.replyStatus !== "completed";
      const matchesStatus = activeFilter === "all"
        || (activeFilter === "todo" && (["needs_reply", "client_replied"].includes(inquiry.replyStatus) || isOverdue))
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
        if (inquiry.nextFollowUpTime !== null && inquiry.nextFollowUpTime < dashboardNow && inquiry.replyStatus !== "completed") return 0;
        if (inquiry.replyStatus === "client_replied") return 1;
        if (inquiry.replyStatus === "needs_reply") return 2;
        if (inquiry.nextFollowUpTime !== null) return 3;
        return 4;
      };
      return urgency(left) - urgency(right) || (left.nextFollowUpTime ?? Number.MAX_SAFE_INTEGER) - (right.nextFollowUpTime ?? Number.MAX_SAFE_INTEGER) || right.submittedTime - left.submittedTime;
    });
  }, [activeFilter, dashboardNow, dateFilter, periodInquiries, search]);

  const detailInquiry = inquiries.find((inquiry) => inquiry.id === detailInquiryId) ?? null;
  const relatedInquiries = detailInquiry ? inquiries.filter((inquiry) => {
    const sameContact = detailInquiry.contact !== "未填寫" && inquiry.contact === detailInquiry.contact;
    return inquiry.id !== detailInquiry.id && (sameContact || (inquiry.client === detailInquiry.client && inquiry.company === detailInquiry.company));
  }) : [];

  const newCount = inquiries.filter((inquiry) => inquiry.replyStatus === "needs_reply").length;
  const clientRepliedCount = inquiries.filter((inquiry) => inquiry.replyStatus === "client_replied").length;
  const needsReplyCount = newCount + clientRepliedCount;
  const activeInquiries = periodInquiries.filter((inquiry) => ["negotiating", "confirmed", "production", "delivery"].includes(inquiry.status));
  const singleActiveCount = activeInquiries.length;
  const completedInquiries = periodInquiries.filter((inquiry) => inquiry.replyStatus === "completed" || inquiry.status === "completed");
  const completedCount = periodInquiries.filter((inquiry) => inquiry.replyStatus === "completed" || ["completed", "lost", "archived"].includes(inquiry.status)).length;
  const todayDateKey = taipeiDateKey(dashboardNow);
  const todayFollowUpCount = periodInquiries.filter((inquiry) => inquiry.nextFollowUpAt && taipeiDateKey(inquiry.nextFollowUpAt) === todayDateKey && inquiry.replyStatus !== "completed").length;
  const todoCount = periodInquiries.filter((inquiry) => ["needs_reply", "client_replied"].includes(inquiry.replyStatus) || isInquiryOverdue(inquiry, dashboardNow)).length;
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
    active: activeInquiries.map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", statusLabels[inquiry.status])),
    today: periodInquiries
      .filter((inquiry) => inquiry.nextFollowUpAt && taipeiDateKey(inquiry.nextFollowUpAt) === todayDateKey && inquiry.replyStatus !== "completed")
      .map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", "今天追蹤")),
    todo: periodInquiries
      .filter((inquiry) => ["needs_reply", "client_replied"].includes(inquiry.replyStatus) || isInquiryOverdue(inquiry, dashboardNow))
      .map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", isInquiryOverdue(inquiry, dashboardNow) ? "需追蹤" : replyStatusLabels[inquiry.replyStatus])),
    done: completedInquiries.map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", "已完成")),
  };
  const metricLabels: Record<MetricView, string> = { active: "進行中", today: "今天追蹤", todo: "待處理", done: "已完成" };
  const activeMetricItems = selectedMetric ? metricItems[selectedMetric] : [];
  const visibleInquiries = selectedMetric ? activeMetricItems.map((item) => item.inquiry) : filteredInquiries;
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

  function openInquiryDetail(inquiry: Inquiry) {
    setDetailInquiryId(inquiry.id);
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

  function exportCsv() {
    const rows = [
      ["編號", "收到時間", "客戶", "品牌／公司", "聯絡方式", "合作方式", "服務項目", "網站初估", "預算", "回覆狀況", "處理階段", "下次追蹤", "最後聯絡", "負責人"],
      ...filteredInquiries.map((item) => [item.id, item.submittedAt, item.client, item.company, item.contact, item.projectType, item.services.join("、"), item.estimate, item.budget, replyStatusLabels[item.replyStatus], statusLabels[item.status], formatTaipeiDateTime(item.nextFollowUpAt), formatTaipeiDateTime(item.lastContactAt), item.assignee]),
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
    patch: Partial<Pick<Inquiry, "status" | "replyStatus" | "assignee" | "lastContactAt" | "nextFollowUpAt" | "nextAction" | "note">>,
  ) {
    if (updatingStatuses.has(inquiry.id)) return;
    const previousInquiry = inquiry;
    const optimisticPatch = {
      ...patch,
      ...(patch.nextFollowUpAt !== undefined
        ? { nextFollowUpTime: patch.nextFollowUpAt ? new Date(patch.nextFollowUpAt).getTime() : null }
        : {}),
    };
    setLoadError("");
    setInquiries((current) => current.map((item) => item.id === inquiry.id ? { ...item, ...optimisticPatch } : item));

    if (!inquiry.persisted) return;

    setUpdatingStatuses((current) => new Set(current).add(inquiry.id));
    try {
      const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "更新客戶進度失敗。");
      }
    } catch (error) {
      setInquiries((current) => current.map((item) => item.id === inquiry.id ? previousInquiry : item));
      setLoadError(error instanceof Error ? error.message : "更新客戶進度失敗，請稍後再試。");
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

  async function saveFollowUp(event: FormEvent<HTMLFormElement>, inquiry: Inquiry) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const requestedStage = String(formData.get("caseStage") ?? inquiry.status) as CaseStage;
    const nextStage = editableCaseStages.includes(requestedStage) ? requestedStage : inquiry.status;
    const customFollowUp = String(formData.get("customFollowUpAt") ?? "");
    await updateInquiryFields(inquiry, {
      status: nextStage,
      replyStatus: getReplyStatusForStage(nextStage),
      nextFollowUpAt: customFollowUp ? followUpDateToIso(customFollowUp) : "",
    });
  }

  return (
    <main className="inquiry-app">
      <AdminSidebar active="inquiries" displayName={displayName} needsReplyCount={needsReplyCount} inquiryCount={inquiries.length} monthlyPlanCount={monthlyPlanCount} />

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
          <div className="inquiry-month-tabs" role="tablist" aria-label={`${selectedYear} 年單次需求月份`}>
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
            <button className={`metric-card is-clickable is-progress${selectedMetric === "active" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "active"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "active" ? null : "active")}>
              <span className="metric-icon" aria-hidden="true">進</span>
              <div><span>進行中</span><strong>{singleActiveCount}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
            <button className={`metric-card is-clickable is-today${selectedMetric === "today" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "today"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "today" ? null : "today")}>
              <span className="metric-icon" aria-hidden="true">今</span>
              <div><span>今天追蹤</span><strong>{todayFollowUpCount}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
            <button className={`metric-card is-clickable is-todo${selectedMetric === "todo" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "todo"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "todo" ? null : "todo")}>
              <span className="metric-icon" aria-hidden="true">回</span>
              <div><span>待處理</span><strong>{todoCount}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
            <button className={`metric-card is-clickable is-done${selectedMetric === "done" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "done"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "done" ? null : "done")}>
              <span className="metric-icon" aria-hidden="true">✓</span>
              <div><span>已完成</span><strong>{completedInquiries.length}</strong><small>{monthSelected ? "查看本月案件" : "查看全年案件"}</small></div>
            </button>
          </div>

        </section>

        <section className="response-panel" id="customer-list" aria-live="polite">
          <div className="panel-heading">
            <div><h2>{selectedMetric ? `${monthSelected ? `${Number(selectedMonth.slice(5))} 月` : "全年"}${metricLabels[selectedMetric]}` : monthSelected ? `${Number(selectedMonth.slice(5))} 月客戶與需求` : "全年統計"}</h2><span>{!monthSelected && !selectedMetric ? "點選狀態查看案件" : `${visibleInquiries.length} 筆`}</span></div>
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
            {(!monthSelected && !selectedMetric) ? <div className="empty-responses inquiry-year-overview"><span>◎</span><strong>目前顯示全年統計</strong><small>點選上方狀態查看全年案件，或選擇月份查看當月需求。</small></div> : visibleInquiries.map((inquiry) => (
              <article
                className="single-request-row"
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
                <button className="single-request-client" type="button" onClick={() => openInquiryDetail(inquiry)} aria-label={`查看 ${inquiry.client} 的需求`}>
                  <span className="client-avatar">{inquiry.client.slice(0, 1)}</span>
                  <span><strong>{inquiry.client}</strong><small>{inquiry.company}</small></span>
                </button>
                <span className="single-request-services"><small>服務項目</small><strong>{inquiry.services.slice(0, 2).join("、") || "需求待確認"}</strong>{inquiry.services.length > 2 && <em>另有 {inquiry.services.length - 2} 項</em>}</span>
                <span className={`single-request-follow-up${isInquiryOverdue(inquiry, dashboardNow) ? " is-overdue" : ""}`}><small>下次追蹤</small><strong>{inquiry.nextFollowUpAt ? formatTaipeiDateTime(inquiry.nextFollowUpAt) : "尚未安排"}</strong></span>
                <StatusEditor inquiry={inquiry} updating={updatingStatuses.has(inquiry.id)} onChange={(status) => updateInquiryStatus(inquiry, status)} />
                <button className="single-request-edit" type="button" onClick={() => openInquiryDetail(inquiry)}>編輯</button>
              </article>
            ))}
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
          <aside className="quick-detail-panel" role="dialog" aria-modal="true" aria-labelledby="quick-detail-title">
            <header className="quick-detail-header">
              <div><span>單次需求</span><strong>編輯需求</strong></div>
              <button type="button" onClick={() => setDetailInquiryId(null)} aria-label="關閉需求內容">×</button>
            </header>
            <div className="quick-detail-scroll">
              <div className="quick-detail-identity">
                <span className="detail-avatar">{detailInquiry.client.slice(0, 1)}</span>
                <div><h2 id="quick-detail-title">{detailInquiry.client}</h2><p>{detailInquiry.company}</p></div>
                <ReplyStatusBadge status={detailInquiry.replyStatus} />
              </div>
              <form key={`${detailInquiry.id}-${detailInquiry.status}-${detailInquiry.nextFollowUpAt}`} className="quick-workflow-form quick-workflow-simple" onSubmit={(event) => { void saveFollowUp(event, detailInquiry); }}>
                <label className="workflow-stage-picker">
                  <span>處理階段</span>
                  <select name="caseStage" defaultValue={detailInquiry.status}>
                    {editableCaseStages.map((stage) => <option key={stage} value={stage}>{statusLabels[stage]}</option>)}
                  </select>
                </label>
                <div className="quick-custom-follow-up">
                  <label className="custom-follow-up-date"><span>追蹤日期</span><input name="customFollowUpAt" type="date" defaultValue={toDateInputValue(detailInquiry.nextFollowUpAt)} /></label>
                  <small className="quick-workflow-auto-note">未選日期則不安排追蹤。</small>
                </div>
                <div className="quick-workflow-actions">
                  <button type="submit" disabled={updatingStatuses.has(detailInquiry.id)}>{updatingStatuses.has(detailInquiry.id) ? "儲存中…" : "儲存"}</button>
                </div>
              </form>
              <section className="quick-detail-section quick-contact-section">
                <h3>聯絡方式</h3>
                <button className={`quick-contact-copy${copiedContactId === detailInquiry.id ? " is-copied" : ""}`} type="button" onClick={() => copyContact(detailInquiry)} title="點擊複製聯絡方式"><span>{detailInquiry.contact}</span><small aria-live="polite">{copiedContactId === detailInquiry.id ? "已複製" : "點擊複製"}</small></button>
              </section>
              <section className="quick-detail-section">
                <h3>需求重點</h3>
                <div className="quick-detail-tags">{detailInquiry.services.slice(0, 2).map((service) => <span key={service}>{service}</span>)}{detailInquiry.services.length > 2 && <span>+{detailInquiry.services.length - 2}</span>}</div>
                <ul className="quick-detail-summary">{detailInquiry.summary.slice(0, 3).map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
                <div className={`quick-detail-estimate${detailInquiry.budget && detailInquiry.budget !== "未設定" ? " has-budget" : ""}`}><span><small>網站初估</small><strong>{detailInquiry.estimate}</strong></span>{detailInquiry.budget && detailInquiry.budget !== "未設定" && <span><small>客戶預算</small><strong>{detailInquiry.budget}</strong></span>}</div>
                {relatedInquiries.length > 0 && <p className="quick-detail-related">這位客戶另有 {relatedInquiries.length} 筆需求，可在完整內容查看。</p>}
                {detailInquiry.note && <p className="quick-detail-note-indicator"><strong>有內部備註</strong><span>請至完整內容查看</span></p>}
              </section>
            </div>
            <footer className="quick-detail-footer">
              <button type="button" disabled={detailInquiry.contact === "未填寫"} onClick={() => copyContact(detailInquiry)}>{copiedContactId === detailInquiry.id ? "已複製" : "複製聯絡方式"}</button>
              <a className="quick-detail-primary" href={`/admin/inquiries/${encodeURIComponent(detailInquiry.id)}`}>查看完整內容</a>
            </footer>
          </aside>
        </div>
      )}
    </main>
  );
}
