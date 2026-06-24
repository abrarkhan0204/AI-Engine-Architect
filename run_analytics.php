<?php
/**
 * run_analytics.php
 * Executes the Python analytics engine and streams its output
 * back to the browser in real-time using Server-Sent Events (SSE).
 */

header('Content-Type: text/event-stream');
header('Cache-Control: no-cache');
header('Connection: keep-alive');
header('X-Accel-Buffering: no');

/* Flush any existing output buffers so data streams immediately */
while (ob_get_level() > 0) {
    ob_end_flush();
}

/**
 * Send a single SSE event to the client.
 */
function sendSSE(string $event, string $data): void
{
    echo "event: {$event}\n";
    echo "data: {$data}\n\n";
    flush();
}

try {
    $pythonScript = __DIR__ . DIRECTORY_SEPARATOR . 'analytics.py';

    if (!file_exists($pythonScript)) {
        sendSSE('error', json_encode(['message' => 'Analytics engine script not found.']));
        exit;
    }

    /* Determine the Python executable name (cross-platform) */
    $pythonCmd = 'c:\\users\\user\\appdata\\local\\python\\pythoncore-3.14-64\\python.exe';
    if (strtoupper(substr(PHP_OS, 0, 3)) !== 'WIN') {
        $pythonCmd = 'python3';
    }

    $escapedScript = escapeshellarg($pythonScript);
    
    // Use the -u flag to force unbuffered output in Python.
    // This ensures stdout isn't buffered when piped, preserving real-time SSE streaming.
    $command = escapeshellcmd("{$pythonCmd} -u {$escapedScript}") . " 2>&1";

    sendSSE('status', json_encode(['message' => 'Analytics engine starting...']));

    /* Open a process pipe to read Python output line-by-line */
    $process = popen($command, 'r');

    if ($process === false) {
        sendSSE('error', json_encode(['message' => 'Failed to start the analytics engine.']));
        exit;
    }

    while (!feof($process)) {
        $line = fgets($process, 4096);
        if ($line !== false) {
            $trimmed = trim($line);
            if ($trimmed !== '') {
                sendSSE('chunk', json_encode(['text' => $trimmed]));
            }
        }
    }

    $exitCode = pclose($process);

    if ($exitCode !== 0) {
        sendSSE('error', json_encode(['message' => "Analytics engine exited with code {$exitCode}."]));
    } else {
        sendSSE('done', json_encode(['message' => 'Analysis complete.']));
    }

} catch (Exception $e) {
    sendSSE('error', json_encode(['message' => $e->getMessage()]));
}
