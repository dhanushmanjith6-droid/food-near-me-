import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Fraunces, Noto_Sans_Telugu } from "next/font/google";
import "./globals.css";
import { AppProvider } from "@/components/AppProvider";
import { SoundProvider } from "@/components/studio/SoundProvider";
import { StudioCursor } from "@/components/studio/StudioCursor";
import { ScrollProgressBar } from "@/components/studio/ScrollProgressBar";
import { PageTransitionWrapper } from "@/components/studio/PageTransitionWrapper";
import { Navbar } from "@/components/Navbar";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { AuthModal } from "@/components/AuthModal";
import { CartCheckoutModal } from "@/components/CartCheckoutModal";
import { AiConciergeWidget } from "@/components/AiConciergeWidget";
import { SystemStatusBar } from "@/components/SystemStatusBar";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700", "800"],
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  weight: ["600", "700"],
});

const telugu = Noto_Sans_Telugu({
  subsets: ["telugu"],
  variable: "--font-telugu",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "FoodNearMe — Homemade food. Extraordinary taste.",
  description:
    "Immersive 3D Indian homemade food marketplace connecting neighbours with FSSAI-verified local home chefs, daily meal plans, and unified 6-provider smart delivery.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${jakarta.variable} ${fraunces.variable} ${telugu.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var s=localStorage.getItem("color-scheme");var m=document.querySelector('meta[name="color-scheme"]');if(m){m.content=(s==="light"||s==="dark")?s:"light dark";}}catch(e){}`,
          }}
        />
      </head>
      <body className="antialiased pb-20 md:pb-0">
        <SoundProvider>
          <AppProvider>
            <ScrollProgressBar />
            <StudioCursor />
            <Navbar />
            <main className="min-h-[calc(100dvh-4.5rem)]">
              <PageTransitionWrapper>{children}</PageTransitionWrapper>
            </main>
            <SystemStatusBar />
            <footer className="border-t border-[var(--border-subtle)] bg-[#0f0c0a] text-zinc-200 mt-8 py-14 px-4">
              <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 text-sm">
                <div>
                  <div className="flex items-center gap-2 font-extrabold text-lg text-white">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white">
                      F
                    </span>
                    <span>FoodNearMe</span>
                  </div>
                  <p className="font-editorial italic text-amber-400 mt-1.5">
                    &ldquo;Homemade food. Extraordinary taste.&rdquo;
                  </p>
                  <p className="text-zinc-400 mt-2 text-xs leading-relaxed">
                    Connecting Indian families &amp; working professionals with FSSAI-verified neighbourhood home kitchens in English &amp; తెలుగు.
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-white mb-2.5">Customer</h3>
                  <ul className="space-y-1.5 text-zinc-400">
                    <li><a href="/" className="hover:text-amber-400 transition-colors">Discover Homemade Food</a></li>
                    <li><a href="/subscriptions" className="hover:text-amber-400 transition-colors">Daily &amp; Monthly Meal Plans</a></li>
                    <li><a href="/orders" className="hover:text-amber-400 transition-colors">Orders &amp; Live Tracking</a></li>
                  </ul>
                </div>
                <div>
                  <h3 className="font-bold text-white mb-2.5">Partner Portals</h3>
                  <ul className="space-y-1.5 text-zinc-400">
                    <li><a href="/chef" className="hover:text-amber-400 transition-colors">Home Chef Studio</a></li>
                    <li><a href="/delivery" className="hover:text-amber-400 transition-colors">Delivery Partner Portal</a></li>
                    <li><a href="/admin" className="hover:text-amber-400 transition-colors">Admin &amp; Delivery Control</a></li>
                  </ul>
                </div>
                <div>
                  <h3 className="font-bold text-white mb-2.5">Unified Delivery Network</h3>
                  <p className="text-zinc-400 text-xs leading-relaxed">
                    Smart dispatch across FoodNearMe Delivery Partners, Shadowfax, Shiprocket Quick, ONDC Logistics, and Official Partner Integrations — transactional checkout with zero double-charge retry protection.
                  </p>
                </div>
              </div>
            </footer>
            <MobileBottomNav />
            <AuthModal />
            <CartCheckoutModal />
            <AiConciergeWidget />
          </AppProvider>
        </SoundProvider>
      </body>
    </html>
  );
}
