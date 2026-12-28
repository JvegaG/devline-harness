export function roundMoney(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function subtotal(items) {
  return roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
}
