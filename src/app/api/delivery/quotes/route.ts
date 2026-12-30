import { NextResponse } from "next/server";
import { z } from "zod";
import { fetchRankedDeliveryQuotes } from "@/lib/delivery/engine";
import { getDb } from "@/lib/db";
import { getLocalityCoordinates } from "@/lib/delivery/geo";

const quoteSchema = z.object({
  chefId: z.string().optional(),
  addressId: z.string().optional(),
  pickupLat: z.number().optional(),
  pickupLng: z.number().optional(),
  dropoffLat: z.number().optional(),
  dropoffLng: z.number().optional(),
  dropoffLocality: z.string().optional(),
  orderValueInr: z.number().min(0).default(250),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = quoteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid quote request." }, { status: 400 });
    }

    const db = getDb();
    let pickup = { latitude: 17.4512, longitude: 78.3871, locality: "Madhapur, Hyderabad" };
    let dropoff = getLocalityCoordinates(parsed.data.dropoffLocality || "Madhapur, Hyderabad");

    if (parsed.data.chefId) {
      const chef = db
        .prepare("SELECT latitude, longitude, locality FROM chef_profiles WHERE id = ?")
        .get(parsed.data.chefId) as { latitude: number; longitude: number; locality: string } | undefined;
      if (chef) pickup = { latitude: chef.latitude, longitude: chef.longitude, locality: chef.locality };
    }
    if (parsed.data.pickupLat != null && parsed.data.pickupLng != null) {
      pickup = { latitude: parsed.data.pickupLat, longitude: parsed.data.pickupLng, locality: "Custom" };
    }

    if (parsed.data.addressId) {
      const addr = db
        .prepare("SELECT latitude, longitude, locality FROM addresses WHERE id = ?")
        .get(parsed.data.addressId) as { latitude: number; longitude: number; locality: string } | undefined;
      if (addr) dropoff = { latitude: addr.latitude, longitude: addr.longitude, locality: addr.locality };
    }
    if (parsed.data.dropoffLat != null && parsed.data.dropoffLng != null) {
      dropoff = { latitude: parsed.data.dropoffLat, longitude: parsed.data.dropoffLng, locality: "Custom" };
    }

    const result = await fetchRankedDeliveryQuotes({
      pickup,
      dropoff,
      orderValueInr: parsed.data.orderValueInr,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
