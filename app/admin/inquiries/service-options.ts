export const inquiryServiceGroups = [
  { label: "電商／社群", services: ["網站橫幅／活動主視覺", "IG／FB 社群圖文", "影片封面／YouTube 縮圖", "商品主圖套版"] },
  { label: "平面印刷", services: ["活動／促銷海報", "傳單／宣傳單", "菜單設計", "名片／會員卡"] },
  { label: "其他設計", services: ["Resize", "修圖／去背", "簡報／版型模板"] },
] as const;

export const pendingInquiryService = "需求待確認";

export const inquiryServiceOptions = [
  ...inquiryServiceGroups.flatMap((group) => group.services),
  pendingInquiryService,
];
