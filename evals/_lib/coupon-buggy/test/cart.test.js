import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyCoupon, roundMoney, subtotal } from '../src/cart.js';

test('roundMoney rounds to 2 decimals', () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(2.344), 2.34);
});

test('subtotal adds price times quantity', () => {
  assert.equal(subtotal([{ price: 9.99, quantity: 2 }, { price: 0.02, quantity: 1 }]), 20);
});

test('subtotal of an empty cart is 0', () => {
  assert.equal(subtotal([]), 0);
});

test('applyCoupon takes off the percentage', () => {
  assert.equal(applyCoupon(100, 15), 85);
});

test('applyCoupon rounds to 2 decimals', () => {
  assert.equal(applyCoupon(19.99, 10), 17.99);
});

test('applyCoupon rejects a non-finite percent', () => {
  assert.throws(() => applyCoupon(100, Number.NaN), RangeError);
});
