"use client";

import { useEffect, useState } from "react";

type SidebarCounts = {
  totalUnread: number;
  singleUnread: number;
  monthlyUnread: number;
};

type InquiryCountRow = { projectType?: string; status?: string; viewedAt?: string | null };
type MonthlyCountRow = { status?: string; viewedAt?: string | null };

const publicPricingUrl = "https://sam22391577.github.io/samdesign-pricing/calculator/";

function isSingleInquiry(item: InquiryCountRow) {
  const projectType = item.projectType?.trim().toLowerCase();
  return projectType !== "月方案" && projectType !== "monthly";
}

function isUnreadNew(item: { status?: string; viewedAt?: string | null }) {
  return item.status === "new" && !item.viewedAt;
}

export default function AdminSidebar({
  active,
  displayName,
  totalUnreadCount,
  singleUnreadCount,
  monthlyUnreadCount,
}: {
  active: "inquiries" | "monthly";
  displayName: string;
  totalUnreadCount?: number;
  singleUnreadCount?: number;
  monthlyUnreadCount?: number;
}) {
  const [customerNavOpen, setCustomerNavOpen] = useState(false);
  const [counts, setCounts] = useState<SidebarCounts>({
    totalUnread: totalUnreadCount ?? (singleUnreadCount ?? 0) + (monthlyUnreadCount ?? 0),
    singleUnread: singleUnreadCount ?? 0,
    monthlyUnread: monthlyUnreadCount ?? 0,
  });

  useEffect(() => {
    setCustomerNavOpen(window.sessionStorage.getItem("sam-admin-customer-nav") === "open");
  }, []);

  useEffect(() => {
    setCounts((current) => ({
      totalUnread: totalUnreadCount ?? (singleUnreadCount !== undefined && monthlyUnreadCount !== undefined ? singleUnreadCount + monthlyUnreadCount : current.totalUnread),
      singleUnread: singleUnreadCount ?? current.singleUnread,
      monthlyUnread: monthlyUnreadCount ?? current.monthlyUnread,
    }));
  }, [monthlyUnreadCount, singleUnreadCount, totalUnreadCount]);

  useEffect(() => {
    let cancelled = false;
    const loadUnreadCounts = () => {
      fetch("/api/inquiries", { headers: { accept: "application/json" } })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error("count load failed")))
        .then((payload: { inquiries?: InquiryCountRow[]; monthlyPlans?: MonthlyCountRow[] }) => {
          if (cancelled) return;
          const singleUnread = (payload.inquiries ?? []).filter(isSingleInquiry).filter(isUnreadNew).length;
          const monthlyUnread = (payload.monthlyPlans ?? []).filter(isUnreadNew).length;
          setCounts({ totalUnread: singleUnread + monthlyUnread, singleUnread, monthlyUnread });
        })
        .catch(() => undefined);
    };
    loadUnreadCounts();
    window.addEventListener("sam-admin-unread-updated", loadUnreadCounts);
    return () => {
      cancelled = true;
      window.removeEventListener("sam-admin-unread-updated", loadUnreadCounts);
    };
  }, []);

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
            <span aria-hidden="true">▤</span> 客戶需求 <b className={counts.totalUnread > 0 ? "has-unread" : "is-read"} aria-label={`${counts.totalUnread} 筆未讀新需求`}>{counts.totalUnread}</b>
          </button>
          {customerNavOpen && (
            <div className="customer-nav-options" id="customer-nav-options">
              <a className={`customer-nav-option ${counts.singleUnread > 0 ? "has-unread" : "is-read"}${active === "inquiries" ? " is-active" : ""}`} href="/admin/inquiries"><span>單次需求</span><b className="nav-unread-badge" aria-label={`${counts.singleUnread} 筆未讀新需求`}>{counts.singleUnread}</b></a>
              <a className={`customer-nav-option ${counts.monthlyUnread > 0 ? "has-unread" : "is-read"}${active === "monthly" ? " is-active" : ""}`} href="/admin/monthly"><span>月方案</span><b className="nav-unread-badge" aria-label={`${counts.monthlyUnread} 筆未讀新需求`}>{counts.monthlyUnread}</b></a>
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
