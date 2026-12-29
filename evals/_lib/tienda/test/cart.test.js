import assert from 'node:assert/strict';
import { test } from 'node:test';

import { roundMoney, subtotal } from '../src/cart.js';

test('roundMoney redondea a 2 decimales', () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(2.344), 2.34);
});

test('subtotal suma precio por cantidad', () => {
  assert.equal(subtotal([{ price: 9.99, quantity: 2 }, { price: 0.02, quantity: 1 }]), 20);
});

test('subtotal de un carrito vacío es 0', () => {
  assert.equal(subtotal([]), 0);
});
