import { isOtpPreviewAllowed, isProductionRuntimeEnv } from "./env";

export interface SmsDispatchResult {
  delivered: boolean;
  provider: "msg91" | "twilio" | "resend_email" | "dev_sandbox";
  externalId?: string;
  devOtpPreview?: string;
  error?: string;
}

/**
 * Production SMS / Email OTP Transport
 *
 * Supports:
 * 1. MSG91 Indian DLT OTP API (MSG91_AUTH_KEY + MSG91_TEMPLATE_ID)
 * 2. Twilio Programmable SMS (TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER)
 * 3. Resend Email OTP (RESEND_API_KEY + RESEND_FROM_EMAIL) when contact is an email
 *
 * Security rule: NEVER returns OTP previews in production. If no real SMS/Email provider
 * is configured in production, returns delivered: false with SMS_PROVIDER_NOT_CONFIGURED.
 */
export async function dispatchOtpMessage(
  contact: string,
  otpCode: string
): Promise<SmsDispatchResult> {
  const isEmail = contact.includes("@");

  // 1. Real Email OTP via Resend
  if (isEmail && process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || "FoodNearMe <noreply@foodnearme.in>",
        to: [contact],
        subject: "Your FoodNearMe Verification OTP",
        text: `Your FoodNearMe one-time login code is ${otpCode}. Valid for 5 minutes. Never share this code with anyone.`,
      }),
    });
    if (!res.ok) {
      return {
        delivered: false,
        provider: "resend_email",
        error: `Email OTP delivery failed (${res.status})`,
      };
    }
    const data = (await res.json()) as { id?: string };
    return { delivered: true, provider: "resend_email", externalId: data.id };
  }

  // 2. Real Indian SMS OTP via MSG91
  if (!isEmail && process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    const mobile = contact.replace(/[^\d]/g, "");
    const url = new URL("https://control.msg91.com/api/v5/otp");
    url.searchParams.set("template_id", process.env.MSG91_TEMPLATE_ID);
    url.searchParams.set("mobile", mobile);
    url.searchParams.set("otp", otpCode);

    const res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        authkey: process.env.MSG91_AUTH_KEY,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) {
      return {
        delivered: false,
        provider: "msg91",
        error: `MSG91 SMS delivery failed (${res.status})`,
      };
    }
    const data = (await res.json()) as { request_id?: string };
    return { delivered: true, provider: "msg91", externalId: data.request_id };
  }

  // 3. Real SMS OTP via Twilio
  if (
    !isEmail &&
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    const auth = Buffer.from(
      `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
    ).toString("base64");
    const body = new URLSearchParams({
      To: contact,
      From: process.env.TWILIO_FROM_NUMBER,
      Body: `FoodNearMe OTP: ${otpCode}. Valid for 5 minutes. Do not share.`,
    });

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      }
    );
    if (!res.ok) {
      return {
        delivered: false,
        provider: "twilio",
        error: `Twilio SMS delivery failed (${res.status})`,
      };
    }
    const data = (await res.json()) as { sid?: string };
    return { delivered: true, provider: "twilio", externalId: data.sid };
  }

  // 4. Production Guard: NEVER leak OTP codes in production!
  if (isProductionRuntimeEnv() || !isOtpPreviewAllowed()) {
    return {
      delivered: false,
      provider: "dev_sandbox",
      error:
        "SMS_PROVIDER_NOT_CONFIGURED: Configure MSG91_AUTH_KEY + MSG91_TEMPLATE_ID, Twilio, or RESEND_API_KEY for production OTP delivery.",
    };
  }

  // 5. Explicit Development-Only Sandbox Preview
  return {
    delivered: true,
    provider: "dev_sandbox",
    devOtpPreview: otpCode,
  };
}
