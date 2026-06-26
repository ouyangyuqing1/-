import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "手帐排版工作台",
  description: "柔和治愈风格的手帐素材排版工具"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
