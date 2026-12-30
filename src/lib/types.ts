export type UserRole = "customer" | "chef" | "delivery_partner" | "admin";
export type AccountStatus = "active" | "suspended" | "pending";
export type Language = "en" | "te";
export type DietaryType = "veg" | "non_veg" | "eggetarian" | "jain";
export type SpiceLevel = "mild" | "medium" | "spicy";
export type VerificationStatus = "pending" | "verified" | "rejected";

export type OrderStatus =
  | "placed"
  | "chef_accepted"
  | "preparing"
  | "ready_for_pickup"
  | "rider_assigned"
  | "reached_pickup"
  | "picked_up"
  | "out_for_delivery"
  | "delivered"
  | "cancelled"
  | "rejected";

export type PaymentMethod = "razorpay" | "cod";
export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refund_requested"
  | "refunded";

export type DeliveryProviderCode =
  | "zomato"
  | "swiggy"
  | "shadowfax"
  | "shiprocket_quick"
  | "ondc"
  | "foodnearme_own";

export type CanonicalDeliveryStatus =
  | "quoting"
  | "requested"
  | "accepted"
  | "rider_assigned"
  | "reached_pickup"
  | "picked_up"
  | "in_transit"
  | "delivered"
  | "cancelled"
  | "failed"
  | "rejected";

export interface SessionUser {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: UserRole;
  status: AccountStatus;
  preferredLanguage: Language;
  phoneVerified: boolean;
  emailVerified: boolean;
  chefId?: string | null;
  deliveryPartnerId?: string | null;
}

export interface PriceBreakdown {
  foodSubtotal: number;
  packagingFee: number;
  deliveryFee: number;
  platformFee: number;
  taxAmount: number;
  discountAmount: number;
  commissionPercent: number;
  commissionAmount: number;
  chefNetEarnings: number;
  totalAmount: number;
  appliedCouponCode: string | null;
}

export interface AddressSnapshot {
  id?: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  recipientPhoneMasked?: string;
  line1: string;
  landmark?: string;
  locality: string;
  city: string;
  pincode: string;
  latitude: number;
  longitude: number;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
  locality?: string;
  pincode?: string;
  addressLine?: string;
}
