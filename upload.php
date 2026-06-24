<?php
/**
 * upload.php
 * Receives a CSV file upload, parses it line-by-line, sanitizes all inputs,
 * auto-calculates total_revenue, and batch-inserts rows into the
 * sales_transactions table. Returns a JSON response.
 */

header('Content-Type: application/json');

require_once __DIR__ . '/config.php';

try {
    /* ── Validate the upload ─────────────────────────────────── */
    if (!isset($_FILES['csv_file']) || $_FILES['csv_file']['error'] !== UPLOAD_ERR_OK) {
        throw new RuntimeException('No valid CSV file was uploaded.');
    }

    $file = $_FILES['csv_file'];

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime  = $finfo->file($file['tmp_name']);
    $allowedMimes = ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel'];

    if (!in_array($mime, $allowedMimes, true)) {
        throw new RuntimeException('Invalid file type. Only CSV files are accepted.');
    }

    /* ── Open and parse the CSV ──────────────────────────────── */
    $handle = fopen($file['tmp_name'], 'r');
    if ($handle === false) {
        throw new RuntimeException('Unable to read the uploaded file.');
    }

    $headerRow = fgetcsv($handle);
    if ($headerRow === false) {
        fclose($handle);
        throw new RuntimeException('CSV file is empty or malformed.');
    }

    /* Normalise header names to lowercase and trim whitespace */
    $headers = array_map(function ($h) {
        return strtolower(trim($h));
    }, $headerRow);

    /* Map expected column names to their CSV index positions */
    $requiredColumns = ['date', 'product_name', 'category', 'quantity_sold', 'unit_price', 'customer_id', 'store_location', 'payment_method', 'customer_gender'];
    $colIndex = [];
    foreach ($requiredColumns as $col) {
        $pos = array_search($col, $headers, true);
        if ($pos === false) {
            fclose($handle);
            throw new RuntimeException("Required column '{$col}' not found in CSV header.");
        }
        $colIndex[$col] = $pos;
    }

    /* ── Prepare the batch insert ────────────────────────────── */
    $pdo = getDBConnection();

    $sql = 'INSERT INTO sales_transactions
                (date, product_name, category, quantity_sold, unit_price, total_revenue, customer_id, store_location, payment_method, customer_gender)
            VALUES
                (:dt, :product, :category, :qty, :price, :revenue, :cust, :store, :payment, :gender)';

    $stmt = $pdo->prepare($sql);

    $pdo->beginTransaction();

    $insertedCount = 0;
    $skippedCount  = 0;
    $lineNumber    = 1; // header was line 1

    while (($row = fgetcsv($handle)) !== false) {
        $lineNumber++;

        /* Skip blank lines */
        if (count($row) === 0 || (count($row) === 1 && trim($row[0]) === '')) {
            $skippedCount++;
            continue;
        }

        /* Ensure the row has enough columns */
        if (count($row) < count($requiredColumns)) {
            $skippedCount++;
            continue;
        }

        /* Extract and sanitize values */
        $date          = trim($row[$colIndex['date']]);
        $productName   = trim($row[$colIndex['product_name']]);
        $category      = trim($row[$colIndex['category']]);
        $qtySold       = filter_var(trim($row[$colIndex['quantity_sold']]), FILTER_VALIDATE_INT);
        $unitPrice     = filter_var(trim($row[$colIndex['unit_price']]), FILTER_VALIDATE_FLOAT);
        $customerId    = trim($row[$colIndex['customer_id']]);
        $storeLocation = trim($row[$colIndex['store_location']]);
        $paymentMethod = trim($row[$colIndex['payment_method']]);
        $customerGender= trim($row[$colIndex['customer_gender']]);

        /* Validate date format */
        $dateObj = DateTime::createFromFormat('Y-m-d', $date);
        if (!$dateObj) {
            $dateObj = DateTime::createFromFormat('m/d/Y', $date);
        }
        if (!$dateObj) {
            $dateObj = DateTime::createFromFormat('d-m-Y', $date);
        }
        if (!$dateObj) {
            $skippedCount++;
            continue;
        }
        $dateFormatted = $dateObj->format('Y-m-d');

        /* Validate numerical fields */
        if ($qtySold === false || $qtySold < 0) {
            $skippedCount++;
            continue;
        }
        if ($unitPrice === false || $unitPrice < 0) {
            $skippedCount++;
            continue;
        }

        /* Auto-calculate total revenue */
        $totalRevenue = round($qtySold * $unitPrice, 2);

        /* Execute the insert */
        $stmt->execute([
            ':dt'       => $dateFormatted,
            ':product'  => substr($productName, 0, 255),
            ':category' => substr($category, 0, 150),
            ':qty'      => $qtySold,
            ':price'    => $unitPrice,
            ':revenue'  => $totalRevenue,
            ':cust'     => substr($customerId, 0, 100),
            ':store'    => substr($storeLocation, 0, 150),
            ':payment'  => substr($paymentMethod, 0, 50),
            ':gender'   => substr($customerGender, 0, 50),
        ]);

        $insertedCount++;
    }

    fclose($handle);
    $pdo->commit();

    echo json_encode([
        'status'   => 'success',
        'message'  => "CSV processed successfully.",
        'inserted' => $insertedCount,
        'skipped'  => $skippedCount,
    ]);

} catch (Exception $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    http_response_code(400);
    echo json_encode([
        'status'  => 'error',
        'message' => $e->getMessage(),
    ]);
}
