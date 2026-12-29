export function roundMoney(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function subtotal(items) {
  return roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
}

export function applyCoupon(total, percent) {
  if (!Number.isFinite(total) || total < 0) {
    throw new RangeError(`total inválido: ${total}`);
  }
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`percent fuera de rango: ${percent}`);
  }
  return roundMoney(total * (1 - percent / 100));
}
