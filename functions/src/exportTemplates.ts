import { HttpsError } from "firebase-functions/v2/https";

const templates = {
  haAn: { plans: "template_KH.docx", reports: "template_BC.docx" },
  mamXanh: { plans: "MamXanh_KH.docx", reports: "MamXanh_BC.docx" },
} as const;

export function requireCenter(value: unknown) {
  if (value !== "haAn" && value !== "mamXanh")
    throw new HttpsError("failed-precondition","Chưa xác định cơ sở. Vui lòng nhờ Super Admin chọn Hạ An hoặc Mầm Xanh.");
  return value;
}

export function selectTemplate(value: unknown, kind: "plans" | "reports") {
  const center = requireCenter(value);
  return {center, filename: templates[center][kind]};
}
