"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { compactInquirySummary } from "./compact-summary";
import { caseStageLabels, editableCaseStages, getReplyStatusForStage, normalizeCaseStage, type CaseStage } from "./workflow-options";
import { inquiryServiceGroups as manualServiceGroups } from "./service-options";

type InquiryStatus = CaseStage;
type ReplyStatus = "needs_reply" | "waiting_client" | "client_replied" | "scheduled" | "paused" | "completed";
type StatusView = "todo" | "active" | "done" | "all";
type DateFilter = "all" | "today" | "week" | "month";
type CooperationView = "all" | "single" | "monthly";
type MetricView = "overdue" | "today" | "todo" | "unpaid";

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

type MonthlyPlanSummary = {
  id: string;
  clientName: string;
  company: string;
  contact: string;
  planName: string;
  monthlyFee: number;
  startMonth: string;
  endMonth: string | null;
  status: "active" | "paused" | "ended";
  paymentStatus: "unpaid" | "paid" | null;
  createdAt: string;
};

type MonthlyTaskSummary = {
  id: string;
  planId: string;
  title: string;
  service: string;
  dueDate: string | null;
  status: "pending" | "in_progress" | "waiting_client" | "completed";
};

type MetricCustomerItem = {
  id: string;
  kind: "single" | "monthly";
  name: string;
  detail: string;
  meta: string;
  inquiry?: Inquiry;
  plan?: MonthlyPlanSummary;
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

const cooperationFilters: Array<{ key: CooperationView; label: string }> = [
  { key: "all", label: "全部" },
  { key: "single", label: "單次服務" },
  { key: "monthly", label: "月方案" },
];

const monthlyPlanStatusLabels = { active: "合作中", paused: "暫停", ended: "已結束" } as const;

const publicPricingUrl = "https://sam22391577.github.io/samdesign-pricing/calculator/";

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
  const [monthlyPlans, setMonthlyPlans] = useState<MonthlyPlanSummary[]>([]);
  const [monthlyTasks, setMonthlyTasks] = useState<MonthlyTaskSummary[]>([]);
  const [cooperationFilter, setCooperationFilter] = useState<CooperationView>("all");
  const [customerNavOpen, setCustomerNavOpen] = useState(false);
  const [selectedMetric, setSelectedMetric] = useState<MetricView | null>(null);
  const [activeFilter, setActiveFilter] = useState<StatusView>("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [createCustomerOpen, setCreateCustomerOpen] = useState(false);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [createCustomerError, setCreateCustomerError] = useState("");
  const [manualServices, setManualServices] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState("");
  const [updatingStatuses, setUpdatingStatuses] = useState<Set<string>>(() => new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectedMonthlyPlanIds, setSelectedMonthlyPlanIds] = useState<Set<string>>(() => new Set());
  const [batchStatus, setBatchStatus] = useState<InquiryStatus>("negotiating");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDeleteArmed, setBatchDeleteArmed] = useState(false);
  const [detailInquiryId, setDetailInquiryId] = useState<string | null>(null);
  const [copiedContactId, setCopiedContactId] = useState<string | null>(null);
  const [dashboardNow] = useState(() => new Date().getTime());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/inquiries", { headers: { accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("無法同步資料庫");
        return response.json() as Promise<{ inquiries?: ApiInquiry[]; monthlyPlans?: MonthlyPlanSummary[]; monthlyTasks?: MonthlyTaskSummary[] }>;
      })
      .then((payload) => {
        if (cancelled) return;
        const persistedInquiries = (payload.inquiries ?? []).map(toInquiry);
        if (persistedInquiries.length > 0 || !previewMode) {
          setInquiries(persistedInquiries);
        }
        setMonthlyPlans(payload.monthlyPlans ?? []);
        setMonthlyTasks(payload.monthlyTasks ?? []);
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

  const filteredInquiries = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("zh-Hant");
    const startOfToday = new Date(dashboardNow);
    startOfToday.setHours(0, 0, 0, 0);
    return inquiries.filter((inquiry) => {
      const isOverdue = inquiry.nextFollowUpTime !== null
        && inquiry.nextFollowUpTime < dashboardNow
        && inquiry.replyStatus !== "completed";
      const matchesStatus = activeFilter === "all"
        || (activeFilter === "todo" && (["needs_reply", "client_replied"].includes(inquiry.replyStatus) || isOverdue))
        || (activeFilter === "active" && ["waiting_client", "scheduled", "paused"].includes(inquiry.replyStatus))
        || (activeFilter === "done" && (inquiry.replyStatus === "completed" || ["completed", "lost", "archived"].includes(inquiry.status)));
      const matchesProject = projectFilter === "all" || inquiry.projectType === projectFilter;
      const matchesDate = dateFilter === "all"
        || (dateFilter === "today" && inquiry.submittedTime >= startOfToday.getTime())
        || (dateFilter === "week" && inquiry.submittedTime >= dashboardNow - 7 * 24 * 60 * 60 * 1000)
        || (dateFilter === "month" && inquiry.submittedTime >= dashboardNow - 30 * 24 * 60 * 60 * 1000);
      const searchable = [inquiry.client, inquiry.company, inquiry.email, inquiry.contact, inquiry.id, ...inquiry.services]
        .join(" ")
        .toLocaleLowerCase("zh-Hant");
      return matchesStatus && matchesProject && matchesDate && (!keyword || searchable.includes(keyword));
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
  }, [activeFilter, dashboardNow, dateFilter, inquiries, projectFilter, search]);

  const monthlyTodoPlanIds = useMemo(() => new Set(monthlyTasks
    .filter((task) => ["pending", "in_progress"].includes(task.status))
    .map((task) => task.planId)), [monthlyTasks]);

  const filteredMonthlyPlans = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("zh-Hant");
    return monthlyPlans.filter((plan) => {
      const matchesStatus = activeFilter === "all"
        || (activeFilter === "todo" && (monthlyTodoPlanIds.has(plan.id) || (plan.paymentStatus !== "paid" && plan.status === "active")))
        || (activeFilter === "active" && ["active", "paused"].includes(plan.status))
        || (activeFilter === "done" && plan.status === "ended");
      const searchable = [plan.clientName, plan.company, plan.contact, plan.planName]
        .join(" ")
        .toLocaleLowerCase("zh-Hant");
      const matchesProject = projectFilter === "all" || projectFilter === "月方案";
      return matchesStatus && matchesProject && (!keyword || searchable.includes(keyword));
    });
  }, [activeFilter, monthlyPlans, monthlyTodoPlanIds, projectFilter, search]);

  const visibleInquiries = cooperationFilter === "monthly" ? [] : filteredInquiries;
  const visibleMonthlyPlans = cooperationFilter === "single" ? [] : filteredMonthlyPlans;

  const selectedInquiries = inquiries.filter((inquiry) => selectedIds.has(inquiry.id));
  const selectedMonthlyPlans = monthlyPlans.filter((plan) => selectedMonthlyPlanIds.has(plan.id));
  const filteredIds = visibleInquiries.map((inquiry) => inquiry.id);
  const filteredMonthlyPlanIds = visibleMonthlyPlans.map((plan) => plan.id);
  const selectedItemCount = selectedInquiries.length + selectedMonthlyPlans.length;
  const visibleItemCount = filteredIds.length + filteredMonthlyPlanIds.length;
  const allFilteredSelected = visibleItemCount > 0
    && filteredIds.every((id) => selectedIds.has(id))
    && filteredMonthlyPlanIds.every((id) => selectedMonthlyPlanIds.has(id));
  const detailInquiry = inquiries.find((inquiry) => inquiry.id === detailInquiryId) ?? null;
  const relatedInquiries = detailInquiry ? inquiries.filter((inquiry) => {
    const sameContact = detailInquiry.contact !== "未填寫" && inquiry.contact === detailInquiry.contact;
    return inquiry.id !== detailInquiry.id && (sameContact || (inquiry.client === detailInquiry.client && inquiry.company === detailInquiry.company));
  }) : [];

  const newCount = inquiries.filter((inquiry) => inquiry.replyStatus === "needs_reply").length;
  const waitingClientCount = inquiries.filter((inquiry) => inquiry.replyStatus === "waiting_client").length;
  const clientRepliedCount = inquiries.filter((inquiry) => inquiry.replyStatus === "client_replied").length;
  const needsReplyCount = newCount + clientRepliedCount;
  const singleActiveCount = inquiries.filter((inquiry) => ["waiting_client", "scheduled", "paused"].includes(inquiry.replyStatus)).length;
  const completedCount = inquiries.filter((inquiry) => inquiry.replyStatus === "completed" || ["completed", "lost", "archived"].includes(inquiry.status)).length;
  const todayDateKey = taipeiDateKey(dashboardNow);
  const todayFollowUpCount = inquiries.filter((inquiry) => inquiry.nextFollowUpAt && taipeiDateKey(inquiry.nextFollowUpAt) === todayDateKey && inquiry.replyStatus !== "completed").length;
  const overdueCount = inquiries.filter((inquiry) => inquiry.nextFollowUpTime !== null && inquiry.nextFollowUpTime < dashboardNow && inquiry.replyStatus !== "completed").length;
  const todoCount = inquiries.filter((inquiry) => ["needs_reply", "client_replied"].includes(inquiry.replyStatus) || isInquiryOverdue(inquiry, dashboardNow)).length;
  const monthlyActiveCount = monthlyPlans.filter((plan) => plan.status === "active").length;
  const monthlyCompletedCount = monthlyPlans.filter((plan) => plan.status === "ended").length;
  const monthlyTodoCount = monthlyPlans.filter((plan) => monthlyTodoPlanIds.has(plan.id) || (plan.paymentStatus !== "paid" && plan.status === "active")).length;
  const monthlyActionCount = monthlyTasks.filter((task) => ["pending", "in_progress"].includes(task.status)).length;
  const monthlyTodayCount = monthlyTasks.filter((task) => task.dueDate === todayDateKey && task.status !== "completed").length;
  const monthlyOverdueCount = monthlyTasks.filter((task) => task.dueDate && task.dueDate < todayDateKey && task.status !== "completed").length;
  const customerKeys = [
    ...inquiries.map((inquiry) => inquiry.contact !== "未填寫" ? inquiry.contact : `${inquiry.client}|${inquiry.company}`),
    ...monthlyPlans.map((plan) => plan.contact || `${plan.clientName}|${plan.company}`),
  ].map((value) => value.trim().toLocaleLowerCase("zh-Hant"));
  const customerCount = new Set(customerKeys).size;
  const combinedTodoCount = needsReplyCount + monthlyActionCount;
  const todayDueCount = todayFollowUpCount + monthlyTodayCount;
  const combinedOverdueCount = overdueCount + monthlyOverdueCount;
  const unpaidPlanCount = monthlyPlans.filter((plan) => plan.status === "active" && plan.paymentStatus !== "paid").length;
  const countForView = (single: number, monthly: number) => cooperationFilter === "single" ? single : cooperationFilter === "monthly" ? monthly : single + monthly;
  const singleMetricItem = (inquiry: Inquiry, detail: string, meta: string): MetricCustomerItem => ({
    id: inquiry.id,
    kind: "single",
    name: inquiry.client,
    detail,
    meta,
    inquiry,
  });
  const monthlyMetricItem = (task: MonthlyTaskSummary, plan: MonthlyPlanSummary, meta: string): MetricCustomerItem => ({
    id: `${plan.id}-${task.id}`,
    kind: "monthly",
    name: plan.clientName,
    detail: task.title,
    meta,
    plan,
  });
  const monthlyTaskItems = (predicate: (task: MonthlyTaskSummary) => boolean, meta: (task: MonthlyTaskSummary) => string) => monthlyTasks.flatMap((task) => {
    if (!predicate(task)) return [];
    const plan = monthlyPlans.find((item) => item.id === task.planId);
    return plan ? [monthlyMetricItem(task, plan, meta(task))] : [];
  });
  const metricItems: Record<MetricView, MetricCustomerItem[]> = {
    overdue: [
      ...inquiries.filter((inquiry) => isInquiryOverdue(inquiry, dashboardNow)).map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", "已逾期")),
      ...monthlyTaskItems((task) => Boolean(task.dueDate && task.dueDate < todayDateKey && task.status !== "completed"), (task) => task.dueDate || "已逾期"),
    ],
    today: [
      ...inquiries.filter((inquiry) => inquiry.nextFollowUpAt && taipeiDateKey(inquiry.nextFollowUpAt) === todayDateKey && inquiry.replyStatus !== "completed").map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", "今天到期")),
      ...monthlyTaskItems((task) => task.dueDate === todayDateKey && task.status !== "completed", () => "今天到期"),
    ],
    todo: [
      ...inquiries.filter((inquiry) => ["needs_reply", "client_replied"].includes(inquiry.replyStatus)).map((inquiry) => singleMetricItem(inquiry, inquiry.services.slice(0, 2).join("、") || "單次需求", replyStatusLabels[inquiry.replyStatus])),
      ...monthlyTaskItems((task) => ["pending", "in_progress"].includes(task.status), (task) => task.status === "in_progress" ? "製作中" : "待處理"),
    ],
    unpaid: monthlyPlans
      .filter((plan) => plan.status === "active" && plan.paymentStatus !== "paid")
      .map((plan) => ({ id: plan.id, kind: "monthly" as const, name: plan.clientName, detail: plan.planName, meta: "待收款", plan })),
  };
  const metricLabels: Record<MetricView, string> = { overdue: "已逾期", today: "今天到期", todo: "待處理", unpaid: "待收款" };
  const activeMetricItems = selectedMetric ? metricItems[selectedMetric] : [];
  const todayParts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).formatToParts(new Date(dashboardNow));
  const todayPart = (type: Intl.DateTimeFormatPartTypes) => todayParts.find((part) => part.type === type)?.value ?? "";
  const todayLabel = `${todayPart("year")}年${todayPart("month")}月${todayPart("day")}日・${todayPart("weekday")}`;
  const extraFilterCount = Number(projectFilter !== "all") + Number(dateFilter !== "all");
  const hasActiveFilters = cooperationFilter !== "all" || projectFilter !== "all" || dateFilter !== "all" || search.trim().length > 0;

  function resetFilters() {
    setProjectFilter("all");
    setDateFilter("all");
  }

  function clearAllFilters() {
    resetFilters();
    setActiveFilter("all");
    setCooperationFilter("all");
    setSearch("");
  }

  function openInquiryDetail(inquiry: Inquiry) {
    setDetailInquiryId(inquiry.id);
  }

  function showCustomerType(type: Exclude<CooperationView, "all">) {
    setActiveFilter("all");
    setCooperationFilter(type);
    setProjectFilter("all");
    setDateFilter("all");
    setSearch("");
    setCustomerNavOpen(true);
    window.requestAnimationFrame(() => document.getElementById("customer-list")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function openMetricCustomer(item: MetricCustomerItem) {
    if (item.kind === "single" && item.inquiry) {
      openInquiryDetail(item.inquiry);
      return;
    }
    if (item.plan) window.location.href = `/admin/monthly?plan=${encodeURIComponent(item.plan.id)}`;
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

  function toggleSelection(id: string) {
    setBatchDeleteArmed(false);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleMonthlyPlanSelection(id: string) {
    setBatchDeleteArmed(false);
    setSelectedMonthlyPlanIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllFiltered() {
    setBatchDeleteArmed(false);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allFilteredSelected) filteredIds.forEach((id) => next.delete(id));
      else filteredIds.forEach((id) => next.add(id));
      return next;
    });
    setSelectedMonthlyPlanIds((current) => {
      const next = new Set(current);
      if (allFilteredSelected) filteredMonthlyPlanIds.forEach((id) => next.delete(id));
      else filteredMonthlyPlanIds.forEach((id) => next.add(id));
      return next;
    });
  }

  async function batchUpdateStatus(nextStatus: InquiryStatus) {
    if (batchBusy || selectedInquiries.length === 0) return;
    setBatchBusy(true);
    setBatchDeleteArmed(false);
    setLoadError("");

    const results = await Promise.all(selectedInquiries.map(async (inquiry) => {
      if (!inquiry.persisted) return { id: inquiry.id, ok: true };
      try {
        const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ status: nextStatus, replyStatus: getReplyStatusForStage(nextStatus) }),
        });
        return { id: inquiry.id, ok: response.ok };
      } catch {
        return { id: inquiry.id, ok: false };
      }
    }));

    const successfulIds = new Set(results.filter((result) => result.ok).map((result) => result.id));
    const failedIds = new Set(results.filter((result) => !result.ok).map((result) => result.id));
    setInquiries((current) => current.map((inquiry) => successfulIds.has(inquiry.id) ? { ...inquiry, status: nextStatus, replyStatus: getReplyStatusForStage(nextStatus) } : inquiry));
    setSelectedIds(failedIds);
    if (failedIds.size > 0) setLoadError(`${failedIds.size} 筆狀態更新失敗，已保留選取以便重試。`);
    setBatchBusy(false);
  }

  async function batchDelete() {
    if (batchBusy || selectedItemCount === 0) return;
    if (!batchDeleteArmed) {
      setBatchDeleteArmed(true);
      return;
    }

    setBatchBusy(true);
    setLoadError("");
    const inquiryResults = await Promise.all(selectedInquiries.map(async (inquiry) => {
      if (!inquiry.persisted) return { id: inquiry.id, ok: true };
      try {
        const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, {
          method: "DELETE",
          headers: { accept: "application/json" },
        });
        return { id: inquiry.id, ok: response.ok };
      } catch {
        return { id: inquiry.id, ok: false };
      }
    }));

    const monthlyPlanResults = await Promise.all(selectedMonthlyPlans.map(async (plan) => {
      try {
        const response = await fetch(`/api/monthly-plans/${encodeURIComponent(plan.id)}`, {
          method: "DELETE",
          headers: { accept: "application/json" },
        });
        return { id: plan.id, ok: response.ok };
      } catch {
        return { id: plan.id, ok: false };
      }
    }));

    const successfulIds = new Set(inquiryResults.filter((result) => result.ok).map((result) => result.id));
    const failedIds = new Set(inquiryResults.filter((result) => !result.ok).map((result) => result.id));
    const successfulMonthlyPlanIds = new Set(monthlyPlanResults.filter((result) => result.ok).map((result) => result.id));
    const failedMonthlyPlanIds = new Set(monthlyPlanResults.filter((result) => !result.ok).map((result) => result.id));
    setInquiries((current) => current.filter((inquiry) => !successfulIds.has(inquiry.id)));
    setSelectedIds(failedIds);
    setMonthlyPlans((current) => current.filter((plan) => !successfulMonthlyPlanIds.has(plan.id)));
    setMonthlyTasks((current) => current.filter((task) => !successfulMonthlyPlanIds.has(task.planId)));
    setSelectedMonthlyPlanIds(failedMonthlyPlanIds);
    setDetailInquiryId((current) => current && successfulIds.has(current) ? null : current);
    const failedCount = failedIds.size + failedMonthlyPlanIds.size;
    if (failedCount > 0) setLoadError(`${failedCount} 筆刪除失敗，已保留選取以便重試。`);
    setBatchDeleteArmed(false);
    setBatchBusy(false);
  }

  return (
    <main className="inquiry-app">
      <aside className="inquiry-sidebar">
        <a className="admin-brand" href={publicPricingUrl} aria-label="返回 Sam Design Studio 試算網站">
          <span className="admin-brand-mark">S</span>
          <span><strong>SAM</strong><small>STUDIO CONSOLE</small></span>
        </a>

        <nav className="admin-nav" aria-label="後台導覽">
          <span className="nav-label">工作台</span>
          <div className={`customer-nav-group${customerNavOpen ? " is-open" : ""}`}>
            <button className="nav-item is-active" type="button" aria-expanded={customerNavOpen} aria-controls="customer-nav-options" onClick={() => setCustomerNavOpen((current) => !current)}><span aria-hidden="true">▤</span> 客戶需求 <b>{needsReplyCount}</b></button>
            {customerNavOpen && (
              <div className="customer-nav-options" id="customer-nav-options">
                <button className={cooperationFilter === "single" ? "is-active" : ""} type="button" onClick={() => showCustomerType("single")}><span>單次需求</span><b>{inquiries.length} 組</b></button>
                <button className={cooperationFilter === "monthly" ? "is-active" : ""} type="button" onClick={() => showCustomerType("monthly")}><span>月方案</span><b>{monthlyPlans.length} 組</b></button>
              </div>
            )}
          </div>
          <span className="nav-label">管理</span>
          <a className="nav-item" href={publicPricingUrl} target="_blank" rel="noreferrer"><span aria-hidden="true">⌁</span> 前台試算</a>
        </nav>

        <div className="admin-profile">
          <span className="profile-avatar">S</span>
          <span><strong>{displayName}</strong><small>網站管理員</small></span>
        </div>
      </aside>

      <section className="inquiry-main">
        <header className="admin-header">
          <div>
            <p>{todayLabel}</p>
            <h1>客戶工作台</h1>
            <span className="admin-header-subtitle">{customerCount} 位客戶・工作集中管理</span>
          </div>
          <div className="header-actions">
            <label className="admin-search">
              <span aria-hidden="true">⌕</span>
              <span className="sr-only">搜尋客戶需求</span>
              <input ref={searchInputRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜尋姓名、品牌或需求…" />
              <kbd>⌘ K</kbd>
            </label>
            <a className="primary-admin-button" href={publicPricingUrl} target="_blank" rel="noreferrer">開啟前台試算</a>
          </div>
        </header>

        {loadError && <div className="admin-sync-note" role="status">{loadError}</div>}

        <section className="metric-overview" id="overview" aria-label="需求處理摘要">
          <div className="metric-grid">
            <button className={`metric-card is-clickable${combinedOverdueCount > 0 ? " is-urgent" : ""}${selectedMetric === "overdue" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "overdue"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "overdue" ? null : "overdue")}>
              <span className="metric-icon" aria-hidden="true">!</span>
              <div><span>已逾期</span><strong>{combinedOverdueCount}</strong><small><b>單次 {overdueCount}</b><i>月方案 {monthlyOverdueCount}</i></small></div>
            </button>
            <button className={`metric-card is-clickable${selectedMetric === "today" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "today"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "today" ? null : "today")}>
              <span className="metric-icon" aria-hidden="true">今</span>
              <div><span>今天到期</span><strong>{todayDueCount}</strong><small><b>單次 {todayFollowUpCount}</b><i>月方案 {monthlyTodayCount}</i></small></div>
            </button>
            <button className={`metric-card is-clickable${selectedMetric === "todo" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "todo"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "todo" ? null : "todo")}>
              <span className="metric-icon" aria-hidden="true">回</span>
              <div><span>待處理</span><strong>{combinedTodoCount}</strong><small><b>單次 {needsReplyCount}</b><i>月方案 {monthlyActionCount}</i></small></div>
            </button>
            <button className={`metric-card is-clickable${unpaidPlanCount > 0 ? " is-urgent" : ""}${selectedMetric === "unpaid" ? " is-active" : ""}`} type="button" aria-expanded={selectedMetric === "unpaid"} aria-controls="metric-customer-list" onClick={() => setSelectedMetric((current) => current === "unpaid" ? null : "unpaid")}>
              <span className="metric-icon" aria-hidden="true">收</span>
              <div><span>待收款</span><strong>{unpaidPlanCount}</strong><small><b>月方案</b><i>本月尚未收款</i></small></div>
            </button>
          </div>

          {selectedMetric && (
            <section className="metric-customer-panel" id="metric-customer-list" aria-labelledby="metric-customer-title">
              <header><div><h2 id="metric-customer-title">{metricLabels[selectedMetric]}</h2><span>{activeMetricItems.length} 筆</span></div><button type="button" onClick={() => setSelectedMetric(null)}>關閉</button></header>
              {activeMetricItems.length > 0 ? (
                <div className="metric-customer-list">
                  {activeMetricItems.map((item) => (
                    <button key={item.id} type="button" onClick={() => openMetricCustomer(item)} aria-label={`開啟 ${item.name} 的${item.kind === "monthly" ? "月方案" : "需求"}`}>
                      <span className="client-avatar">{item.name.slice(0, 1)}</span>
                      <span><strong>{item.name}</strong><small>{item.detail}</small></span>
                      <span><small>{item.meta}</small><b className={`work-type-tag is-${item.kind}`}>{item.kind === "monthly" ? "月方案" : "單次"}</b></span>
                    </button>
                  ))}
                </div>
              ) : <div className="metric-customer-empty">目前沒有項目</div>}
            </section>
          )}
        </section>

        <section className="response-panel" id="customer-list">
          <div className="panel-heading">
            <div><h2>客戶與需求</h2><span>目前顯示 {visibleInquiries.length + visibleMonthlyPlans.length} 筆</span></div>
            <div className="panel-tools">
              <button className="add-customer-button" type="button" onClick={() => { setCreateCustomerError(""); setCreateCustomerOpen(true); }}>新增客戶</button>
              <div className="filter-control">
                <button className={filterOpen || extraFilterCount > 0 ? "is-active" : ""} type="button" aria-expanded={filterOpen} aria-controls="inquiry-filter-menu" onClick={() => setFilterOpen((current) => !current)}>
                  篩選{extraFilterCount > 0 && <b>{extraFilterCount}</b>} <span>{filterOpen ? "⌃" : "⌄"}</span>
                </button>
                {filterOpen && (
                  <div className="filter-popover" id="inquiry-filter-menu" role="dialog" aria-label="篩選客戶需求">
                    <div className="filter-popover-heading"><strong>篩選需求</strong><button type="button" onClick={() => setFilterOpen(false)} aria-label="關閉篩選">×</button></div>
                    <label><span>合作方式</span><select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}><option value="all">全部方式</option><option value="單次設計">單次設計</option><option value="月方案">月方案</option></select></label>
                    <label><span>收到時間</span><select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as DateFilter)}><option value="all">不限時間</option><option value="today">今天收到</option><option value="week">最近 7 天</option><option value="month">最近 30 天</option></select></label>
                    <div className="filter-popover-actions"><button type="button" onClick={resetFilters}>清除條件</button><button type="button" onClick={() => setFilterOpen(false)}>完成</button></div>
                  </div>
                )}
              </div>
              <button type="button" onClick={exportCsv}>下載資料</button>
            </div>
          </div>

          <div className="cooperation-tabs" role="tablist" aria-label="依合作類型篩選">
            {cooperationFilters.map((filter) => <button key={filter.key} className={cooperationFilter === filter.key ? "is-active" : ""} type="button" role="tab" aria-selected={cooperationFilter === filter.key} onClick={() => setCooperationFilter(filter.key)}>
              {filter.label}<span>{filter.key === "all" ? inquiries.length + monthlyPlans.length : filter.key === "single" ? inquiries.length : monthlyPlans.length}</span>
            </button>)}
          </div>

          <div className="status-tabs" role="tablist" aria-label="依狀態篩選">
            {filters.map((filter) => {
              const count = filter.key === "all"
                ? countForView(inquiries.length, monthlyPlans.length)
                : filter.key === "todo"
                  ? countForView(todoCount, monthlyTodoCount)
                  : filter.key === "active"
                    ? countForView(singleActiveCount, monthlyActiveCount)
                    : countForView(completedCount, monthlyCompletedCount);
              return (
                <button key={filter.key} className={activeFilter === filter.key ? "is-active" : ""} type="button" role="tab" aria-selected={activeFilter === filter.key} onClick={() => setActiveFilter(filter.key)}>
                  {filter.label}<span>{count}</span>
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <div className="active-filter-bar" aria-label="目前篩選條件">
              <span>目前顯示</span>
              {cooperationFilter !== "all" && <button type="button" onClick={() => setCooperationFilter("all")}>類型：{cooperationFilter === "single" ? "單次服務" : "月方案"} <i>×</i></button>}
              {search.trim() && <button type="button" onClick={() => setSearch("")}>搜尋：{search.trim()} <i>×</i></button>}
              {projectFilter !== "all" && <button type="button" onClick={() => setProjectFilter("all")}>方式：{projectFilter} <i>×</i></button>}
              {dateFilter !== "all" && <button type="button" onClick={() => setDateFilter("all")}>時間：{dateFilterLabels[dateFilter]} <i>×</i></button>}
              <button className="clear-filter-button" type="button" onClick={clearAllFilters}>清除全部</button>
            </div>
          )}

          {selectedItemCount > 0 && (
            <div className="batch-action-bar" aria-label="批次管理">
              <div className="batch-action-summary">
                <strong>已選取 {selectedItemCount} 筆</strong>
                <button type="button" onClick={() => { setSelectedIds(new Set()); setSelectedMonthlyPlanIds(new Set()); setBatchDeleteArmed(false); }}>取消選取</button>
              </div>
              <div className="batch-action-controls">
                {selectedMonthlyPlans.length === 0 && <>
                  <label>
                    <span className="sr-only">批次修改狀態</span>
                    <select value={batchStatus} disabled={batchBusy} onChange={(event) => setBatchStatus(event.target.value as InquiryStatus)}>
                      {editableStatuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
                    </select>
                  </label>
                  <button type="button" disabled={batchBusy} onClick={() => batchUpdateStatus(batchStatus)}>更新狀態</button>
                  <button type="button" disabled={batchBusy} onClick={() => batchUpdateStatus("archived")}>封存</button>
                </>}
                <button className={`batch-delete${batchDeleteArmed ? " is-armed" : ""}`} type="button" disabled={batchBusy} onClick={batchDelete}>
                  {batchDeleteArmed ? `確認刪除 ${selectedItemCount} 筆` : "刪除"}
                </button>
              </div>
            </div>
          )}

          <div className="response-table-wrap">
            <table className="response-table">
              <thead><tr><th><input className="selection-checkbox" type="checkbox" checked={allFilteredSelected} onChange={toggleAllFiltered} aria-label="選取目前顯示的全部項目" /></th><th>客戶</th><th>類型</th><th>服務／方案</th><th>日期</th><th>狀態</th></tr></thead>
              <tbody>
                {visibleMonthlyPlans.map((plan) => {
                  const planTasks = monthlyTasks.filter((task) => task.planId === plan.id);
                  const nextTask = planTasks.filter((task) => task.dueDate && task.status !== "completed").sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""))[0];
                  return (
                  <tr key={plan.id} className={`is-clickable monthly-table-row${selectedMonthlyPlanIds.has(plan.id) ? " is-selected" : ""}`} tabIndex={0} role="button" aria-label={`管理 ${plan.clientName} 的月方案`} onClick={() => { window.location.href = "/admin/monthly"; }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") window.location.href = "/admin/monthly"; }}>
                    <td><input className="selection-checkbox" type="checkbox" checked={selectedMonthlyPlanIds.has(plan.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggleMonthlyPlanSelection(plan.id)} aria-label={`選取 ${plan.clientName} 的月方案`} /></td>
                    <td><div className="client-cell"><span className="client-avatar">{plan.clientName.slice(0, 1)}</span><span><strong>{plan.clientName}</strong><small>{plan.company || "個人委託"}</small></span></div></td>
                    <td><span className="work-type-tag is-monthly">月方案</span></td>
                    <td><div className="service-tags"><span>{plan.planName}</span></div></td>
                    <td><span className="follow-up-cell"><strong>{nextTask?.dueDate || "尚未安排"}</strong><small>{nextTask?.title || `${planTasks.length} 項本月工作`}</small></span></td>
                    <td><span className={`monthly-plan-stage is-${plan.status}`}>{monthlyPlanStatusLabels[plan.status]}</span></td>
                  </tr>
                );})}
                {visibleInquiries.map((inquiry) => (
                  <tr key={inquiry.id} className={`is-clickable${selectedIds.has(inquiry.id) ? " is-selected" : ""}`} tabIndex={0} role="button" aria-label={`查看 ${inquiry.client} 的需求`} onClick={() => openInquiryDetail(inquiry)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") openInquiryDetail(inquiry); }}>
                    <td><input className="selection-checkbox" type="checkbox" checked={selectedIds.has(inquiry.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggleSelection(inquiry.id)} aria-label={`選取 ${inquiry.client} 的需求`} /></td>
                    <td><div className="client-cell"><span className="client-avatar">{inquiry.client.slice(0, 1)}</span><span><strong>{inquiry.client}</strong><small>{inquiry.company}</small></span></div></td>
                    <td><span className="work-type-tag is-single">單次</span></td>
                    <td><div className="service-tags">{inquiry.services.slice(0, 2).map((service) => <span key={service}>{service}</span>)}</div></td>
                    <td><span className={`follow-up-cell${isInquiryOverdue(inquiry, dashboardNow) ? " is-overdue" : ""}`}><strong>{inquiry.nextFollowUpAt ? formatTaipeiDateTime(inquiry.nextFollowUpAt) : "尚未安排"}</strong></span></td>
                    <td><StatusEditor inquiry={inquiry} updating={updatingStatuses.has(inquiry.id)} onChange={(status) => updateInquiryStatus(inquiry, status)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mobile-response-list">
              {visibleMonthlyPlans.map((plan) => {
                const planTasks = monthlyTasks.filter((task) => task.planId === plan.id && task.status !== "completed");
                return <article key={plan.id} className={`mobile-response-card monthly-mobile-card${selectedMonthlyPlanIds.has(plan.id) ? " is-selected" : ""}`}>
                  <div className="mobile-card-topline"><span className="mobile-card-select"><input className="selection-checkbox" type="checkbox" checked={selectedMonthlyPlanIds.has(plan.id)} onChange={() => toggleMonthlyPlanSelection(plan.id)} aria-label={`選取 ${plan.clientName} 的月方案`} /><span className="work-type-tag is-monthly">月方案</span></span><small>{monthlyPlanStatusLabels[plan.status]}</small></div>
                  <button className="mobile-card-open" type="button" onClick={() => { window.location.href = "/admin/monthly"; }} aria-label={`管理 ${plan.clientName} 的月方案`}>
                    <span className="mobile-card-identity"><span className="client-avatar">{plan.clientName.slice(0, 1)}</span><span><strong>{plan.clientName}</strong><small>{plan.planName}</small></span></span>
                    <span className="mobile-card-footer"><span><small>日期</small><strong>{planTasks.find((task) => task.dueDate)?.dueDate || "尚未安排"}</strong></span><span><small>狀態</small><strong>{monthlyPlanStatusLabels[plan.status]}</strong></span></span>
                  </button>
                </article>;
              })}
              {visibleInquiries.map((inquiry) => (
                <article key={inquiry.id} className={`mobile-response-card${selectedIds.has(inquiry.id) ? " is-selected" : ""}`}>
                  <div className="mobile-card-topline"><span className="mobile-card-select"><input className="selection-checkbox" type="checkbox" checked={selectedIds.has(inquiry.id)} onChange={() => toggleSelection(inquiry.id)} aria-label={`選取 ${inquiry.client} 的需求`} /><span className="work-type-tag is-single">單次</span></span><small>{inquiry.relativeTime}</small></div>
                  <button className="mobile-card-open" type="button" onClick={() => openInquiryDetail(inquiry)} aria-label={`查看 ${inquiry.client} 的需求`}>
                    <span className="mobile-card-identity"><span className="client-avatar">{inquiry.client.slice(0, 1)}</span><span><strong>{inquiry.client}</strong><small>{inquiry.company}</small></span></span>
                    <span className="mobile-card-services">{inquiry.services.slice(0, 3).map((service) => <i key={service}>{service}</i>)}</span>
                    <span className="mobile-card-footer"><span><small>日期</small><strong>{inquiry.nextFollowUpAt ? formatTaipeiDateTime(inquiry.nextFollowUpAt) : "尚未安排"}</strong></span><span><small>狀態</small><strong>{statusLabels[inquiry.status]}</strong></span></span>
                  </button>
                </article>
              ))}
            </div>
            {visibleInquiries.length + visibleMonthlyPlans.length === 0 && <div className="empty-responses"><span>⌕</span><strong>找不到符合的需求</strong><small>試著清除搜尋文字或切換篩選條件。</small></div>}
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
              <label><span>合作方式</span><select name="projectType" defaultValue="尚未確認"><option value="尚未確認">尚未確認</option><option value="單次設計">單次設計</option><option value="月方案">月方案</option></select></label>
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
              <div><span>快速處理</span><strong>{detailInquiry.projectType}</strong></div>
              <button type="button" onClick={() => setDetailInquiryId(null)} aria-label="關閉需求內容">×</button>
            </header>
            <div className="quick-detail-scroll">
              <div className="quick-detail-identity">
                <span className="detail-avatar">{detailInquiry.client.slice(0, 1)}</span>
                <div><h2 id="quick-detail-title">{detailInquiry.client}</h2><p>{detailInquiry.company}</p></div>
                <ReplyStatusBadge status={detailInquiry.replyStatus} />
              </div>
              <div className="quick-detail-status">
                <span>案件進度</span>
                <strong className={`quick-stage-label status-${detailInquiry.status}`}>{statusLabels[detailInquiry.status]}</strong>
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
