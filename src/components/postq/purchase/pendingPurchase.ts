import { safeLocal } from '@/utils/safeStorage';

/**
 * A subscription purchase the user started but couldn't pay from the balance.
 * Saved right before leaving for the payment page; usePendingPurchase()
 * completes it once the top-up lands. The checkout id is the purchase's
 * idempotency key, so a repeated attempt can't charge twice.
 */
export interface PendingPurchase {
  tariffId: number;
  days: number;
  devices?: number;
  subscriptionId?: number;
  checkoutId: string;
  totalKopeks: number;
  createdAt: number;
  /** Backend saved a Redis cart on 402 and may fulfill it on top-up webhook. */
  serverCartSaved?: boolean;
  /** Active/limited non-trial subscriptions snapshot (id -> end_date) before top-up. */
  beforePaidEndDates?: Record<string, string | null>;
}

const KEY = 'postq-pending-purchase';
/**
 * A top-up older than this is not tied to the purchase any more. Short on
 * purpose: usePendingPurchase() restarts on every visit, and a forgotten
 * intent used to wait a whole day and then spend a top-up made for something
 * else (a renewal paid from the balance page bought a gift instead).
 */
export const PENDING_PURCHASE_TTL_MS = 30 * 60 * 1000;

export const PENDING_PURCHASE_EVENT = 'postq-pending-purchase';
export const BALANCE_TOPUP_EVENT = 'postq-balance-topup';

export function notifyBalanceTopUp() {
  window.dispatchEvent(new Event(BALANCE_TOPUP_EVENT));
}

/**
 * Suppresses the standalone "Balance topped up" modal (whose button routes to
 * `/balance`) when an active pending purchase or gift is waiting for this top-up
 * and the new balance covers it.
 */
export function shouldSuppressTopUpModal(newBalanceKopeks?: number): boolean {
  const pending = loadPendingPurchase();
  if (pending && (newBalanceKopeks === undefined || newBalanceKopeks >= pending.totalKopeks)) {
    return true;
  }
  const gift = loadPendingGift();
  if (gift && (newBalanceKopeks === undefined || newBalanceKopeks >= gift.totalKopeks)) {
    return true;
  }
  return false;
}

export function savePendingPurchase(p: PendingPurchase) {
  // One intent at a time: the money is for what was chosen last.
  safeLocal.removeItem(GIFT_KEY);
  safeLocal.setJson(KEY, p);
  // The payment may open in another tab/app while this one stays open.
  window.dispatchEvent(new Event(PENDING_PURCHASE_EVENT));
}

export function loadPendingPurchase(): PendingPurchase | null {
  const p = safeLocal.getJson<PendingPurchase | null>(KEY, null);
  if (!p || typeof p.tariffId !== 'number' || typeof p.checkoutId !== 'string') return null;
  if (Date.now() - p.createdAt > PENDING_PURCHASE_TTL_MS) {
    clearPendingPurchase();
    return null;
  }
  return p;
}

export function clearPendingPurchase() {
  safeLocal.removeItem(KEY);
}

/**
 * A gift bought the same way: saved before leaving to top up, bought from the
 * balance by usePendingPurchase() once the money lands. The gift API has no
 * idempotency key, so the intent is dropped before the purchase is sent.
 */
export interface PendingGift {
  tariffId: number;
  days: number;
  totalKopeks: number;
  createdAt: number;
}

const GIFT_KEY = 'postq-pending-gift';

export function savePendingGift(g: PendingGift) {
  safeLocal.removeItem(KEY);
  safeLocal.setJson(GIFT_KEY, g);
  window.dispatchEvent(new Event(PENDING_PURCHASE_EVENT));
}

export function loadPendingGift(): PendingGift | null {
  const g = safeLocal.getJson<PendingGift | null>(GIFT_KEY, null);
  if (!g || typeof g.tariffId !== 'number' || typeof g.days !== 'number') return null;
  if (Date.now() - g.createdAt > PENDING_PURCHASE_TTL_MS) {
    clearPendingGift();
    return null;
  }
  return g;
}

export function clearPendingGift() {
  safeLocal.removeItem(GIFT_KEY);
}

/**
 * A top-up started anywhere but a purchase wizard is just a top-up: whatever
 * purchase was left waiting must not take that money.
 */
export function clearPendingIntents() {
  clearPendingPurchase();
  clearPendingGift();
}
