import { Playfair_Display } from "next/font/google";
import "@/components/store/store.css";
import { StoreProvider } from "@/components/store/provider";
import { Announcement, BottomNav, Footer, Header } from "@/components/store/chrome";

const playfair = Playfair_Display({ subsets: ["latin"], variable: "--font-playfair", display: "swap" });

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`sf ${playfair.variable}`}>
      <StoreProvider>
        <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
        <Announcement />
        <Header />
        <main id="main" className="sf-main"><div className="sf-wrap">{children}</div></main>
        <Footer />
        <BottomNav />
      </StoreProvider>
    </div>
  );
}
