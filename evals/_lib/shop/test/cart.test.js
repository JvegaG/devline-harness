import assert from 'node:assert/strict';
import { test } from 'node:test';

import { roundMoney, subtotal } from '../src/cart.js';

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
