/**
 * app.js
 * Market Intelligence Platform — Frontend Logic
 *
 * Handles CSV upload via AJAX, Chart.js rendering, dynamic filtering,
 * AI analysis streaming via SSE, and local history management.
 */

(function () {
    'use strict';

    /* ================================================================
       DOM REFERENCES
       ================================================================ */

    const uploadZone      = document.getElementById('uploadZone');
    const csvFileInput    = document.getElementById('csvFileInput');
    const uploadBrowseBtn = document.getElementById('uploadBrowseBtn');
    const uploadProgress  = document.getElementById('uploadProgress');
    const progressBarFill = document.getElementById('progressBarFill');
    const progressText    = document.getElementById('progressText');
    const uploadResult    = document.getElementById('uploadResult');

    const barChartCanvas  = document.getElementById('barChart');
    const lineChartCanvas = document.getElementById('lineChart');
    const barChartEmpty   = document.getElementById('barChartEmpty');
    const lineChartEmpty  = document.getElementById('lineChartEmpty');

    const aiTriggerBtn    = document.getElementById('aiTriggerBtn');
    const exportPdfBtn    = document.getElementById('exportPdfBtn');
    const aiSpinner       = document.getElementById('aiSpinner');
    const aiOutput        = document.getElementById('aiOutput');

    const kpiRevenue      = document.getElementById('kpiRevenue');
    const kpiUnits        = document.getElementById('kpiUnits');
    const kpiCustomers    = document.getElementById('kpiCustomers');
    const kpiProducts     = document.getElementById('kpiProducts');

    const historyList     = document.getElementById('historyList');
    
    // Filters
    const filterStore     = document.getElementById('filterStore');
    const filterCategory  = document.getElementById('filterCategory');
    const filterStartDate = document.getElementById('filterStartDate');
    const filterEndDate   = document.getElementById('filterEndDate');
    const applyFiltersBtn = document.getElementById('applyFiltersBtn');

    /* ================================================================
       CHART INSTANCES & HISTORY STATE
       ================================================================ */

    let barChartInstance  = null;
    let lineChartInstance = null;
    
    let analysisHistory = JSON.parse(localStorage.getItem('ai_analysis_history')) || [];
    let currentAnalysisText = "";

    /* ================================================================
       CHART.JS GLOBAL DEFAULTS
       ================================================================ */

    Chart.defaults.color = '#94a3b8';
    Chart.defaults.borderColor = 'rgba(30, 41, 59, 0.6)';
    Chart.defaults.font.family = "'Inter', sans-serif";
    Chart.defaults.font.size = 12;
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.padding = 16;

    /* ================================================================
       1. CSV UPLOAD
       ================================================================ */

    uploadBrowseBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        csvFileInput.click();
    });

    uploadZone.addEventListener('click', function () {
        csvFileInput.click();
    });

    csvFileInput.addEventListener('change', function () {
        if (this.files && this.files.length > 0) {
            uploadCSV(this.files[0]);
        }
    });

    uploadZone.addEventListener('dragover', function (e) {
        e.preventDefault();
        e.stopPropagation();
        this.classList.add('drag-over');
    });

    uploadZone.addEventListener('dragleave', function (e) {
        e.preventDefault();
        e.stopPropagation();
        this.classList.remove('drag-over');
    });

    uploadZone.addEventListener('drop', function (e) {
        e.preventDefault();
        e.stopPropagation();
        this.classList.remove('drag-over');

        var files = e.dataTransfer.files;
        if (files.length > 0) {
            var file = files[0];
            if (file.name.toLowerCase().endsWith('.csv')) {
                uploadCSV(file);
            } else {
                showUploadResult('error', 'Only .csv files are accepted.');
            }
        }
    });

    function uploadCSV(file) {
        var formData = new FormData();
        formData.append('csv_file', file);

        uploadProgress.classList.add('active');
        progressBarFill.style.width = '0%';
        progressText.textContent = 'Uploading ' + file.name + '...';
        hideUploadResult();

        var xhr = new XMLHttpRequest();

        xhr.upload.addEventListener('progress', function (e) {
            if (e.lengthComputable) {
                var pct = Math.round((e.loaded / e.total) * 100);
                progressBarFill.style.width = pct + '%';
                progressText.textContent = 'Uploading... ' + pct + '%';
            }
        });

        xhr.addEventListener('load', function () {
            progressBarFill.style.width = '100%';
            progressText.textContent = 'Processing...';

            try {
                var response = JSON.parse(xhr.responseText);

                if (response.status === 'success') {
                    showUploadResult(
                        'success',
                        '✓ ' + response.message +
                        ' — ' + response.inserted + ' rows imported, ' +
                        response.skipped + ' skipped.'
                    );
                    fetchChartData();
                } else {
                    showUploadResult('error', '✗ ' + (response.message || 'Upload failed.'));
                }
            } catch (parseErr) {
                showUploadResult('error', '✗ Unexpected server response.');
            }

            setTimeout(function () {
                uploadProgress.classList.remove('active');
            }, 800);
        });

        xhr.addEventListener('error', function () {
            uploadProgress.classList.remove('active');
            showUploadResult('error', '✗ Network error. Check that the server is running.');
        });

        xhr.open('POST', 'upload.php', true);
        xhr.send(formData);
    }

    function showUploadResult(type, message) {
        uploadResult.textContent = message;
        uploadResult.className = 'upload-result ' + type;
    }

    function hideUploadResult() {
        uploadResult.className = 'upload-result';
        uploadResult.textContent = '';
    }

    /* ================================================================
       2. CHART DATA FETCHING & RENDERING (WITH FILTERS)
       ================================================================ */

    applyFiltersBtn.addEventListener('click', fetchChartData);

    function fetchChartData() {
        // Build query string from filters
        const params = new URLSearchParams();
        if (filterStore.value !== 'all') params.append('store_location', filterStore.value);
        if (filterCategory.value !== 'all') params.append('category', filterCategory.value);
        if (filterStartDate.value) params.append('start_date', filterStartDate.value);
        if (filterEndDate.value) params.append('end_date', filterEndDate.value);

        fetch(`get_chart_data.php?${params.toString()}`)
            .then(res => res.json())
            .then(data => {
                if (data.status === 'success') {
                    updateKPIs(data.summary);
                    renderBarChart(data.charts.top_products);
                    renderLineChart(data.charts.monthly_trends);
                } else {
                    console.error('Failed to load chart data:', data.message);
                }
            })
            .catch(err => console.error('Network error loading chart data:', err));
    }

    function updateKPIs(summary) {
        if (!summary) return;
        kpiRevenue.textContent = '$' + summary.grand_revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        kpiUnits.textContent = summary.total_units.toLocaleString('en-US');
        kpiCustomers.textContent = summary.unique_customers.toLocaleString('en-US');
        kpiProducts.textContent = summary.unique_products.toLocaleString('en-US');
    }

    function renderBarChart(chartData) {
        if (!chartData || chartData.labels.length === 0) {
            barChartEmpty.style.display = 'flex';
            barChartCanvas.style.display = 'none';
            return;
        }

        barChartEmpty.style.display = 'none';
        barChartCanvas.style.display = 'block';

        if (barChartInstance) {
            barChartInstance.destroy();
        }

        var ctx = barChartCanvas.getContext('2d');
        var gradient = ctx.createLinearGradient(0, 0, 0, 400);
        gradient.addColorStop(0, 'rgba(59, 130, 246, 0.8)');
        gradient.addColorStop(1, 'rgba(139, 92, 246, 0.8)');

        barChartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: chartData.labels,
                datasets: [
                    {
                        label: 'Units Sold',
                        data: chartData.quantities,
                        backgroundColor: gradient,
                        borderRadius: 6,
                        borderSkipped: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(15, 21, 37, 0.9)',
                        titleColor: '#f1f5f9',
                        bodyColor: '#94a3b8',
                        padding: 12,
                        cornerRadius: 8,
                        displayColors: false
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: { color: 'rgba(30, 41, 59, 0.4)' },
                        border: { display: false }
                    },
                    x: {
                        grid: { display: false },
                        border: { display: false },
                        ticks: { maxRotation: 45, minRotation: 45 }
                    }
                }
            }
        });
    }

    function renderLineChart(chartData) {
        if (!chartData || chartData.labels.length === 0) {
            lineChartEmpty.style.display = 'flex';
            lineChartCanvas.style.display = 'none';
            return;
        }

        lineChartEmpty.style.display = 'none';
        lineChartCanvas.style.display = 'block';

        if (lineChartInstance) {
            lineChartInstance.destroy();
        }

        var ctx = lineChartCanvas.getContext('2d');
        var gradient = ctx.createLinearGradient(0, 0, 0, 400);
        gradient.addColorStop(0, 'rgba(16, 185, 129, 0.4)');
        gradient.addColorStop(1, 'rgba(16, 185, 129, 0.0)');

        lineChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: chartData.labels,
                datasets: [
                    {
                        label: 'Revenue ($)',
                        data: chartData.revenues,
                        borderColor: '#10b981',
                        backgroundColor: gradient,
                        borderWidth: 3,
                        pointBackgroundColor: '#1a2035',
                        pointBorderColor: '#10b981',
                        pointBorderWidth: 2,
                        pointRadius: 4,
                        pointHoverRadius: 6,
                        fill: true,
                        tension: 0.4
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(15, 21, 37, 0.9)',
                        padding: 12,
                        cornerRadius: 8,
                        displayColors: false,
                        callbacks: {
                            label: function(context) {
                                let label = context.dataset.label || '';
                                if (label) { label += ': '; }
                                if (context.parsed.y !== null) {
                                    label += new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(context.parsed.y);
                                }
                                return label;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: { color: 'rgba(30, 41, 59, 0.4)' },
                        border: { display: false },
                        ticks: {
                            callback: function(value) {
                                return '$' + (value / 1000) + 'k';
                            }
                        }
                    },
                    x: {
                        grid: { display: false },
                        border: { display: false }
                    }
                }
            }
        });
    }

    /* ================================================================
       3. MARKDOWN PARSER
       ================================================================ */

    function parseMarkdown(text) {
        let html = text
            // Headers
            .replace(/^### (.*$)/gim, '<h3>$1</h3>')
            .replace(/^## (.*$)/gim, '<h2>$1</h2>')
            .replace(/^# (.*$)/gim, '<h1>$1</h1>')
            // Bold
            .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
            // Italic
            .replace(/\*(.*?)\*/gim, '<em>$1</em>')
            // Unordered lists
            .replace(/^\s*-\s(.*)$/gim, '<ul><li>$1</li></ul>')
            // Fix adjacent list items wrapping
            .replace(/<\/ul>\n<ul>/gim, '')
            // Paragraphs & Line breaks
            .replace(/\n\n/gim, '<br><br>')
            .replace(/\n/gim, '<br>');
        return html;
    }

    /* ================================================================
       4. LOCAL HISTORY MANAGEMENT
       ================================================================ */

    function saveAnalysisToHistory(rawText) {
        const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 16);
        const title = `Analysis - ${timestamp}`;
        const id = 'hist_' + Date.now();
        
        analysisHistory.unshift({ id, title, text: rawText });
        localStorage.setItem('ai_analysis_history', JSON.stringify(analysisHistory));
        renderHistorySidebar();
    }

    function deleteHistoryItem(id, e) {
        e.stopPropagation();
        analysisHistory = analysisHistory.filter(item => item.id !== id);
        localStorage.setItem('ai_analysis_history', JSON.stringify(analysisHistory));
        renderHistorySidebar();
    }

    function loadHistoryItem(id) {
        const item = analysisHistory.find(i => i.id === id);
        if (item) {
            aiOutput.innerHTML = parseMarkdown(item.text);
            exportPdfBtn.style.display = 'inline-flex';
            
            // Highlight active in UI
            document.querySelectorAll('.history-item').forEach(el => el.classList.remove('active'));
            document.getElementById(id).classList.add('active');
        }
    }

    function renderHistorySidebar() {
        historyList.innerHTML = '';
        if (analysisHistory.length === 0) {
            historyList.innerHTML = '<li style="color:var(--text-muted); font-size: 0.8rem; padding: 0.5rem;">No previous analyses.</li>';
            return;
        }

        analysisHistory.forEach(item => {
            const li = document.createElement('li');
            li.className = 'history-item';
            li.id = item.id;
            
            const titleSpan = document.createElement('span');
            titleSpan.className = 'history-item-title';
            titleSpan.textContent = item.title;
            
            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'history-item-delete';
            deleteBtn.innerHTML = '✕';
            deleteBtn.title = "Delete History";
            deleteBtn.onclick = (e) => deleteHistoryItem(item.id, e);
            
            li.appendChild(titleSpan);
            li.appendChild(deleteBtn);
            
            li.onclick = () => loadHistoryItem(item.id);
            historyList.appendChild(li);
        });
    }

    /* ================================================================
       5. PDF EXPORT
       ================================================================ */

    exportPdfBtn.addEventListener('click', function() {
        window.print();
    });

    /* ================================================================
       6. AI ANALYSIS ENGINE (SSE)
       ================================================================ */

    aiTriggerBtn.addEventListener('click', function () {
        aiTriggerBtn.disabled = true;
        aiTriggerBtn.innerHTML = '⏳ Generating...';
        aiSpinner.classList.add('active');
        aiOutput.innerHTML = ''; // Clear previous content
        exportPdfBtn.style.display = 'none';
        
        currentAnalysisText = '';

        document.querySelectorAll('.history-item').forEach(el => el.classList.remove('active'));

        const eventSource = new EventSource('run_analytics.php');

        eventSource.addEventListener('status', function (e) {
            var data = JSON.parse(e.data);
            aiSpinner.querySelector('.spinner-text').textContent = data.message;
        });

        eventSource.addEventListener('chunk', function (e) {
            aiSpinner.classList.remove('active');
            var data = JSON.parse(e.data);
            
            // Append raw text to buffer
            currentAnalysisText += data.text + '\n';
            
            // Re-parse and render live
            aiOutput.innerHTML = parseMarkdown(currentAnalysisText);
            aiOutput.scrollTop = aiOutput.scrollHeight;
        });

        eventSource.addEventListener('done', function (e) {
            eventSource.close();
            aiTriggerBtn.disabled = false;
            aiTriggerBtn.innerHTML = '🚀 Generate AI Analysis';
            exportPdfBtn.style.display = 'inline-flex';
            
            // Save to local history
            if (currentAnalysisText.trim().length > 0) {
                saveAnalysisToHistory(currentAnalysisText);
            }
        });

        eventSource.addEventListener('error', function (e) {
            eventSource.close();
            aiSpinner.classList.remove('active');
            aiTriggerBtn.disabled = false;
            aiTriggerBtn.innerHTML = '🚀 Generate AI Analysis';

            try {
                var data = JSON.parse(e.data);
                currentAnalysisText += `\n<div class="upload-result error">Error: ${data.message}</div>`;
                aiOutput.innerHTML = parseMarkdown(currentAnalysisText);
            } catch (err) {
                console.error("SSE Error occurred", e);
            }
        });
    });

    /* ================================================================
       7. INITIALIZATION
       ================================================================ */

    document.addEventListener('DOMContentLoaded', function () {
        fetchChartData();
        renderHistorySidebar();
    });

})();
