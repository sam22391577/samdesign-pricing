import type { Metadata } from "next";
import { chatGPTSignOutPath, getChatGPTUser, requireChatGPTUser } from "../../chatgpt-auth";
import { isInquiryAdminEmail } from "../../inquiry-admin-access";
import MonthlyDashboard from "./monthly-dashboard";
import "../inquiries/inquiries.css";
import "./monthly.css";
import "../unified-drawer.css";
import "../unified-list.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "月方案管理｜Sam Design Studio",
  description: "管理月方案客戶、每月額度、服務交期與收款狀態。",
};

export default async function MonthlyManagementPage() {
  const previewMode = process.env.NODE_ENV !== "production";
  const user = previewMode
    ? await getChatGPTUser() ?? { displayName: "Sam", email: "preview@local" }
    : await requireChatGPTUser("/admin/monthly");
  if (!previewMode && !isInquiryAdminEmail(user.email)) {
    return (
      <main className="admin-access-denied">
        <span className="admin-brand-mark">S</span>
        <p>PRIVATE WORKSPACE</p>
        <h1>這個管理頁面是私人空間</h1>
        <span>目前登入的帳號沒有管理權限。請改用已授權的 Sam Design Studio 管理帳號。</span>
        <a href={chatGPTSignOutPath("/admin/monthly")}>切換登入帳號</a>
      </main>
    );
  }
  return <MonthlyDashboard displayName={user.displayName} />;
}
