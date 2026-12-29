import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyCoupon, roundMoney, subtotal } from '../src/cart.js';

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

test('applyCoupon descuenta el porcentaje', () => {
  assert.equal(applyCoupon(100, 15), 85);
});

test('applyCoupon acepta los extremos 0 y 100', () => {
  assert.equal(applyCoupon(50, 0), 50);
  assert.equal(applyCoupon(50, 100), 0);
});

test('applyCoupon redondea a 2 decimales', () => {
  assert.equal(applyCoupon(19.99, 10), 17.99);
});

test('applyCoupon rechaza un percent fuera de 0–100 o no finito', () => {
  for (const percent of [-1, 100.01, 150, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => applyCoupon(100, percent), RangeError);
  }
});

test('applyCoupon rechaza un total negativo o no finito', () => {
  for (const total of [-0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => applyCoupon(total, 10), RangeError);
  }
});
