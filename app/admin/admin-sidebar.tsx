"use client";

import { useEffect, useState } from "react";

type SidebarCounts = {
  needsReply: number;
  inquiries: number;
  monthlyPlans: number;
};

type InquiryCountRow = { replyStatus?: string; projectType?: string };

const publicPricingUrl = "https://sam22391577.github.io/samdesign-pricing/calculator/";

function isSingleInquiry(item: InquiryCountRow) {
  const projectType = item.projectType?.trim().toLowerCase();
  return projectType !== "月方案" && projectType !== "monthly";
}

export default function AdminSidebar({
  active,
  displayName,
  needsReplyCount,
  inquiryCount,
  monthlyPlanCount,
}: {
  active: "inquiries" | "monthly";
  displayName: string;
  needsReplyCount?: number;
  inquiryCount?: number;
  monthlyPlanCount?: number;
}) {
  const [customerNavOpen, setCustomerNavOpen] = useState(false);
  const [counts, setCounts] = useState<SidebarCounts>({
    needsReply: needsReplyCount ?? 0,
    inquiries: inquiryCount ?? 0,
    monthlyPlans: monthlyPlanCount ?? 0,
  });

  useEffect(() => {
    setCustomerNavOpen(window.sessionStorage.getItem("sam-admin-customer-nav") === "open");
  }, []);

  useEffect(() => {
    setCounts((current) => ({
      needsReply: needsReplyCount ?? current.needsReply,
      inquiries: inquiryCount ?? current.inquiries,
      monthlyPlans: monthlyPlanCount ?? current.monthlyPlans,
    }));
  }, [inquiryCount, monthlyPlanCount, needsReplyCount]);

  useEffect(() => {
    if (needsReplyCount !== undefined && inquiryCount !== undefined && monthlyPlanCount !== undefined) return;
    let cancelled = false;
    fetch("/api/inquiries", { headers: { accept: "application/json" } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("count load failed")))
      .then((payload: { inquiries?: InquiryCountRow[]; monthlyPlans?: unknown[] }) => {
        if (cancelled) return;
        const inquiries = (payload.inquiries ?? []).filter(isSingleInquiry);
        setCounts({
          needsReply: inquiries.filter((item) => ["needs_reply", "client_replied"].includes(item.replyStatus ?? "")).length,
          inquiries: inquiries.length,
          monthlyPlans: (payload.monthlyPlans ?? []).length,
        });
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [inquiryCount, monthlyPlanCount, needsReplyCount]);

  function toggleCustomerNav() {
    setCustomerNavOpen((current) => {
      const next = !current;
      window.sessionStorage.setItem("sam-admin-customer-nav", next ? "open" : "closed");
      return next;
    });
  }

  return (
    <aside className="inquiry-sidebar">
      <a className="admin-brand" href={publicPricingUrl} aria-label="返回 Sam Design Studio 試算網站">
        <span className="admin-brand-mark">S</span>
        <span><strong>SAM</strong><small>STUDIO CONSOLE</small></span>
      </a>

      <nav className="admin-nav" aria-label="後台導覽">
        <span className="nav-label">工作台</span>
        <div className={`customer-nav-group${customerNavOpen ? " is-open" : ""}`}>
          <button className="nav-item is-active" type="button" aria-expanded={customerNavOpen} aria-controls="customer-nav-options" onClick={toggleCustomerNav}>
            <span aria-hidden="true">▤</span> 客戶需求 <b>{counts.needsReply}</b>
          </button>
          {customerNavOpen && (
            <div className="customer-nav-options" id="customer-nav-options">
              <a className={active === "inquiries" ? "is-active" : ""} href="/admin/inquiries"><span>單次需求</span><b>{counts.inquiries} 組</b></a>
              <a className={active === "monthly" ? "is-active" : ""} href="/admin/monthly"><span>月方案</span><b>{counts.monthlyPlans} 組</b></a>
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
  );
}
