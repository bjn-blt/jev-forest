import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jev Forest · Decision Studio",
  description: "A local research studio for constructing, tracing and evaluating typed AI decision forests.",
};
export default function RootLayout({children}: {children: React.ReactNode}) {
  return <html lang="en" className="dark"><body>{children}</body></html>;
}
