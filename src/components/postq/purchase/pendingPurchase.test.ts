// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PENDING_PURCHASE_TTL_MS,
  clearPendingIntents,
  loadPendingGift,
  loadPendingPurchase,
  savePendingGift,
  savePendingPurchase,
  shouldSuppressTopUpModal,
} from './pendingPurchase';

const purchase = (createdAt = Date.now()) => ({
  tariffId: 2,
  days: 30,
  checkoutId: 'c1',
  totalKopeks: 34900,
  createdAt,
});
const gift = (createdAt = Date.now()) => ({ tariffId: 2, days: 30, totalKopeks: 34900, createdAt });

afterEach(() => {
  clearPendingIntents();
  vi.useRealTimers();
});

describe('pending purchase intents', () => {
  it('keeps only the intent saved last', () => {
    savePendingGift(gift());
    savePendingPurchase(purchase());
    expect(loadPendingGift()).toBeNull();
    expect(loadPendingPurchase()).not.toBeNull();

    savePendingGift(gift());
    expect(loadPendingPurchase()).toBeNull();
    expect(loadPendingGift()).not.toBeNull();
  });

  it('a plain top-up drops whatever was left waiting', () => {
    savePendingGift(gift());
    clearPendingIntents();
    expect(loadPendingGift()).toBeNull();
    expect(loadPendingPurchase()).toBeNull();
  });

  it('a forgotten gift does not wait for a top-up made hours later', () => {
    savePendingGift(gift(Date.now() - PENDING_PURCHASE_TTL_MS - 1));
    expect(loadPendingGift()).toBeNull();
    expect(PENDING_PURCHASE_TTL_MS).toBeLessThanOrEqual(60 * 60 * 1000);
  });

  it('suppresses the balance top-up modal only when an intent is covered by the new balance', () => {
    expect(shouldSuppressTopUpModal(50000)).toBe(false);

    savePendingPurchase(purchase());
    expect(shouldSuppressTopUpModal(34900)).toBe(true);
    expect(shouldSuppressTopUpModal(40000)).toBe(true);
    expect(shouldSuppressTopUpModal(undefined)).toBe(true);
    expect(shouldSuppressTopUpModal(10000)).toBe(false);

    savePendingGift(gift());
    expect(shouldSuppressTopUpModal(34900)).toBe(true);
    expect(shouldSuppressTopUpModal(10000)).toBe(false);
  });
});
