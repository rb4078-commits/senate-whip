import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Senate Whip Board",
  description: "Drag-and-drop vote counting for a Senate simulation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}