"use client";

import React, { useRef, useState } from "react";
import { Sparkles, X, Send, CalendarDays, Search, AlertTriangle } from "lucide-react";
import { useApp } from "./AppProvider";
import { useSound } from "./studio/SoundProvider";
import { t } from "@/lib/i18n";

const EXAMPLE_QUERIES_EN = [
  "Find spicy Andhra food under ₹200.",
  "Suggest a healthy vegetarian lunch.",
  "Show homemade biryani near me.",
];

const EXAMPLE_QUERIES_TE = [
  "₹200 లోపు కారం ఆంధ్ర భోజనం చూపించు.",
  "ఆరోగ్యకరమైన శాకాహార మధ్యాహ్న భోజనం సూచించు.",
  "నా దగ్గరలో ఇంటి బిర్యానీ చూపించు.",
];

export function AiConciergeWidget() {
  const { lang, addToCart } = useApp();
  const { playSound } = useSound();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"search" | "planner" | "chat">("search");
  const [busy, setBusy] = useState(false);

  // Smart search
  const [searchPrompt, setSearchPrompt] = useState("spicy Andhra lunch under ₹250");
  const [searchRes, setSearchRes] = useState<{
    mode: string;
    summary: string;
    matches: Array<{ id: string; name: string; price: number; kitchen_name: string; dietary_type: string; image_url: string }>;
    disclaimer: string;
  } | null>(null);

  // Meal planner
  const [planDays, setPlanDays] = useState(5);
  const [planDiet, setPlanDiet] = useState("veg");
  const [planSpice, setPlanSpice] = useState("medium");
  const [planBudget, setPlanBudget] = useState(450);
  const [planRes, setPlanRes] = useState<{
    mode: string;
    title: string;
    estimatedTotal: number;
    note: string;
    disclaimer: string;
    plan: Array<{
      day: string;
      breakfast: { name: string; price: number; dishId: string };
      lunch: { name: string; price: number; dishId: string };
      dinner: { name: string; price: number; dishId: string };
      dayTotal: number;
    }>;
  } | null>(null);

  // Support chatbot
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<Array<{ role: "user" | "ai"; text: string }>>([
    {
      role: "ai",
      text: "Namaste! Ask me about homemade dish recommendations, live multi-provider delivery tracking, subscriptions, or cancellations.",
    },
  ]);

  const openModal = () => dialogRef.current?.showModal();
  const closeModal = () => dialogRef.current?.close();

  const runSmartSearchQuery = async (q: string) => {
    setSearchPrompt(q);
    setBusy(true);
    playSound("click");
    try {
      const res = await fetch("/api/ai/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, language: lang }),
      });
      if (res.ok) setSearchRes(await res.json());
    } finally {
      setBusy(false);
    }
  };

  const runSmartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSmartSearchQuery(searchPrompt);
  };

  const runMealPlanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/ai/meal-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          days: planDays,
          dietaryPreference: planDiet,
          spicePreference: planSpice,
          budgetPerDay: planBudget,
          language: lang,
        }),
      });
      if (res.ok) setPlanRes(await res.json());
    } finally {
      setBusy(false);
    }
  };

  const sendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const text = chatInput.trim();
    setMessages((prev) => [...prev, { role: "user", text }]);
    setChatInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, language: lang }),
      });
      if (res.ok) {
        const d = await res.json();
        setMessages((prev) => [...prev, { role: "ai", text: d.reply }]);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        data-cursor="ASK AI"
        onClick={() => {
          playSound("menu");
          openModal();
        }}
        className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40 px-4 py-3 rounded-full bg-[#161210]/95 hover:bg-orange-600 text-white border border-amber-400/40 font-extrabold text-xs shadow-2xl shadow-orange-900/40 backdrop-blur-xl flex items-center gap-2 hover:scale-105 transition-all cursor-pointer"
      >
        <span className="h-6 w-6 rounded-full bg-gradient-to-tr from-orange-600 to-amber-400 flex items-center justify-center">
          <Sparkles className="h-3.5 w-3.5 text-white" />
        </span>
        <span>{lang === "te" ? "AI రుచి సహాయకుడు" : "AI Food Concierge"}</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="ai-concierge-title"
        onClick={(e) => {
          if (e.target === dialogRef.current) closeModal();
        }}
        className="fnm-dialog fnm-dialog-lg"
      >
        <div className="p-6 max-h-[88dvh] overflow-y-auto">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h1 id="ai-concierge-title" className="text-lg font-extrabold flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-orange-600" />
                {t(lang, "aiAssistantTitle")}
              </h1>
              <p className="text-xs fnm-text-muted mt-0.5">
                Powered by Gemini AI (with instant local intelligence fallback when API key is not configured).
              </p>
            </div>
            <button type="button" onClick={closeModal} aria-label="Close AI assistant" className="p-1.5 rounded-lg hover:bg-[var(--bg-surface-soft)] cursor-pointer">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Mandatory Non-Medical Safety Disclaimer */}
          <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-xs">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="fnm-text-secondary">{t(lang, "aiDisclaimer")}</p>
          </div>

          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg-surface-soft)] mb-5">
            <button
              type="button"
              onClick={() => setTab("search")}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === "search" ? "bg-orange-600 text-white" : "fnm-text-secondary"
              }`}
            >
              <Search className="h-3.5 w-3.5" /> Smart Search
            </button>
            <button
              type="button"
              onClick={() => setTab("planner")}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === "planner" ? "bg-orange-600 text-white" : "fnm-text-secondary"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" /> AI Meal Planner
            </button>
            <button
              type="button"
              onClick={() => setTab("chat")}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === "chat" ? "bg-orange-600 text-white" : "fnm-text-secondary"
              }`}
            >
              <Send className="h-3.5 w-3.5" /> Support Chat
            </button>
          </div>

          {tab === "search" && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {(lang === "te" ? EXAMPLE_QUERIES_TE : EXAMPLE_QUERIES_EN).map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => runSmartSearchQuery(sample)}
                    className="px-3 py-1.5 rounded-full bg-orange-600/12 hover:bg-orange-600 hover:text-white text-orange-700 dark:text-amber-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    &ldquo;{sample}&rdquo;
                  </button>
                ))}
              </div>
              <form onSubmit={runSmartSearch} className="flex gap-2">
                <input
                  value={searchPrompt}
                  onChange={(e) => setSearchPrompt(e.target.value)}
                  className="fnm-input flex-1"
                  placeholder="Try: 'mild Jain dinner under ₹180' or 'spicy Hyderabadi biryani'"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer"
                >
                  {busy ? "Thinking..." : "Find"}
                </button>
              </form>

              {searchRes && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-[var(--bg-surface-soft)] text-sm">
                    <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-orange-600/15 text-orange-600 mb-1">
                      {searchRes.mode === "gemini_live" ? "Gemini Live AI" : "Local AI Recommender"}
                    </span>
                    <p>{searchRes.summary}</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {searchRes.matches.map((dish) => (
                      <div key={dish.id} className="p-3 rounded-xl fnm-surface flex items-center gap-3">
                        <img src={dish.image_url} alt={dish.name} className="h-16 w-16 rounded-xl object-cover shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs truncate">{dish.name}</div>
                          <div className="text-[11px] fnm-text-muted truncate">{dish.kitchen_name}</div>
                          <div className="flex items-center justify-between mt-1.5">
                            <span className="font-extrabold text-sm text-orange-600">₹{dish.price}</span>
                            <button
                              type="button"
                              onClick={() => addToCart(dish.id, 1)}
                              className="px-2.5 py-1 rounded-lg bg-green-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              + Add
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "planner" && (
            <div className="space-y-4">
              <form onSubmit={runMealPlanner} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold mb-1">Days</label>
                  <select value={planDays} onChange={(e) => setPlanDays(Number(e.target.value))} className="fnm-input">
                    <option value={3}>3 Days</option>
                    <option value={5}>5 Workdays</option>
                    <option value={7}>Full 7 Days</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Preference</label>
                  <select value={planDiet} onChange={(e) => setPlanDiet(e.target.value)} className="fnm-input">
                    <option value="veg">Pure Veg</option>
                    <option value="all">Veg &amp; Non-Veg</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="jain">Jain (No Onion/Garlic)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Spice</label>
                  <select value={planSpice} onChange={(e) => setPlanSpice(e.target.value)} className="fnm-input">
                    <option value="mild">Mild</option>
                    <option value="medium">Medium</option>
                    <option value="spicy">Spicy</option>
                  </select>
                </div>
                <button type="submit" disabled={busy} className="py-2.5 px-4 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer">
                  {busy ? "Planning..." : "Generate Plan"}
                </button>
              </form>

              {planRes && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-green-600/10 border border-green-600/30 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-bold text-sm">{planRes.title}</div>
                      <p className="text-xs fnm-text-secondary mt-0.5">{planRes.note}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs fnm-text-muted">Est. Total</div>
                      <div className="text-lg font-extrabold text-green-600">₹{planRes.estimatedTotal}</div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {planRes.plan.map((row) => (
                      <div key={row.day} className="p-3 rounded-xl fnm-surface grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                        <div className="font-extrabold text-orange-600">{row.day} (₹{row.dayTotal})</div>
                        <div><span className="fnm-text-muted block">Breakfast</span>{row.breakfast.name}</div>
                        <div><span className="fnm-text-muted block">Lunch</span>{row.lunch.name}</div>
                        <div><span className="fnm-text-muted block">Dinner</span>{row.dinner.name}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "chat" && (
            <div className="space-y-3">
              <div className="h-64 overflow-y-auto space-y-2.5 p-3 rounded-xl bg-[var(--bg-surface-soft)]">
                {messages.map((m, idx) => (
                  <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                        m.role === "user"
                          ? "bg-orange-600 text-white"
                          : "bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={sendChat} className="flex gap-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  className="fnm-input flex-1"
                  placeholder="Ask about delivery tracking, refunds, subscriptions, or chef verification..."
                />
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer">
                  Send
                </button>
              </form>
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
