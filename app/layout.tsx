import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/AuthContext";
import { GameProvider } from "@/components/GameContext";
import { Header } from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Exile Board — Path of Exile feedback, ranked",
  description:
    "Path of Exile 1 & 2 bugs, feedback and suggestions, ranked by the players who actually hit them. One account, one vote.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <GameProvider>
          <Header />
          <main className="container">{children}</main>
          <footer className="site-footer">
            <div className="container">
              <p>
                Exile Board is a community project. This product isn&apos;t affiliated with or
                endorsed by Grinding Gear Games in any way.
              </p>
              <p className="footer-links">
                <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> ·{" "}
                <Link href="/new">New post</Link>
              </p>
            </div>
          </footer>
          </GameProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
