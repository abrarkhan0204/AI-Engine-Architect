"""
analytics.py
Edge-Analytics Market Intelligence Engine

Connects to MySQL, performs statistical modeling (churn risk, moving averages),
constructs a data-driven prompt, and streams Groq Cloud AI responses to stdout
for consumption by the PHP SSE bridge.
"""

import sys
import json
import requests
from datetime import datetime, timedelta
from collections import defaultdict

try:
    import mysql.connector
except ImportError:
    print("ERROR: mysql-connector-python is not installed. Run: pip install mysql-connector-python")
    sys.exit(1)

# ──────────────────────────────────────────────────────────────
# Configuration
# ──────────────────────────────────────────────────────────────

DB_CONFIG = {
    "host": "127.0.0.1",
    "port": 3306,
    "user": "root",
    "password": "1234",
    "database": "market_intelligence_db",
}

# ── Groq Cloud API ──────────────────────────────────────────────
GROQ_API_KEY   = "YOUR_GROQ_API_KEY_HERE"   # <-- Paste your Groq API key here
GROQ_API_URL   = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL     = "llama-3.3-70b-versatile"  # Alternative: "mixtral-8x7b-32768"
# ───────────────────────────────────────────────────────────────

MOVING_AVERAGE_WINDOW = 3  # months


def connect_database():
    """Establish a connection to the MySQL database."""
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        return conn
    except mysql.connector.Error as err:
        print(f"Database connection error: {err}")
        sys.exit(1)


def fetch_aggregate_metrics(cursor):
    """Fetch core aggregate sales metrics."""
    metrics = {}

    # Total sales revenue
    cursor.execute("SELECT COALESCE(SUM(total_revenue), 0) AS total FROM sales_transactions")
    row = cursor.fetchone()
    metrics["total_revenue"] = float(row[0]) if row else 0.0

    # Total units sold
    cursor.execute("SELECT COALESCE(SUM(quantity_sold), 0) AS total FROM sales_transactions")
    row = cursor.fetchone()
    metrics["total_units_sold"] = int(row[0]) if row else 0

    # Total distinct customers
    cursor.execute("SELECT COUNT(DISTINCT customer_id) FROM sales_transactions")
    row = cursor.fetchone()
    metrics["unique_customers"] = int(row[0]) if row else 0

    # Total distinct products
    cursor.execute("SELECT COUNT(DISTINCT product_name) FROM sales_transactions")
    row = cursor.fetchone()
    metrics["unique_products"] = int(row[0]) if row else 0

    # Date range
    cursor.execute("SELECT MIN(date), MAX(date) FROM sales_transactions")
    row = cursor.fetchone()
    if row and row[0] and row[1]:
        metrics["date_range_start"] = str(row[0])
        metrics["date_range_end"]   = str(row[1])
    else:
        metrics["date_range_start"] = "N/A"
        metrics["date_range_end"]   = "N/A"

    return metrics


def fetch_top_categories(cursor, limit=5):
    """Fetch the most popular categories by revenue."""
    cursor.execute(
        """SELECT category,
                  SUM(total_revenue) AS cat_revenue,
                  SUM(quantity_sold) AS cat_qty
           FROM   sales_transactions
           GROUP  BY category
           ORDER  BY cat_revenue DESC
           LIMIT  %s""",
        (limit,),
    )
    return [
        {"category": r[0], "revenue": float(r[1]), "units": int(r[2])}
        for r in cursor.fetchall()
    ]


def fetch_top_products(cursor, limit=10):
    """Fetch top-selling products by quantity."""
    cursor.execute(
        """SELECT product_name, category,
                  SUM(quantity_sold) AS total_qty,
                  SUM(total_revenue) AS total_rev
           FROM   sales_transactions
           GROUP  BY product_name, category
           ORDER  BY total_qty DESC
           LIMIT  %s""",
        (limit,),
    )
    return [
        {
            "product": r[0],
            "category": r[1],
            "quantity": int(r[2]),
            "revenue": float(r[3]),
        }
        for r in cursor.fetchall()
    ]


def fetch_monthly_revenue(cursor):
    """Fetch monthly revenue time-series data."""
    cursor.execute(
        """SELECT DATE_FORMAT(date, '%%Y-%%m') AS month_label,
                  SUM(total_revenue)            AS monthly_rev,
                  SUM(quantity_sold)             AS monthly_qty
           FROM   sales_transactions
           GROUP  BY month_label
           ORDER  BY month_label ASC"""
    )
    return [
        {"month": r[0], "revenue": float(r[1]), "quantity": int(r[2])}
        for r in cursor.fetchall()
    ]


def fetch_customer_frequency(cursor):
    """Fetch purchase frequency per customer for churn risk analysis."""
    cursor.execute(
        """SELECT customer_id,
                  COUNT(*)              AS purchase_count,
                  MAX(date)             AS last_purchase,
                  SUM(total_revenue)    AS lifetime_value
           FROM   sales_transactions
           GROUP  BY customer_id
           ORDER  BY purchase_count ASC"""
    )
    return [
        {
            "customer_id": r[0],
            "purchases": int(r[1]),
            "last_purchase": str(r[2]),
            "lifetime_value": float(r[3]),
        }
        for r in cursor.fetchall()
    ]


def fetch_store_metrics(cursor):
    """Fetch total revenue and quantities by store location."""
    cursor.execute(
        """SELECT store_location,
                  SUM(total_revenue) AS store_rev,
                  SUM(quantity_sold) AS store_qty
           FROM   sales_transactions
           GROUP  BY store_location
           ORDER  BY store_rev DESC"""
    )
    return [
        {"store": r[0], "revenue": float(r[1]), "quantity": int(r[2])}
        for r in cursor.fetchall()
    ]


def calculate_moving_averages(monthly_data, window=MOVING_AVERAGE_WINDOW):
    """Calculate simple moving average on monthly revenue."""
    if len(monthly_data) < window:
        return []

    ma_results = []
    revenues = [m["revenue"] for m in monthly_data]

    for i in range(window - 1, len(revenues)):
        window_slice = revenues[i - window + 1 : i + 1]
        avg = sum(window_slice) / len(window_slice)
        ma_results.append(
            {"month": monthly_data[i]["month"], "moving_avg": round(avg, 2)}
        )

    return ma_results


def calculate_churn_risk(customer_data):
    """
    Classify customers into churn-risk tiers based on recency and frequency.
    - High Risk:   1 purchase OR last purchase > 90 days ago
    - Medium Risk: 2-3 purchases OR last purchase 30-90 days ago
    - Low Risk:    4+ purchases AND last purchase within 30 days
    """
    if not customer_data:
        return {"high": 0, "medium": 0, "low": 0, "details": []}

    today = datetime.now().date()
    high, medium, low = 0, 0, 0
    details = []

    for c in customer_data:
        try:
            last_date = datetime.strptime(c["last_purchase"], "%Y-%m-%d").date()
            days_since = (today - last_date).days
        except (ValueError, TypeError):
            days_since = 999

        freq = c["purchases"]

        if freq <= 1 or days_since > 90:
            risk = "HIGH"
            high += 1
        elif freq <= 3 or days_since > 30:
            risk = "MEDIUM"
            medium += 1
        else:
            risk = "LOW"
            low += 1

        details.append(
            {
                "customer_id": c["customer_id"],
                "risk": risk,
                "purchases": freq,
                "days_since_last": days_since,
                "lifetime_value": c["lifetime_value"],
            }
        )

    return {"high": high, "medium": medium, "low": low, "details": details[:20]}


def build_messages(metrics, categories, products, monthly, moving_avgs, churn, stores):
    """
    Construct the system / user message array for the Groq Chat Completions API.
    Returns a list of message dicts ready to be embedded in the JSON payload.
    """

    top_products_text = "\n".join(
        [
            f"  - {p['product']} ({p['category']}): {p['quantity']} units, ${p['revenue']:,.2f} revenue"
            for p in products
        ]
    )

    top_categories_text = "\n".join(
        [
            f"  - {c['category']}: ${c['revenue']:,.2f} revenue, {c['units']} units"
            for c in categories
        ]
    )

    monthly_text = "\n".join(
        [
            f"  - {m['month']}: ${m['revenue']:,.2f} revenue, {m['quantity']} units"
            for m in monthly
        ]
    )

    ma_text = (
        "\n".join([f"  - {m['month']}: ${m['moving_avg']:,.2f}" for m in moving_avgs])
        if moving_avgs
        else "  Insufficient data for moving average calculation."
    )

    store_text = "\n".join(
        [
            f"  - {s['store']}: ${s['revenue']:,.2f} revenue, {s['quantity']} units"
            for s in stores
        ]
    )

    churn_summary = (
        f"  - High Risk Customers:   {churn['high']}\n"
        f"  - Medium Risk Customers: {churn['medium']}\n"
        f"  - Low Risk Customers:    {churn['low']}"
    )

    system_message = (
        "You are an expert retail business intelligence analyst with deep expertise in "
        "inventory optimization, customer retention, and revenue forecasting. "
        "Your reports are data-driven, precise, and directly reference the numbers provided. "
        "Avoid generic advice — every recommendation must be grounded in the supplied metrics."
    )

    user_message = f"""Analyze the following sales data from a local retailer and provide a comprehensive, actionable strategic report.

=== RAW DATA SUMMARY ===
- Reporting Period: {metrics['date_range_start']} to {metrics['date_range_end']}
- Total Revenue:    ${metrics['total_revenue']:,.2f}
- Total Units Sold: {metrics['total_units_sold']:,}
- Unique Customers: {metrics['unique_customers']}
- Unique Products:  {metrics['unique_products']}

=== TOP SELLING PRODUCTS ===
{top_products_text}

=== TOP CATEGORIES BY REVENUE ===
{top_categories_text}

=== SALES BY STORE LOCATION ===
{store_text}

=== MONTHLY REVENUE TRENDS ===
{monthly_text}

=== {MOVING_AVERAGE_WINDOW}-MONTH MOVING AVERAGE (Demand Forecast Indicator) ===
{ma_text}

=== CUSTOMER CHURN RISK ANALYSIS ===
{churn_summary}

Based on these statistics, provide a structured strategic report with EXACTLY these three sections:

**A: Stock Optimization Recommendations**
Analyze the product demand patterns, moving averages, and category performance. Recommend specific inventory adjustments, which products to stock more/less, and seasonal preparation strategies.

**B: High-Risk Customer Retention Strategies**
Using the churn risk data, propose targeted retention campaigns, loyalty program designs, and re-engagement tactics specifically for the high-risk customer segment.

**C: Next Month's Revenue Forecast Analysis**
Based on the monthly revenue trends and moving averages, provide a quantitative revenue forecast for the upcoming month with confidence ranges, and identify key growth drivers and potential risks.

Be specific, data-driven, and reference the actual numbers from the data. Avoid generic advice."""

    return [
        {"role": "system", "content": system_message},
        {"role": "user",   "content": user_message},
    ]


def stream_groq_response(messages):
    """
    Send the message payload to Groq Cloud and stream the response
    token-by-token to stdout for the PHP SSE bridge to consume.
    """

    if GROQ_API_KEY == "YOUR_GROQ_API_KEY_HERE" or not GROQ_API_KEY.strip():
        print(
            "\n[ERROR] Groq API key is not configured. "
            "Open analytics.py and set GROQ_API_KEY to your actual key."
        )
        return

    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type":  "application/json",
    }

    payload = {
        "model":       GROQ_MODEL,
        "messages":    messages,
        "stream":      True,
        "temperature": 0.7,
        "max_tokens":  4096,
    }

    try:
        response = requests.post(
            GROQ_API_URL,
            headers=headers,
            json=payload,
            stream=True,
            timeout=300,
        )
        response.raise_for_status()

        buffer = ""
        for raw_line in response.iter_lines(decode_unicode=True):
            # Groq SSE lines are prefixed with "data: "
            if not raw_line or not raw_line.startswith("data: "):
                continue

            data_str = raw_line[len("data: "):]

            # The final sentinel from the stream
            if data_str.strip() == "[DONE]":
                break

            try:
                chunk = json.loads(data_str)
                delta = chunk.get("choices", [{}])[0].get("delta", {})
                token = delta.get("content", "")

                if token:
                    buffer += token
                    # Flush on sentence-boundary characters for readable streaming
                    if any(c in token for c in [".", "\n", "!", "?", ":"]):
                        print(buffer, end="", flush=True)
                        buffer = ""
            except (json.JSONDecodeError, IndexError, KeyError):
                continue

        # Flush any remaining buffered text
        if buffer:
            print(buffer, flush=True)

    except requests.exceptions.ConnectionError:
        print(
            "\n[ERROR] Cannot connect to Groq API at {}. "
            "Check your internet connection.".format(GROQ_API_URL)
        )
    except requests.exceptions.Timeout:
        print("\n[ERROR] Groq API request timed out after 300 seconds.")
    except requests.exceptions.HTTPError as e:
        # Surface the full Groq error body when possible
        try:
            err_body = e.response.json()
            err_msg  = err_body.get("error", {}).get("message", str(e))
        except Exception:
            err_msg = str(e)
        print(f"\n[ERROR] Groq API HTTP error: {err_msg}")


def main():
    """Main orchestration pipeline."""
    conn   = connect_database()
    cursor = conn.cursor()

    # Check if there is data to analyze
    cursor.execute("SELECT COUNT(*) FROM sales_transactions")
    row_count = cursor.fetchone()[0]

    if row_count == 0:
        print("Insufficient data for prediction.")
        print("Please upload sales transaction data via the dashboard first.")
        cursor.close()
        conn.close()
        return

    # Fetch all data
    metrics    = fetch_aggregate_metrics(cursor)
    categories = fetch_top_categories(cursor)
    products   = fetch_top_products(cursor)
    monthly    = fetch_monthly_revenue(cursor)
    customers  = fetch_customer_frequency(cursor)
    stores     = fetch_store_metrics(cursor)

    cursor.close()
    conn.close()

    # Compute derived analytics
    moving_avgs = calculate_moving_averages(monthly)
    churn       = calculate_churn_risk(customers)

    # Build Chat Completions message array
    messages = build_messages(metrics, categories, products, monthly, moving_avgs, churn, stores)

    # Stream the AI response
    stream_groq_response(messages)


if __name__ == "__main__":
    main()
