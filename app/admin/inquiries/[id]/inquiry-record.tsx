"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { compactInquirySummary } from "../compact-summary";
import { caseStageLabels, editableCaseStages, getReplyStatusForStage, normalizeCaseStage, type CaseStage } from "../workflow-options";
import { inquiryServiceGroups, inquiryServiceOptions, pendingInquiryService } from "../service-options";

type InquiryStatus = CaseStage;
type ReplyStatus = "needs_reply" | "waiting_client" | "client_replied" | "scheduled" | "paused" | "completed";

type InquiryRecordData = {
  id: string;
  submittedAt: string;
  updatedAt: string;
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
  answersJson: string;
  status: InquiryStatus;
  replyStatus: ReplyStatus;
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  nextAction: string;
  note: string;
};

const statusLabels = caseStageLabels;

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseReadableAnswers(value: string) {
  return parseStringArray(value).flatMap((item) => {
    const line = item.trim();
    if (!line || line.startsWith("【") || line === "想進一步確認正式報價與可安排檔期，謝謝！") return [];
    const divider = line.indexOf("：");
    if (divider < 0) return [{ label: "補充說明", value: line }];
    return [{
      label: line.slice(0, divider).trim(),
      value: line.slice(divider + 1).trim(),
    }];
  });
}

function toDateInputValue(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function followUpDateToIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return new Date(`${value}T09:00:00+08:00`).toISOString();
}

export default function InquiryRecord({ inquiryId }: { inquiryId: string; displayName: string }) {
  const router = useRouter();
  const [inquiry, setInquiry] = useState<InquiryRecordData | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [contactCopied, setContactCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/inquiries/${encodeURIComponent(inquiryId)}`, { headers: { accept: "application/json" } })
      .then(async (response) => {
        const payload = await response.json() as { inquiry?: InquiryRecordData; error?: string };
        if (!response.ok || !payload.inquiry) throw new Error(payload.error || "無法讀取這筆需求。");
        return payload.inquiry;
      })
      .then((record) => {
        if (cancelled) return;
        const normalizedStatus = normalizeCaseStage(record.status, record.nextAction);
        setInquiry({ ...record, status: normalizedStatus });
      })
      .catch((error) => { if (!cancelled) setMessage(error instanceof Error ? error.message : "無法讀取這筆需求。"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [inquiryId]);

  const services = useMemo(() => inquiry ? parseStringArray(inquiry.servicesJson) : [], [inquiry]);
  const summary = useMemo(() => inquiry ? compactInquirySummary(parseStringArray(inquiry.summaryJson)) : [], [inquiry]);
  const fullAnswers = useMemo(() => inquiry ? parseReadableAnswers(inquiry.summaryJson) : [], [inquiry]);

  async function savePatch(patch: Partial<Pick<InquiryRecordData, "status" | "replyStatus" | "lastContactAt" | "nextFollowUpAt" | "note" | "estimateLow" | "estimateHigh" | "budget" | "servicesJson">>) {
    if (!inquiry) return;
    const previous = inquiry;
    setInquiry({ ...inquiry, ...patch });
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error("儲存失敗，請再試一次。");
      setMessage("變更已儲存");
    } catch (error) {
      setInquiry(previous);
      setMessage(error instanceof Error ? error.message : "儲存失敗，請再試一次。");
    } finally {
      setSaving(false);
    }
  }

  function selectCaseStage(stage: CaseStage) {
    if (!inquiry) return;
    setInquiry({ ...inquiry, status: stage, replyStatus: getReplyStatusForStage(stage) });
  }

  async function saveWorkflow() {
    if (!inquiry) return;
    await savePatch({
      status: inquiry.status,
      replyStatus: getReplyStatusForStage(inquiry.status),
      nextFollowUpAt: inquiry.nextFollowUpAt || null,
    });
  }

  async function savePricing() {
    if (!inquiry) return;
    const estimateLow = inquiry.estimateLow || inquiry.estimateHigh || 0;
    const estimateHigh = inquiry.estimateHigh || inquiry.estimateLow || 0;
    if (estimateHigh < estimateLow) {
      setMessage("網站初估最高金額不可低於最低金額。");
      return;
    }
    await savePatch({ estimateLow, estimateHigh, budget: inquiry.budget });
  }

  function toggleService(service: string) {
    if (!inquiry) return;
    const currentServices = parseStringArray(inquiry.servicesJson);
    const nextServices = currentServices.includes(service)
      ? currentServices.filter((item) => item !== service)
      : service === pendingInquiryService
        ? [pendingInquiryService]
        : [...currentServices.filter((item) => item !== pendingInquiryService), service];
    setInquiry({ ...inquiry, servicesJson: JSON.stringify(nextServices) });
  }

  async function saveServices() {
    if (!inquiry) return;
    if (services.length === 0) {
      setMessage("請至少選擇一個服務項目。");
      return;
    }
    await savePatch({ servicesJson: JSON.stringify(services) });
  }

  async function deleteInquiry() {
    if (!inquiry) return;
    setDeleting(true);
    setMessage("");
    try {
      const response = await fetch(`/api/inquiries/${encodeURIComponent(inquiry.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("刪除失敗，請再試一次。");
      router.replace("/admin/inquiries");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "刪除失敗，請再試一次。");
      setDeleting(false);
    }
  }

  async function copyContact() {
    try {
      await navigator.clipboard.writeText(contactValue);
      setContactCopied(true);
      window.setTimeout(() => setContactCopied(false), 1800);
    } catch {
      setMessage("無法自動複製，請手動選取聯絡方式。");
    }
  }

  if (loading) {
    return <main className="record-state"><span className="admin-brand-mark">S</span><strong>正在讀取需求…</strong></main>;
  }

  if (!inquiry) {
    return <main className="record-state"><span className="admin-brand-mark">S</span><strong>{message || "找不到這筆需求"}</strong><a href="/admin/inquiries">返回全部需求</a></main>;
  }

  const submittedAt = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(inquiry.submittedAt));
  const contactValue = inquiry.contact || inquiry.email || "未填寫";

  return (
    <main className="inquiry-record-page">
      <header className="record-topbar">
        <a className="admin-brand" href="/admin/inquiries"><span className="admin-brand-mark">S</span><span><strong>SAM</strong><small>STUDIO CONSOLE</small></span></a>
        <a className="record-back" href="/admin/inquiries">返回全部需求</a>
      </header>

      <div className="record-container">
        <div className="record-heading">
          <div><span>{inquiry.id}・{submittedAt}</span><h1>{inquiry.clientName}</h1><p>{inquiry.company || "個人委託"}</p></div>
          <span className={`status-badge status-${inquiry.status}`}><i />{statusLabels[inquiry.status]}</span>
        </div>

        {message && <div className={`record-message${message === "變更已儲存" ? " is-success" : ""}`} role="status">{message}</div>}

        <div className="record-grid">
          <div className="record-content">
            <section className="record-card">
              <div className="record-card-heading"><div><span>01</span><h2>聯絡資料</h2></div><small>客戶填寫內容</small></div>
              <div className="contact-grid"><div><span>姓名</span><strong>{inquiry.clientName}</strong></div><div><span>品牌／公司</span><strong>{inquiry.company || "未填寫"}</strong></div><div><span>您的聯絡方式</span><button className={`record-contact-copy${contactCopied ? " is-copied" : ""}`} type="button" onClick={copyContact} title="點擊複製聯絡方式"><strong>{contactValue}</strong><small aria-live="polite">{contactCopied ? "已複製" : "點擊複製"}</small></button></div></div>
            </section>

            <section className="record-card">
              <div className="record-card-heading"><div><span>02</span><h2>需求摘要</h2></div><small>{inquiry.projectType}</small></div>
              <div className="record-service-editor">
                <div className="record-service-editor-heading"><strong>服務項目</strong><small>已選 {services.length} 項</small></div>
                <div className="record-service-groups">
                  {inquiryServiceGroups.map((group) => (
                    <section className="record-service-group" key={group.label}>
                      <strong>{group.label}</strong>
                      <div className="record-service-options">
                        {group.services.map((service) => (
                          <label className={services.includes(service) ? "is-selected" : ""} key={service}>
                            <input type="checkbox" checked={services.includes(service)} onChange={() => toggleService(service)} />
                            <span>{service}</span>
                          </label>
                        ))}
                      </div>
                    </section>
                  ))}
                  {services.some((service) => !inquiryServiceOptions.includes(service as typeof inquiryServiceOptions[number])) && (
                    <section className="record-service-group">
                      <strong>其他已選項目</strong>
                      <div className="record-service-options">
                        {services.filter((service) => !inquiryServiceOptions.includes(service as typeof inquiryServiceOptions[number])).map((service) => (
                          <label className="is-selected" key={service}>
                            <input type="checkbox" checked onChange={() => toggleService(service)} />
                            <span>{service}</span>
                          </label>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
                <label className={services.includes(pendingInquiryService) ? "record-service-pending is-selected" : "record-service-pending"}>
                  <input type="checkbox" checked={services.includes(pendingInquiryService)} onChange={() => toggleService(pendingInquiryService)} />
                  <span>{pendingInquiryService}</span>
                </label>
                <button className="record-service-save" type="button" disabled={saving} onClick={() => { void saveServices(); }}>{saving ? "儲存中…" : "儲存服務項目"}</button>
              </div>
              <ul className="record-summary">{summary.map((item, index) => <li key={`${item}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><p>{item}</p></li>)}</ul>
              <div className="record-estimate record-price-editor">
                <div className="record-price-field">
                  <span>網站初估</span>
                  <div className="record-price-range">
                    <label><small>最低</small><div className="record-money-input"><span>NT$</span><input aria-label="網站初估最低金額" type="number" inputMode="numeric" min="0" step="100" value={inquiry.estimateLow || ""} onChange={(event) => setInquiry({ ...inquiry, estimateLow: Math.max(0, Math.round(Number(event.target.value) || 0)) })} placeholder="尚未估價" /></div></label>
                    <label><small>最高</small><div className="record-money-input"><span>NT$</span><input aria-label="網站初估最高金額" type="number" inputMode="numeric" min="0" step="100" value={inquiry.estimateHigh || ""} onChange={(event) => setInquiry({ ...inquiry, estimateHigh: Math.max(0, Math.round(Number(event.target.value) || 0)) })} placeholder="尚未估價" /></div></label>
                  </div>
                </div>
                <label className="record-price-field">
                  <span>客戶預算</span>
                  <div className="record-money-input"><span>NT$</span><input aria-label="客戶預算金額" type="number" inputMode="numeric" min="0" step="100" value={inquiry.budget ?? ""} onChange={(event) => setInquiry({ ...inquiry, budget: event.target.value ? Math.max(0, Math.round(Number(event.target.value))) : null })} placeholder="尚未設定" /></div>
                </label>
                <button className="record-price-save" type="button" disabled={saving} onClick={() => { void savePricing(); }}>{saving ? "儲存中…" : "儲存金額"}</button>
              </div>
              <details className="full-answers">
                <summary>查看所有填寫內容</summary>
                {fullAnswers.length > 0 ? (
                  <dl className="full-answer-list">
                    {fullAnswers.map((item, index) => (
                      <div className="full-answer-row" key={`${item.label}-${index}`}>
                        <dt>{item.label}</dt>
                        <dd>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : <p className="full-answer-empty">這筆需求沒有其他填寫內容。</p>}
              </details>
            </section>

            <section className="record-card">
              <div className="record-card-heading"><div><span>03</span><h2>處理與排程</h2></div><small>簡單管理案件</small></div>
              <label className="workflow-stage-picker record-stage-picker">
                <span>處理階段</span>
                <select value={inquiry.status} onChange={(event) => selectCaseStage(event.target.value as CaseStage)}>
                  {editableCaseStages.map((stage) => <option key={stage} value={stage}>{statusLabels[stage]}</option>)}
                </select>
              </label>
              <fieldset className="follow-up-preset-picker record-follow-up-picker">
                <legend>追蹤日期</legend>
                <label className="custom-follow-up-date"><span>選擇日期</span><input type="date" value={toDateInputValue(inquiry.nextFollowUpAt || "")} onChange={(event) => setInquiry({ ...inquiry, nextFollowUpAt: followUpDateToIso(event.target.value) })} /></label>
                <small className="quick-workflow-auto-note">未選日期則不安排追蹤。</small>
              </fieldset>
              <div className="record-workflow-actions"><button type="button" disabled={saving} onClick={saveWorkflow}>{saving ? "儲存中…" : "儲存"}</button></div>
            </section>

            <section className="record-card">
              <div className="record-card-heading"><div><span>04</span><h2>內部備註</h2></div><small>僅管理員可見</small></div>
              <textarea value={inquiry.note} onChange={(event) => setInquiry({ ...inquiry, note: event.target.value })} rows={6} placeholder="記錄聯絡進度、報價備註或下一步…" aria-label="內部備註" />
              <button className="record-save" type="button" disabled={saving} onClick={() => savePatch({ note: inquiry.note })}>{saving ? "儲存中…" : "儲存備註"}</button>
            </section>
          </div>

          <aside className="record-sidebar">
            <section className="record-card record-contact-actions">
              <h2>快速聯絡</h2>
              <button type="button" onClick={copyContact}>{contactCopied ? "聯絡方式已複製" : "複製聯絡方式"} <span>{contactCopied ? "✓" : "⌘"}</span></button>
            </section>

            <section className="record-card record-danger">
              <h2>刪除需求</h2>
              {!deleteConfirm ? (
                <><p>刪除後將無法復原，相關內容與備註也會一併移除。</p><button type="button" onClick={() => setDeleteConfirm(true)}>刪除這筆需求</button></>
              ) : (
                <div className="delete-confirmation" role="alert"><strong>確定要永久刪除？</strong><p>{inquiry.clientName} 的需求將無法復原。</p><div><button type="button" onClick={() => setDeleteConfirm(false)}>取消</button><button type="button" disabled={deleting} onClick={deleteInquiry}>{deleting ? "刪除中…" : "確認刪除"}</button></div></div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
