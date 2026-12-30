import type { GeoPoint } from "../types";

export const HYDERABAD_LOCALITIES: Array<{
  name: string;
  pincode: string;
  latitude: number;
  longitude: number;
}> = [
  { name: "Madhapur, Hyderabad", pincode: "500081", latitude: 17.4486, longitude: 78.3908 },
  { name: "Jubilee Hills, Hyderabad", pincode: "500033", latitude: 17.4326, longitude: 78.4071 },
  { name: "Kondapur, Hyderabad", pincode: "500084", latitude: 17.4622, longitude: 78.3568 },
  { name: "HITEC City, Hyderabad", pincode: "500081", latitude: 17.4435, longitude: 78.3772 },
  { name: "Gachibowli, Hyderabad", pincode: "500032", latitude: 17.4401, longitude: 78.3489 },
  { name: "Banjara Hills, Hyderabad", pincode: "500034", latitude: 17.4156, longitude: 78.4347 },
  { name: "Kukatpally, Hyderabad", pincode: "500072", latitude: 17.4948, longitude: 78.3996 },
  { name: "Ameerpet, Hyderabad", pincode: "500016", latitude: 17.4375, longitude: 78.4482 },
];

export function calculateDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  const km = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  // Road distance factor ~1.25x straight-line distance in urban Hyderabad
  return Math.round(km * 1.25 * 100) / 100;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function buildGoogleMapsNavigationUrl(
  origin: GeoPoint | null,
  destination: GeoPoint
): string {
  const dest = `${destination.latitude},${destination.longitude}`;
  if (origin) {
    return `https://www.google.com/maps/dir/?api=1&origin=${origin.latitude},${origin.longitude}&destination=${dest}&travelmode=two-wheeler`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=two-wheeler`;
}

export function getLocalityCoordinates(localityName: string): GeoPoint {
  const found = HYDERABAD_LOCALITIES.find(
    (l) => l.name.toLowerCase() === localityName.toLowerCase()
  );
  if (found) {
    return {
      latitude: found.latitude,
      longitude: found.longitude,
      locality: found.name,
      pincode: found.pincode,
    };
  }
  return {
    latitude: 17.4486,
    longitude: 78.3908,
    locality: localityName || "Madhapur, Hyderabad",
    pincode: "500081",
  };
}
