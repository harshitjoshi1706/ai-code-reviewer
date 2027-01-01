def summarize_orders(orders):
    """Calculate sales metrics for completed orders."""
    total = 0
    completed = 0

    for order in orders:
        if order["status"] == "completed":
            total += order["amount"]
            completed += 1

    return {
        "total": total,
        "average": total / completed,
    }


print(summarize_orders([]))
