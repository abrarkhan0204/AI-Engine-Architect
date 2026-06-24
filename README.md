# Cloud-Assisted Edge-Analytics Market Intelligence Platform

This project is a powerful local retail business intelligence platform that ingests CSV sales data, computes real-time aggregates via a MySQL backend, and utilizes an AI Edge-Analytics Engine (powered by Groq Cloud APIs) to stream stock optimization recommendations, retention strategies, and revenue forecasts.

## Features
- **Data Ingestion:** Upload bulk CSV sales data seamlessly.
- **Interactive Dashboards:** Real-time data visualization using Chart.js.
- **Dynamic Filtering:** Filter analytics by Date, Store Location, and Category.
- **AI Insights Hub:** Connects to Groq Cloud (llama-3.3-70b-versatile) to stream deep market intelligence reports dynamically based on your actual data.
- **Historical Sessions:** Automatically saves all generated AI reports securely in your local browser storage.
- **Export to PDF:** Instantly generate a clean, print-ready PDF of your AI analysis.

## Setup Instructions

### 1. Database Setup
1. Open XAMPP and start the **Apache** and **MySQL** modules.
2. Go to `http://localhost/phpmyadmin`.
3. Import or execute the `setup.sql` script to create the `market_intelligence_db` and the `sales_transactions` table.

### 2. Configure Backend
1. Open `analytics.py`.
2. Locate the `GROQ_API_KEY` variable and paste your API key from Groq Cloud.

### 3. Usage
1. Upload the provided `sample_data.csv` on the frontend dashboard to populate your database with dummy data.
2. Adjust your filters to target specific store locations or categories.
3. Click **Generate AI Analysis** to watch the business intelligence stream in real-time!
