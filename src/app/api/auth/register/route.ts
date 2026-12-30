import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { hashPassword, checkRateLimit, sanitizeText } from "@/lib/security";
import { setSessionCookie } from "@/lib/auth";
import { getLocalityCoordinates } from "@/lib/delivery/geo";
import { supaRegisterUser, useSupabaseBackend } from "@/lib/supabase-store";

const registerSchema = z.object({
  fullName: z.string().min(2).max(100),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().min(10).max(16).optional().or(z.literal("")),
  password: z.string().min(6).max(128),
  role: z.enum(["customer", "chef", "delivery_partner"]).default("customer"),
  preferredLanguage: z.enum(["en", "te"]).default("en"),
  kitchenName: z.string().max(120).optional(),
  bio: z.string().max(500).optional(),
  locality: z.string().max(100).optional(),
  pincode: z.string().max(10).optional(),
  fssaiLicense: z.string().max(30).optional(),
  identityDocType: z.enum(["aadhaar_masked", "pan", "voter_id", "passport"]).optional(),
  identityDocNumber: z.string().max(30).optional(),
  vehicleType: z.enum(["bike", "scooter", "bicycle", "ev_scooter"]).optional(),
  vehicleNumber: z.string().max(24).optional(),
  drivingLicense: z.string().max(32).optional(),
});

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for") || "local";
    const rl = checkRateLimit(`register:${ip}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many registration attempts. Please wait a minute." }, { status: 429 });
    }

    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please check your registration details.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const email = data.email ? data.email.trim().toLowerCase() : null;
    const phone = data.phone ? data.phone.trim() : null;
    if (!email && !phone) {
      return NextResponse.json({ error: "Provide at least an email address or phone number." }, { status: 400 });
    }

    const passwordHash = hashPassword(data.password);
    const locality = data.locality || "Madhapur, Hyderabad";
    const coords = getLocalityCoordinates(locality);
    const pincode = data.pincode || coords.pincode || "500081";
    const maskedId = data.identityDocNumber ? `XXXX-${data.identityDocNumber.slice(-4)}` : "PENDING-KYC";

    let userId: string;
    let chefId: string | null = null;
    let deliveryPartnerId: string | null = null;

    if (useSupabaseBackend()) {
      const created = await supaRegisterUser({
        email,
        phone,
        passwordHash,
        fullName: sanitizeText(data.fullName, 100),
        role: data.role,
        preferredLanguage: data.preferredLanguage,
        locality,
        pincode,
        latitude: coords.latitude,
        longitude: coords.longitude,
        kitchenName: data.kitchenName ? sanitizeText(data.kitchenName, 120) : undefined,
        bio: data.bio ? sanitizeText(data.bio, 500) : undefined,
        fssaiLicense: data.fssaiLicense ? sanitizeText(data.fssaiLicense, 30) : null,
        identityDocType: data.identityDocType,
        identityDocMasked: maskedId,
        vehicleType: data.vehicleType,
        vehicleNumber: data.vehicleNumber ? sanitizeText(data.vehicleNumber, 24) : undefined,
        drivingLicenseMasked: data.drivingLicense ? `DL-****${data.drivingLicense.slice(-4)}` : "DL-PENDING",
      });
      userId = created.userId;
      chefId = created.chefId;
      deliveryPartnerId = created.deliveryPartnerId;
    } else {
      const db = getDb();
      if (email) {
        const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
        if (exists) return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
      }
      if (phone) {
        const exists = db.prepare("SELECT id FROM users WHERE phone = ?").get(phone);
        if (exists) return NextResponse.json({ error: "An account with this phone number already exists." }, { status: 409 });
      }

      userId = generateId("usr");
      db.prepare(`
        INSERT INTO users (id, email, phone, password_hash, full_name, role, status, preferred_language, email_verified, phone_verified)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, 0)
      `).run(
        userId,
        email,
        phone,
        passwordHash,
        sanitizeText(data.fullName, 100),
        data.role,
        data.preferredLanguage,
        email ? 1 : 0
      );

      if (data.role === "customer") {
        db.prepare("INSERT INTO customer_profiles (user_id, default_locality) VALUES (?, ?)").run(
          userId,
          locality
        );
        db.prepare(`
          INSERT INTO addresses (id, user_id, label, recipient_name, recipient_phone, line1, locality, city, pincode, latitude, longitude, is_default)
          VALUES (?, ?, 'Home', ?, ?, ?, ?, 'Hyderabad', ?, ?, ?, 1)
        `).run(
          generateId("addr"),
          userId,
          sanitizeText(data.fullName, 100),
          phone || "+919848000099",
          "Flat 101, Main Road",
          locality,
          pincode,
          coords.latitude,
          coords.longitude
        );
      } else if (data.role === "chef") {
        chefId = generateId("chef");
        db.prepare(`
          INSERT INTO chef_profiles (
            id, user_id, kitchen_name, bio, locality, city, pincode, latitude, longitude,
            fssai_license_number, identity_doc_type, identity_doc_number_masked,
            kitchen_photo_urls, verification_status
          ) VALUES (?, ?, ?, ?, ?, 'Hyderabad', ?, ?, ?, ?, ?, ?, ?, 'pending')
        `).run(
          chefId,
          userId,
          sanitizeText(data.kitchenName || `${data.fullName}'s Home Kitchen`, 120),
          sanitizeText(data.bio || "Fresh homemade Indian meals cooked daily.", 500),
          locality,
          pincode,
          coords.latitude,
          coords.longitude,
          data.fssaiLicense ? sanitizeText(data.fssaiLicense, 30) : null,
          data.identityDocType || "aadhaar_masked",
          maskedId,
          JSON.stringify(["/images/dish-andhra-thali.jpg"])
        );
      } else if (data.role === "delivery_partner") {
        deliveryPartnerId = generateId("dp");
        db.prepare(`
          INSERT INTO delivery_partners (
            id, user_id, vehicle_type, vehicle_number, driving_license_masked, identity_doc_masked,
            service_locality, verification_status, is_online, current_lat, current_lng
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)
        `).run(
          deliveryPartnerId,
          userId,
          data.vehicleType || "scooter",
          sanitizeText(data.vehicleNumber || "TS07-PENDING", 24),
          data.drivingLicense ? `DL-****${data.drivingLicense.slice(-4)}` : "DL-PENDING",
          maskedId,
          locality,
          coords.latitude,
          coords.longitude
        );
      }
    }

    await setSessionCookie(userId, data.role);

    return NextResponse.json(
      {
        user: {
          id: userId,
          email,
          phone,
          fullName: data.fullName,
          role: data.role,
          status: "active",
          preferredLanguage: data.preferredLanguage,
          chefId,
          deliveryPartnerId,
        },
        message:
          data.role === "customer"
            ? "Welcome to FoodNearMe!"
            : "Account created! Your verification application is now pending Admin review.",
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Registration failed." }, { status: 500 });
  }
}
