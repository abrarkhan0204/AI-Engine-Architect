<?php
/**
 * get_chart_data.php
 * Returns JSON data for the dashboard charts with dynamic filtering support.
 */

header('Content-Type: application/json');

require_once __DIR__ . '/config.php';

try {
    $pdo = getDBConnection();

    /* ── Build Dynamic WHERE Clause ──────────────────────────────── */
    $whereClauses = [];
    $params = [];

    if (!empty($_GET['store_location']) && $_GET['store_location'] !== 'all') {
        $whereClauses[] = 'store_location = :store_location';
        $params[':store_location'] = $_GET['store_location'];
    }

    if (!empty($_GET['category']) && $_GET['category'] !== 'all') {
        $whereClauses[] = 'category = :category';
        $params[':category'] = $_GET['category'];
    }

    if (!empty($_GET['start_date'])) {
        $whereClauses[] = 'date >= :start_date';
        $params[':start_date'] = $_GET['start_date'];
    }

    if (!empty($_GET['end_date'])) {
        $whereClauses[] = 'date <= :end_date';
        $params[':end_date'] = $_GET['end_date'];
    }

    $whereSql = '';
    if (count($whereClauses) > 0) {
        $whereSql = 'WHERE ' . implode(' AND ', $whereClauses);
    }

    /* ── Top 10 Products by Total Quantity Sold ──────────────── */
    $topProductsQuery = "SELECT product_name,
                                SUM(quantity_sold) AS total_qty,
                                SUM(total_revenue) AS total_rev
                         FROM   sales_transactions
                         $whereSql
                         GROUP  BY product_name
                         ORDER  BY total_qty DESC
                         LIMIT  10";
    
    $topProductsStmt = $pdo->prepare($topProductsQuery);
    $topProductsStmt->execute($params);
    $topProducts = $topProductsStmt->fetchAll();

    $productLabels     = [];
    $productQuantities = [];
    $productRevenues   = [];

    foreach ($topProducts as $row) {
        $productLabels[]     = $row['product_name'];
        $productQuantities[] = (int)$row['total_qty'];
        $productRevenues[]   = (float)$row['total_rev'];
    }

    /* ── Monthly Revenue Trends ──────────────────────────────── */
    $monthlyQuery = "SELECT DATE_FORMAT(date, '%Y-%m') AS month_label,
                            SUM(total_revenue)          AS monthly_revenue,
                            SUM(quantity_sold)          AS monthly_qty
                     FROM   sales_transactions
                     $whereSql
                     GROUP  BY month_label
                     ORDER  BY month_label ASC";
                     
    $monthlyStmt = $pdo->prepare($monthlyQuery);
    $monthlyStmt->execute($params);
    $monthlyData = $monthlyStmt->fetchAll();

    $monthLabels   = [];
    $monthRevenues = [];
    $monthQtys     = [];

    foreach ($monthlyData as $row) {
        $monthLabels[]   = $row['month_label'];
        $monthRevenues[] = (float)$row['monthly_revenue'];
        $monthQtys[]     = (int)$row['monthly_qty'];
    }

    /* ── Summary Statistics ──────────────────────────────────── */
    $summaryQuery = "SELECT COUNT(*)                           AS total_transactions,
                            COALESCE(SUM(total_revenue), 0)    AS grand_revenue,
                            COALESCE(SUM(quantity_sold), 0)    AS total_units,
                            COUNT(DISTINCT customer_id)        AS unique_customers,
                            COUNT(DISTINCT product_name)       AS unique_products
                     FROM   sales_transactions
                     $whereSql";
                     
    $summaryStmt = $pdo->prepare($summaryQuery);
    $summaryStmt->execute($params);
    $summary = $summaryStmt->fetch();

    echo json_encode([
        'status'  => 'success',
        'charts'  => [
            'top_products' => [
                'labels'     => $productLabels,
                'quantities' => $productQuantities,
                'revenues'   => $productRevenues,
            ],
            'monthly_trends' => [
                'labels'   => $monthLabels,
                'revenues' => $monthRevenues,
                'quantities' => $monthQtys,
            ],
        ],
        'summary' => [
            'total_transactions' => (int)$summary['total_transactions'],
            'grand_revenue'      => (float)$summary['grand_revenue'],
            'total_units'        => (int)$summary['total_units'],
            'unique_customers'   => (int)$summary['unique_customers'],
            'unique_products'    => (int)$summary['unique_products'],
        ],
    ]);

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        'status'  => 'error',
        'message' => $e->getMessage(),
    ]);
}
