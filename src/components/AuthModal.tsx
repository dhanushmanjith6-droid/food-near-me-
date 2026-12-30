"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, ShieldCheck, KeyRound, Smartphone, UserPlus } from "lucide-react";
import { useApp } from "./AppProvider";
import { HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";

const DEMO_ACCOUNTS = [
  { label: "Customer (Ananya)", email: "ananya@foodnearme.in", pass: "Customer@123" },
  { label: "Verified Home Chef (Lakshmi)", email: "lakshmi@foodnearme.in", pass: "Chef@123" },
  { label: "Pending Chef (Sujatha - KYC)", email: "sujatha@foodnearme.in", pass: "Chef@123" },
  { label: "Delivery Partner (Ravi)", email: "ravi.rider@foodnearme.in", pass: "Rider@123" },
  { label: "Admin Console (Vikram)", email: "admin@foodnearme.in", pass: "Admin@123" },
];

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, refreshUser, refreshCart, refreshFavourites, showToast } = useApp();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [tab, setTab] = useState<"login" | "otp" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Runtime security capabilities (demo accounts & OTP previews strictly hidden in production)
  const [demoAccountsEnabled, setDemoAccountsEnabled] = useState(false);
  const [otpPreviewAllowed, setOtpPreviewAllowed] = useState(false);

  // Login form
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  // OTP form
  const [otpContact, setOtpContact] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.runtime) {
          setDemoAccountsEnabled(Boolean(d.runtime.demoAccountsEnabled));
          setOtpPreviewAllowed(Boolean(d.runtime.otpPreviewAllowed));
        }
      })
      .catch(() => {});
  }, []);

  // Register form
  const [regRole, setRegRole] = useState<"customer" | "chef" | "delivery_partner">("customer");
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regLocality, setRegLocality] = useState("Madhapur, Hyderabad");
  const [kitchenName, setKitchenName] = useState("");
  const [fssaiLicense, setFssaiLicense] = useState("");
  const [idDocNum, setIdDocNum] = useState("");
  const [vehicleType, setVehicleType] = useState<"scooter" | "bike" | "ev_scooter" | "bicycle">("scooter");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [drivingLicense, setDrivingLicense] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (authModalOpen && !dialog.open) {
      dialog.showModal();
    } else if (!authModalOpen && dialog.open) {
      dialog.close();
    }
  }, [authModalOpen]);

  const handleClose = () => {
    setError("");
    setAuthModalOpen(false);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      await Promise.all([refreshUser(), refreshCart(), refreshFavourites()]);
      showToast(`Welcome back, ${data.user.fullName}!`, "success");
      handleClose();
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", contact: otpContact }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to send OTP.");
        return;
      }
      setOtpSent(true);
      setOtpPreview(data.devOtpPreview || null);
      if (data.devOtpPreview) setOtpCode(data.devOtpPreview);
      showToast(data.message, "info");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", contact: otpContact, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid OTP.");
        return;
      }
      if (data.signedIn) {
        await Promise.all([refreshUser(), refreshCart(), refreshFavourites()]);
        showToast("Phone OTP verified — signed in!", "success");
        handleClose();
      } else {
        showToast(data.message, "info");
        setTab("register");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email: regEmail,
          phone: regPhone,
          password: regPassword,
          role: regRole,
          locality: regLocality,
          kitchenName: regRole === "chef" ? kitchenName : undefined,
          fssaiLicense: regRole === "chef" ? fssaiLicense : undefined,
          identityDocNumber: idDocNum || undefined,
          vehicleType: regRole === "delivery_partner" ? vehicleType : undefined,
          vehicleNumber: regRole === "delivery_partner" ? vehicleNumber : undefined,
          drivingLicense: regRole === "delivery_partner" ? drivingLicense : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Registration failed.");
        return;
      }
      await Promise.all([refreshUser(), refreshCart(), refreshFavourites()]);
      showToast(data.message, "success");
      handleClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="auth-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) handleClose();
      }}
      className="fnm-dialog"
    >
      <div className="p-6 max-h-[88dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 id="auth-dialog-title" className="text-xl font-extrabold">
              FoodNearMe Account Access
            </h1>
            <p className="text-xs fnm-text-muted mt-0.5">
              Role-based authentication for Customers, Home Chefs, Delivery Partners &amp; Admins.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close authentication modal"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-surface-soft)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg-surface-soft)] mb-5">
          <button
            type="button"
            onClick={() => { setTab("login"); setError(""); }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === "login" ? "bg-orange-600 text-white shadow-sm" : "fnm-text-secondary"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" /> Password
          </button>
          <button
            type="button"
            onClick={() => { setTab("otp"); setError(""); }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === "otp" ? "bg-orange-600 text-white shadow-sm" : "fnm-text-secondary"
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" /> Phone OTP
          </button>
          <button
            type="button"
            onClick={() => { setTab("register"); setError(""); }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === "register" ? "bg-orange-600 text-white shadow-sm" : "fnm-text-secondary"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" /> Join Free
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-600/12 border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-semibold">
            {error}
          </div>
        )}

        {tab === "login" && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-id" className="block text-xs font-bold mb-1">
                Email or Phone Number
              </label>
              <span className="block text-[11px] fnm-text-muted mb-1">
                e.g. ananya@foodnearme.in or +919848000002
              </span>
              <input
                id="login-id"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="fnm-input"
                placeholder="you@example.com or +91..."
              />
            </div>

            <div>
              <label htmlFor="login-pass" className="block text-xs font-bold mb-1">
                Password
              </label>
              <input
                id="login-pass"
                type="password"
                required
                minLength={6}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="fnm-input"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {busy ? "Signing in..." : "Sign In"}
            </button>

            {/* Development-Only Demo Account Switcher (Strictly Hidden in Production) */}
            {demoAccountsEnabled && (
              <div className="pt-4 border-t border-[var(--border-subtle)]">
                <p className="text-[11px] font-bold uppercase tracking-wider fnm-text-muted mb-2 flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
                  Development Demo Accounts (Disabled in Production)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => {
                        setIdentifier(acc.email);
                        setPassword(acc.pass);
                      }}
                      className="text-left px-3 py-2 rounded-xl border border-[var(--border-subtle)] hover:border-orange-500 bg-[var(--bg-surface-soft)] transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-bold">{acc.label}</div>
                      <div className="text-[11px] fnm-text-muted truncate">{acc.email}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {tab === "otp" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {otpPreviewAllowed ? (
              <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs">
                <strong>Development OTP Mode:</strong> Generates a hashed 6-digit OTP locally when MSG91/Twilio/Resend keys are unset. Production enforces real SMS/Email delivery and never previews OTPs.
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-green-600/10 border border-green-600/25 text-xs">
                A 6-digit verification code will be sent securely to your registered mobile number or email.
              </div>
            )}
            <div>
              <label htmlFor="otp-contact" className="block text-xs font-bold mb-1">
                Registered Phone or Email
              </label>
              <div className="flex gap-2">
                <input
                  id="otp-contact"
                  type="text"
                  required
                  value={otpContact}
                  onChange={(e) => setOtpContact(e.target.value)}
                  className="fnm-input flex-1"
                  placeholder="+919848000002"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSendOtp}
                  className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  Send OTP
                </button>
              </div>
            </div>

            {otpSent && (
              <div>
                {otpPreview && (
                  <p className="text-xs font-semibold text-green-600 mb-2">
                    Sandbox OTP Code: <span className="font-mono text-sm bg-green-600/15 px-2 py-0.5 rounded">{otpPreview}</span>
                  </p>
                )}
                <label htmlFor="otp-code" className="block text-xs font-bold mb-1">
                  Enter 6-Digit OTP
                </label>
                <input
                  id="otp-code"
                  type="text"
                  required
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  className="fnm-input font-mono tracking-widest text-center text-lg"
                  placeholder="000000"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="mt-3 w-full py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-sm cursor-pointer"
                >
                  Verify OTP &amp; Sign In
                </button>
              </div>
            )}
          </form>
        )}

        {tab === "register" && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <span className="block text-xs font-bold mb-1.5">Register As</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["customer", "Customer"],
                    ["chef", "Home Chef"],
                    ["delivery_partner", "Delivery Partner"],
                  ] as const
                ).map(([roleVal, label]) => (
                  <button
                    key={roleVal}
                    type="button"
                    onClick={() => setRegRole(roleVal)}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold cursor-pointer ${
                      regRole === roleVal
                        ? "border-orange-600 bg-orange-600/12 text-orange-600"
                        : "border-[var(--border-subtle)] fnm-text-secondary"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-name" className="block text-xs font-bold mb-1">Full Name *</label>
                <input id="reg-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="fnm-input" placeholder="e.g. Kavya Rao" />
              </div>
              <div>
                <label htmlFor="reg-locality" className="block text-xs font-bold mb-1">Locality *</label>
                <select id="reg-locality" value={regLocality} onChange={(e) => setRegLocality(e.target.value)} className="fnm-input">
                  {HYDERABAD_LOCALITIES.map((l) => (
                    <option key={l.name} value={l.name}>{l.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-email" className="block text-xs font-bold mb-1">Email Address</label>
                <input id="reg-email" type="email" autoComplete="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} className="fnm-input" placeholder="kavya@example.com" />
                <div className="fnm-error-msg">Enter a valid email address.</div>
              </div>
              <div>
                <label htmlFor="reg-phone" className="block text-xs font-bold mb-1">Phone Number</label>
                <input id="reg-phone" type="tel" autoComplete="tel" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} className="fnm-input" placeholder="+919848012345" />
              </div>
            </div>

            <div>
              <label htmlFor="reg-pass" className="block text-xs font-bold mb-1">Password *</label>
              <span className="block text-[11px] fnm-text-muted mb-1">Minimum 6 characters</span>
              <input id="reg-pass" type="password" required minLength={6} autoComplete="new-password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} className="fnm-input" placeholder="Create strong password" />
            </div>

            {regRole === "chef" && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-surface-soft)] border border-[var(--border-subtle)] space-y-3">
                <p className="text-xs font-bold text-orange-600">
                  Home Chef Verification Details (Reviewed by Admin before going live)
                </p>
                <input required value={kitchenName} onChange={(e) => setKitchenName(e.target.value)} className="fnm-input" placeholder="Home Kitchen Name (e.g. Kavya's Godavari Kitchen)" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input value={fssaiLicense} onChange={(e) => setFssaiLicense(e.target.value)} className="fnm-input" placeholder="FSSAI Reg / License No." />
                  <input value={idDocNum} onChange={(e) => setIdDocNum(e.target.value)} className="fnm-input" placeholder="ID Proof Last 4 Digits (KYC)" />
                </div>
              </div>
            )}

            {regRole === "delivery_partner" && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-surface-soft)] border border-[var(--border-subtle)] space-y-3">
                <p className="text-xs font-bold text-green-600">
                  Delivery Partner KYC (Reviewed by Admin before accepting rides)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value as typeof vehicleType)} className="fnm-input">
                    <option value="scooter">Scooter</option>
                    <option value="ev_scooter">EV Scooter</option>
                    <option value="bike">Motorcycle</option>
                    <option value="bicycle">Bicycle</option>
                  </select>
                  <input required value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} className="fnm-input" placeholder="Vehicle Reg (e.g. TS07-XX-1234)" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input required value={drivingLicense} onChange={(e) => setDrivingLicense(e.target.value)} className="fnm-input" placeholder="Driving License No." />
                  <input required value={idDocNum} onChange={(e) => setIdDocNum(e.target.value)} className="fnm-input" placeholder="ID Proof Last 4 Digits" />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
            >
              {busy ? "Creating account..." : "Create Account"}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}
