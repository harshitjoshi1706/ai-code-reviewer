function subtotal(items) {
  return items.map(item => item.price * item.quantity)
              .reduce((total, price) => total + price);
}

console.log(subtotal([]));
