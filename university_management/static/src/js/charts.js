/* ============================================================
   UNIVERSITY MANAGEMENT SYSTEM - CHARTS.JS
   Enhanced with animations and interactive features
   ============================================================ */

/* ------------------------------------------------------------
   Custom HTML chart tooltip (replaces Chart.js's native canvas
   tooltip). One element per chart, created on first hover, then
   repositioned/repopulated and faded out - never recreated - so
   it matches the dashboard's design system in every chart.
   Built with DOM nodes (not innerHTML) so labels can't inject markup.
   ------------------------------------------------------------ */
function uniChartTooltip(tctx) {
    const { chart, tooltip } = tctx;
    const canvas = chart.canvas;
    const wrapper = canvas && canvas.parentNode;
    if (!wrapper) return;

    let el = chart._uniTip;
    if (!el) {
        el = document.createElement('div');
        el.className = 'uni-chart-tip';
        if (getComputedStyle(wrapper).position === 'static') wrapper.style.position = 'relative';
        wrapper.appendChild(el);
        chart._uniTip = el;
    }

    if (tooltip.opacity === 0) {
        el.style.opacity = 0;
        return;
    }

    if (tooltip.body) {
        const isLine = chart.config.type === 'line';
        const pickColor = (i) => {
            const lc = tooltip.labelColors[i] || {};
            const dp = tooltip.dataPoints && tooltip.dataPoints[i];
            const ok = (v) => typeof v === 'string' && v && v !== 'transparent' && !/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/.test(v);
            const order = isLine
                ? [lc.borderColor, lc.backgroundColor]
                : [lc.backgroundColor, dp && dp.dataset && dp.dataset.hoverBackgroundColor, lc.borderColor];
            return order.find(ok) || '#4F7CFF';
        };

        el.textContent = '';
        const add = (cls, text, parent) => {
            const n = document.createElement('div');
            n.className = cls;
            n.textContent = text;
            (parent || el).appendChild(n);
            return n;
        };
        (tooltip.title || []).forEach((t) => add('uni-chart-tip-title', t));
        tooltip.body.forEach((b, i) => {
            b.lines.forEach((line) => {
                const row = document.createElement('div');
                row.className = 'uni-chart-tip-row';
                const dot = document.createElement('span');
                dot.className = 'uni-chart-tip-dot';
                dot.style.background = pickColor(i);
                const val = document.createElement('span');
                val.className = 'uni-chart-tip-value';
                val.textContent = String(line).trim();
                row.append(dot, val);
                el.appendChild(row);
            });
        });
        (tooltip.afterBody || []).forEach((t) => add('uni-chart-tip-extra', t));
    }

    // position above the hovered point; flip below when too close to the top
    // edge and clamp horizontally so it never hangs outside the card
    const left0 = canvas.offsetLeft + tooltip.caretX;
    const top0 = canvas.offsetTop + tooltip.caretY;
    el.style.opacity = 1;
    const w = el.offsetWidth, h = el.offsetHeight;
    const maxW = wrapper.clientWidth;
    const half = w / 2 + 6;
    const left = Math.max(half, Math.min(maxW - half, left0));
    const below = tooltip.caretY < h + 20;
    el.classList.toggle('below', below);
    el.style.setProperty('--tip-arrow-x', (left0 - left) + 'px');
    el.style.left = left + 'px';
    el.style.top = top0 + 'px';
}

// Every chart gets the custom tooltip by default (also covers the IIC/NAAC charts)
if (typeof Chart !== 'undefined') {
    Chart.defaults.plugins.tooltip.enabled = false;
    Chart.defaults.plugins.tooltip.external = uniChartTooltip;

    const isDarkTheme = () => (typeof UniversityCharts !== 'undefined' && UniversityCharts.theme === 'dark');

    Chart.register(
        // remove the custom tooltip element together with its chart
        { id: 'uniTipCleanup', afterDestroy(chart) { if (chart._uniTip) { chart._uniTip.remove(); chart._uniTip = null; } } },

        // LINE charts: soft glow under the stroke, dashed crosshair on hover,
        // and the hovered x label turned into a pill (same as the Aqua charts)
        {
            id: 'uniLineFX',
            beforeDatasetDraw(chart, args) {
                if (chart.config.type !== 'line') return;
                const meta = chart.getDatasetMeta(args.index);
                const color = (meta.dataset && meta.dataset.options && meta.dataset.options.borderColor) || '#4F7CFF';
                const ctx = chart.ctx;
                ctx.save();
                if (typeof color === 'string' && color[0] === '#') {
                    ctx.shadowColor = color + '55';
                    ctx.shadowBlur = 12;
                    ctx.shadowOffsetY = 5;
                }
            },
            afterDatasetDraw(chart) {
                if (chart.config.type !== 'line') return;
                chart.ctx.restore();
            },
            afterDatasetsDraw(chart) {
                if (chart.config.type !== 'line') return;
                const active = chart.tooltip && chart.tooltip._active;
                if (!active || !active.length) return;
                const dark = isDarkTheme();
                const { ctx, chartArea } = chart;
                const x = active[0].element.x;
                ctx.save();
                ctx.beginPath();
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 1;
                ctx.strokeStyle = dark ? '#3A3A3A' : '#CBD5E0';
                ctx.moveTo(x, chartArea.top);
                ctx.lineTo(x, chartArea.bottom);
                ctx.stroke();
                ctx.restore();

                // active x-label bubble
                const xScale = chart.scales && chart.scales.x;
                const label = chart.data.labels && chart.data.labels[active[0].index];
                if (!xScale || label === undefined || label === null) return;
                const text = Array.isArray(label) ? label.join(' ') : String(label);
                const size = (xScale.options.ticks.font && xScale.options.ticks.font.size) || 12;
                const family = "'Inter', 'Segoe UI', Arial, sans-serif";
                ctx.save();
                ctx.font = '600 ' + size + 'px ' + family;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const tw = ctx.measureText(text).width;
                const r = Math.max(size / 2 + 7, 14);
                const bw = Math.max(tw + 18, r * 2);
                const cy = xScale.top + (xScale.options.ticks.padding || 8) + r;
                const rx = active[0].element.x - bw / 2, ry = cy - r, rh = r * 2;
                ctx.fillStyle = dark ? '#000' : '#fff';           // blank the default tick text
                ctx.fillRect(rx - 2, ry - 2, bw + 4, rh + 4);
                ctx.beginPath();
                ctx.moveTo(rx + r, ry);
                ctx.arcTo(rx + bw, ry, rx + bw, ry + rh, r);
                ctx.arcTo(rx + bw, ry + rh, rx, ry + rh, r);
                ctx.arcTo(rx, ry + rh, rx, ry, r);
                ctx.arcTo(rx, ry, rx + bw, ry, r);
                ctx.closePath();
                ctx.fillStyle = 'rgba(113,128,150,0.18)';
                ctx.fill();
                ctx.lineWidth = 1.25;
                ctx.strokeStyle = 'rgba(113,128,150,0.55)';
                ctx.stroke();
                ctx.fillStyle = dark ? '#F5F5F5' : '#1A202C';
                ctx.fillText(text, active[0].element.x, cy + 1);
                ctx.restore();
            },
        },

        // single-series VERTICAL bar charts: faint full-height track behind each bar
        {
            id: 'uniBarTrack',
            beforeDatasetsDraw(chart) {
                const cfg = chart.config;
                if (cfg.type !== 'bar' || (chart.options && chart.options.indexAxis === 'y')) return;
                if (chart.data.datasets.length !== 1) return;
                const sc = chart.options && chart.options.scales;
                if (sc && sc.x && sc.x.stacked) return;
                const { ctx, chartArea } = chart;
                const meta = chart.getDatasetMeta(0);
                if (!chartArea || !meta || !meta.data) return;
                ctx.save();
                ctx.fillStyle = isDarkTheme() ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)';
                meta.data.forEach((bar) => {
                    const w = bar.width;
                    if (!w) return;
                    const x = bar.x - w / 2, r = Math.min(10, w / 2);
                    ctx.beginPath();
                    if (ctx.roundRect) ctx.roundRect(x, chartArea.top, w, chartArea.bottom - chartArea.top, r); else ctx.rect(x, chartArea.top, w, chartArea.bottom - chartArea.top);
                    ctx.fill();
                });
                ctx.restore();
            },
        }
    );
}

const UniversityCharts = {

    instances: {},

    palette: {
        blue:   '#4F7CFF',
        blueDark: '#3A63E0',
        green:  '#16C48D',
        greenDark: '#0EA574',
        amber:  '#F5A623',
        amberDark: '#D98A0B',
        red:    '#F4476B',
        redDark: '#D6325A',
        purple: '#8B6CF6',
        purpleDark: '#7451E6',
        teal:   '#14B8A6',
        tealDark: '#0D9488',
        navy:   '#334155',
        orange: '#FF7A45',
        orangeDark: '#E9622B',
        pink:   '#EC4899',
        pinkDark: '#DB2777',
        indigo: '#6366F1',
        indigoDark: '#4F46E5',
        cyan:   '#06B6D4',
        cyanDark: '#0891B2',
    },

    multiColors: [
        '#4F7CFF', '#16C48D', '#F5A623', '#F4476B',
        '#8B6CF6', '#14B8A6', '#FF7A45', '#64748B',
        '#EC4899', '#6366F1', '#06B6D4',
    ],

    // true while redrawing for a theme switch: skip the entrance animation
    instant: false,
    _dur(ms) { return this.instant ? 0 : ms; },

    // Active theme ('light' | 'dark'). Set by the dashboard before every render.
    theme: 'light',

    // Theme-dependent chart chrome (axis text, grid lines, slice borders, tooltip)
    _c() {
        const dark = this.theme === 'dark';
        return dark
            ? { text: '#9B9B9B', grid: '#242424', surface: '#000000',
                tipBg: '#141414', tipText: '#F5F5F5', tipBorder: '#2A2A2A' }
            : { text: '#64748b', grid: 'rgba(15,23,42,0.07)', surface: '#ffffff',
                tipBg: 'rgba(11,18,32,0.96)', tipText: '#ffffff', tipBorder: 'rgba(255,255,255,0.0)' };
    },

    // ─────────────────────────────────────────────────────────────
    // INTERNAL HELPERS
    // ─────────────────────────────────────────────────────────────

    _destroy(id) {
        if (this.instances[id]) {
            this.instances[id].destroy();
            delete this.instances[id];
        }
    },

    _canvas(id) {
        return document.getElementById(id);
    },

    _gradient(ctx, color1, color2, direction = 'vertical') {
        if (direction === 'vertical') {
            const g = ctx.createLinearGradient(0, 0, 0, ctx.canvas.height);
            g.addColorStop(0, color1);
            g.addColorStop(0.6, color2 || color1);
            g.addColorStop(1, color2 ? color2 + 'dd' : color1 + 'dd');
            return g;
        } else {
            const g = ctx.createLinearGradient(0, 0, ctx.canvas.width, 0);
            g.addColorStop(0, color1);
            g.addColorStop(1, color2 || color1);
            return g;
        }
    },

    // Single-hue vertical fade used by the refined bar charts
    _barFill(chart, base) {
        const { ctx, chartArea } = chart;
        if (!chartArea) return base;
        const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
        g.addColorStop(0, base);
        g.addColorStop(1, base + '80');
        return g;
    },

    // Wrap a long label into short lines so axis labels stay horizontal
    _wrapLabel(text, max = 14) {
        const words = String(text || '').split(' ');
        const lines = [];
        let cur = '';
        words.forEach(w => {
            if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; }
            else { cur = (cur + ' ' + w).trim(); }
        });
        if (cur) lines.push(cur);
        return lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join(' ').slice(0, max - 1) + '…'] : lines;
    },

    // Soft fade under a line: strong near the stroke, transparent at the bottom
    _areaFill(chart, hex) {
        const { ctx, chartArea } = chart;
        if (!chartArea) return hex + '26';
        const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
        g.addColorStop(0, hex + '4D');
        g.addColorStop(1, hex + '02');
        return g;
    },

    _initDefaults() {
        if (typeof Chart === 'undefined') {
            console.warn('[UniversityCharts] Chart.js not loaded yet.');
            return false;
        }
        Chart.defaults.font.family = "'Inter', 'Segoe UI', 'Roboto', Arial, sans-serif";
        Chart.defaults.color = this._c().text;
        Chart.defaults.plugins.legend.labels.boxWidth = 12;
        Chart.defaults.plugins.legend.labels.padding = 12;
        Chart.defaults.plugins.legend.labels.font = { size: 12, weight: '500' };
        Chart.defaults.plugins.tooltip.backgroundColor = this._c().tipBg;
        Chart.defaults.plugins.tooltip.titleColor = this._c().tipText;
        Chart.defaults.plugins.tooltip.bodyColor = this._c().tipText;
        Chart.defaults.plugins.tooltip.borderColor = this._c().tipBorder;
        Chart.defaults.plugins.tooltip.borderWidth = 1;
        Chart.defaults.plugins.tooltip.padding = 14;
        Chart.defaults.plugins.tooltip.cornerRadius = 12;
        Chart.defaults.plugins.tooltip.titleFont = { size: 13, weight: '600' };
        Chart.defaults.plugins.tooltip.bodyFont  = { size: 12 };
        Chart.defaults.plugins.tooltip.boxPadding = 4;
        Chart.defaults.plugins.tooltip.usePointStyle = true;
        Chart.defaults.plugins.tooltip.enabled = false;
        Chart.defaults.plugins.tooltip.external = uniChartTooltip;
        // ── modern look shared by every chart ──
        const cc = this._c();
        Chart.defaults.scale.border.display = false;           // no axis lines
        Chart.defaults.scale.border.dash = [4, 4];             // dashed grid lines
        Chart.defaults.scale.grid.color = cc.grid;
        Chart.defaults.scale.grid.tickLength = 0;
        Chart.defaults.scale.ticks.padding = 8;
        Chart.defaults.scale.ticks.font = { size: 11.5, weight: '500' };
        Chart.defaults.interaction = { mode: 'index', intersect: false };
        Chart.defaults.plugins.legend.labels.usePointStyle = true;
        Chart.defaults.plugins.legend.labels.pointStyle = 'circle';
        Chart.defaults.plugins.legend.labels.boxWidth = 8;
        Chart.defaults.plugins.legend.labels.boxHeight = 8;
        Chart.defaults.plugins.legend.labels.padding = 16;
        Chart.defaults.elements.bar.borderSkipped = false;
        Chart.defaults.elements.arc.borderRadius = 6;          // softly rounded doughnut slices
        Chart.defaults.elements.arc.hoverOffset = 10;
        Chart.defaults.elements.point.hoverBorderWidth = 2;
        Chart.defaults.responsive = true;
        Chart.defaults.maintainAspectRatio = false;
        return true;
    },

    // ─────────────────────────────────────────────────────────────
    // 1. MONTHLY FEE COLLECTION TREND (Bar with animation)
    // ─────────────────────────────────────────────────────────────
    renderFeeTrend(feeMonthly, onDrillDown, canvasId) {
        const id = canvasId || 'uni-fee-trend-chart';
        const canvas = this._canvas(id);
        if (!canvas || !feeMonthly.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const labels = feeMonthly.map(m => m.label);
        const values = feeMonthly.map(m => m.value);

        this.instances[id] = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Fee Collection',
                    data: values,
                    borderColor: this.palette.green,
                    backgroundColor: (context) => this._areaFill(context.chart, this.palette.green),
                    fill: true,
                    borderWidth: 2.75,
                    cubicInterpolationMode: 'monotone',   // smooth, never dips below zero
                    pointRadius: 0,
                    pointHoverRadius: 6,
                    pointHitRadius: 18,
                    pointHoverBackgroundColor: this.palette.green,
                    pointHoverBorderColor: '#fff',
                    pointHoverBorderWidth: 2.5,
                }]
            },
            options: {
                layout: { padding: { top: 14, right: 6 } },
                responsive: true,
                maintainAspectRatio: false,
                animation: {
                    duration: this._dur(1300),
                    easing: 'easeOutQuart',
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                let value = ctx.parsed.y;
                                let formatted;
                                if (value >= 10000000) formatted = '₹ ' + (value/10000000).toFixed(2) + ' Cr';
                                else if (value >= 100000) formatted = '₹ ' + (value/100000).toFixed(2) + ' L';
                                else if (value >= 1000) formatted = '₹ ' + (value/1000).toFixed(2) + ' K';
                                else formatted = '₹ ' + value;
                                return onDrillDown ? formatted + ' — click to view' : formatted;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        suggestedMax: (Math.max(0, ...values) || 1) * 1.35,
                        grid: { color: this._c().grid, drawBorder: false },
                        ticks: {
                            callback: (value) => {
                                if (value >= 10000000) return '₹' + (value/10000000).toFixed(1) + 'Cr';
                                if (value >= 100000) return '₹' + (value/100000).toFixed(1) + 'L';
                                if (value >= 1000) return '₹' + (value/1000).toFixed(1) + 'K';
                                return '₹' + value;
                            }
                        }
                    },
                    x: {
                        grid: { display: false },
                        ticks: { font: { size: 11, weight: '500' } }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        const month = feeMonthly[index];
                        if (month) {
                            onDrillDown(month.label, month.date_start, month.date_end);
                        }
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 2. SEMESTER ADMISSIONS TREND (Bar)
    // ─────────────────────────────────────────────────────────────
    renderSemesterAdmissions(semData, onDrillDown) {
        const id = 'uni-semester-chart';
        const canvas = this._canvas(id);
        if (!canvas || !semData.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: semData.map(s => s.label),
                datasets: [{
                    label: 'Student Registrations',
                    data: semData.map(s => s.value),
                    backgroundColor: (context) => this._barFill(context.chart, this.palette.blue),
                    hoverBackgroundColor: this.palette.blueDark,
                    borderWidth: 0,
                    borderRadius: { topLeft: 10, topRight: 10, bottomLeft: 0, bottomRight: 0 },
                    borderSkipped: false,
                    maxBarThickness: 44,
                    barPercentage: 0.6,
                    categoryPercentage: 0.8,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: {
                    duration: this._dur(1300),
                    easing: 'easeOutQuart',
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const sem = semData[ctx.dataIndex];
                                const suffix = onDrillDown ? ' — click to view' : '';
                                return `${ctx.parsed.y} students${suffix}`;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: { color: this._c().grid },
                        border: { display: false, dash: [4, 4] },
                        ticks: { stepSize: 1, padding: 8 }
                    },
                    x: { grid: { display: false }, border: { display: false }, ticks: { padding: 6, font: { weight: '500' } } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        const sem = semData[index];
                        if (sem) {
                            onDrillDown(sem.id, sem.label, sem.value);
                        }
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 3. DEPARTMENT STUDENT DISTRIBUTION (Doughnut with animation)
    // ─────────────────────────────────────────────────────────────
    renderDepartmentDistribution(deptStats, onDrillDown) {
        const id = 'uni-department-chart';
        const canvas = this._canvas(id);
        if (!canvas || !deptStats.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        // Store deptStats on the canvas for external access
        canvas._deptStats = deptStats;

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: deptStats.map(d => d.name),
                datasets: [{
                    data: deptStats.map(d => d.students),
                    backgroundColor: this.multiColors.slice(0, deptStats.length),
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 15,
                    spacing: 4,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                layout: { padding: { top: 30, bottom: 30, left: 26, right: 6 } },
                cutout: '65%',
                animation: {
                    animateRotate: true,
                    animateScale: true,
                    duration: this._dur(1300),
                    easing: 'easeOutQuart',
                },
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: this._c().text,
                            padding: 16,
                            usePointStyle: true,
                            pointStyle: 'circle',
                            generateLabels(chart) {
                                const data = chart.data;
                                const total = data.datasets[0].data.reduce((a, b) => a + b, 0);
                                return data.labels.map((label, i) => ({
                                    text: `${label} (${data.datasets[0].data[i]})`,
                                    fillStyle: data.datasets[0].backgroundColor[i],
                                    strokeStyle: UniversityCharts._c().surface,
                                    lineWidth: 2,
                                    hidden: false,
                                    fontColor: UniversityCharts._c().text,
                                    index: i,
                                    pointStyle: 'circle',
                                }));
                            }
                        },
                        onClick: (e, legendItem, legend) => {
                            const index = legendItem.index;
                            const dept = deptStats[index];
                            if (dept && onDrillDown) {
                                onDrillDown(dept.id, dept.name, dept.students);
                            }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                                const value = ctx.parsed;
                                const percentage = ((value / total) * 100).toFixed(1);
                                return `${ctx.label}: ${value} students (${percentage}%) — click to view`;
                            }
                        }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        const dept = deptStats[index];
                        if (dept) {
                            onDrillDown(dept.id, dept.name, dept.students);
                        }
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 4. DEPARTMENT PLACEMENT % (Horizontal Bar)
    // ─────────────────────────────────────────────────────────────
    renderPlacementChart(deptStats, onDrillDown) {
        const id = 'uni-placement-chart';
        const canvas = this._canvas(id);
        if (!canvas || !deptStats.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: deptStats.map(d => d.name),
                datasets: [{
                    label: 'Placement Rate',
                    data: deptStats.map(d => d.placement_rate),
                    backgroundColor: (context) => {
                        const value = context.raw;
                        if (value >= 80) return this.palette.green;
                        if (value >= 60) return this.palette.blue;
                        if (value >= 40) return this.palette.amber;
                        if (value >= 20) return this.palette.orange;
                        return this.palette.red;
                    },
                    borderRadius: 8,
                    barPercentage: 0.8,
                    categoryPercentage: 0.9,
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.parsed.x}% placement rate${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                scales: {
                    x: {
                        beginAtZero: true, max: 100, grid: { color: this._c().grid },
                        ticks: { callback: (v) => v + '%', stepSize: 20 }
                    },
                    y: { grid: { display: false }, ticks: { font: { weight: '600' } } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const dept = deptStats[elements[0].index];
                        if (dept) onDrillDown(dept.id, dept.name, 'placed');
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 5. PROGRAM DISTRIBUTION (Pie)
    // ─────────────────────────────────────────────────────────────
    renderProgramChart(programDist, onDrillDown) {
        const id = 'uni-program-chart';
        const canvas = this._canvas(id);
        if (!canvas || !programDist || !programDist.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        this.instances[id] = new Chart(ctx, {
            type: 'pie',
            data: {
                labels: programDist.map(p => p.name),
                datasets: [{
                    data: programDist.map(p => p.count),
                    backgroundColor: this.multiColors.slice(0, programDist.length),
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 15,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: {
                    animateRotate: true,
                    animateScale: true,
                    duration: this._dur(1300),
                },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text,
                            padding: 16,
                            usePointStyle: true,
                            pointStyle: 'circle',
                        },
                        onClick: (e, legendItem, legend) => {
                            const index = legendItem.index;
                            const prog = programDist[index];
                            if (prog && onDrillDown) {
                                onDrillDown(prog.id, prog.name, prog.count);
                            }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                                const percentage = ((ctx.parsed / total) * 100).toFixed(1);
                                return `${ctx.label}: ${ctx.parsed} students (${percentage}%) — click to view`;
                            }
                        }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        const prog = programDist[index];
                        if (prog) {
                            onDrillDown(prog.id, prog.name, prog.count);
                        }
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 6. FACULTY STATUS (Doughnut)
    // ─────────────────────────────────────────────────────────────
    renderFacultyStatus(faculty, onDrillDown) {
        const id = 'uni-faculty-status-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const present = faculty.present_today || 0;
        const onLeave = faculty.on_leave || 0;
        const total   = faculty.total || 0;
        const absent  = Math.max(0, total - present - onLeave);
        const statuses = ['present', 'on_leave', 'absent'];

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Present', 'On Leave', 'Absent'],
                datasets: [{
                    data: [present, onLeave, absent],
                    backgroundColor: [this.palette.green, this.palette.amber, this.palette.red],
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 10,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                animation: {
                    animateRotate: true,
                    animateScale: true,
                    duration: this._dur(1300),
                },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text,
                            padding: 16,
                            usePointStyle: true,
                            pointStyle: 'circle',
                        },
                        onClick: (e, legendItem, legend) => {
                            if (onDrillDown) onDrillDown(statuses[legendItem.index], legendItem.text);
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.label}: ${ctx.parsed} faculty${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        onDrillDown(statuses[index], ['Present', 'On Leave', 'Absent'][index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 7. HOSTEL OCCUPANCY (Doughnut)
    // ─────────────────────────────────────────────────────────────
    renderHostelOccupancy(hostel, onDrillDown) {
        const id = 'uni-hostel-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const occupied = hostel.occupied_beds || 0;
        const vacant   = Math.max(0, (hostel.total_beds || hostel.total_rooms || 0) - occupied);
        const sliceKeys = ['occupied', 'vacant'];

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Occupied', 'Vacant'],
                datasets: [{
                    data: [occupied, vacant],
                    backgroundColor: [this.palette.teal, this.palette.navy + '20'],
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 10,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                animation: { animateRotate: true, animateScale: true, duration: this._dur(1300) },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text, padding: 16, usePointStyle: true, pointStyle: 'circle' },
                        onClick: (e, legendItem) => {
                            if (onDrillDown) onDrillDown(sliceKeys[legendItem.index], legendItem.text);
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.label}: ${ctx.parsed} rooms${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        onDrillDown(sliceKeys[elements[0].index], ['Occupied', 'Vacant'][elements[0].index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 8. LIBRARY ACTIVITY (Bar)
    // ─────────────────────────────────────────────────────────────
    renderLibraryChart(library, onDrillDown) {
        const id = 'uni-library-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');
        const barKeys = ['total', 'issued', 'overdue'];

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['Total Books', 'Currently Issued', 'Overdue'],
                datasets: [{
                    label: 'Books',
                    data: [
                        library.total_books  || 0,
                        library.books_issued || 0,
                        library.overdue      || 0,
                    ],
                    backgroundColor: [
                        this.palette.blue,
                        this.palette.green,
                        this.palette.red,
                    ],
                    borderRadius: 8,
                    barPercentage: 0.6,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.parsed.y} books${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: true, grid: { color: this._c().grid }, ticks: { stepSize: 1 } },
                    x: { grid: { display: false } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        onDrillDown(barKeys[elements[0].index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // FA-2. DEPARTMENT-WISE AVG CGPA (Bar)
    // ─────────────────────────────────────────────────────────────
    renderFacultyCgpaChart(deptStats, onDrillDown) {
        const id = 'uni-faculty-cgpa-chart';
        const canvas = this._canvas(id);
        if (!canvas || !deptStats || !deptStats.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: deptStats.map(d => this._wrapLabel(d.name)),
                datasets: [{
                    label: 'Avg CGPA',
                    data: deptStats.map(d => d.avg_cgpa || 0),
                    backgroundColor: (context) => this._barFill(context.chart, this.palette.teal),
                    hoverBackgroundColor: this.palette.tealDark,
                    borderWidth: 0,
                    borderRadius: { topLeft: 10, topRight: 10, bottomLeft: 0, bottomRight: 0 },
                    borderSkipped: false,
                    maxBarThickness: 44,
                    barPercentage: 0.6,
                    categoryPercentage: 0.8,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: {
                        title: (items) => deptStats[items[0].dataIndex].name,
                        label: (c) => `Avg CGPA: ${c.parsed.y.toFixed(1)}${onDrillDown ? ' — click to view students' : ''}`
                    } }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 10,
                        grid: { color: this._c().grid },
                        border: { display: false, dash: [4, 4] },
                        ticks: { stepSize: 2, padding: 8 }
                    },
                    x: { grid: { display: false }, border: { display: false },
                         ticks: { padding: 6, maxRotation: 0, minRotation: 0, autoSkip: false, font: { size: 11, weight: '500' } } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        const dept = deptStats[index];
                        if (dept) onDrillDown(dept.id, dept.name, dept.avg_cgpa);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // FA-3. FACULTY DESIGNATION BREAKDOWN (Doughnut)
    // ─────────────────────────────────────────────────────────────
    renderFacultyDesignationChart(faculty, onDrillDown) {
        const id = 'uni-faculty-designation-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const data = (faculty.designation_breakdown || []).filter(d => d.value > 0);
        if (!data.length) return;

        const labels = data.map(d => d.label);
        const values = data.map(d => d.value);

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: this.multiColors.slice(0, labels.length),
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 10,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '65%',
                animation: { animateRotate: true, animateScale: true, duration: this._dur(1300) },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text,
                            padding: 14,
                            usePointStyle: true,
                            pointStyle: 'circle',
                            generateLabels(chart) {
                                return chart.data.labels.map((label, i) => ({
                                    text: `${label} (${chart.data.datasets[0].data[i]})`,
                                    fillStyle: chart.data.datasets[0].backgroundColor[i],
                                    strokeStyle: UniversityCharts._c().surface,
                                    lineWidth: 2,
                                    hidden: false,
                                    fontColor: UniversityCharts._c().text,
                                    index: i,
                                    pointStyle: 'circle',
                                }));
                            }
                        },
                        onClick: (e, legendItem) => {
                            if (onDrillDown) onDrillDown(data[legendItem.index].id, data[legendItem.index].label);
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (c) => ` ${c.label}: ${c.parsed} faculty${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        onDrillDown(data[index].id, data[index].label);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // HO-2. HOSTEL ROOMS SUMMARY (Bar)
    // ─────────────────────────────────────────────────────────────
    renderHostelRoomsChart(hostel, onDrillDown) {
        const id = 'uni-hostel-rooms-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const total    = hostel.total_rooms    || 0;
        const occupied = hostel.occupied_beds || 0;
        const vacant   = Math.max(0, total - occupied);
        const barKeys  = ['total', 'occupied', 'vacant'];

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['Total Rooms', 'Occupied', 'Vacant'],
                datasets: [{
                    label: 'Rooms',
                    data: [total, occupied, vacant],
                    backgroundColor: [this.palette.blue, this.palette.teal, this.palette.amber],
                    borderRadius: 8,
                    barPercentage: 0.55,
                    categoryPercentage: 0.7,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (c) => `${c.parsed.y} rooms${onDrillDown ? ' — click to view' : ''}` } }
                },
                scales: {
                    y: { beginAtZero: true, grid: { color: this._c().grid }, ticks: { stepSize: 1 } },
                    x: { grid: { display: false } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        onDrillDown(barKeys[elements[0].index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // HO-3. HOSTEL COMPLAINTS STATUS (Doughnut)
    // ─────────────────────────────────────────────────────────────
    renderHostelComplaintsChart(hostel, onDrillDown) {
        const id = 'uni-hostel-complaints-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const breakdown = (hostel.complaints_breakdown || []).filter(d => d.value > 0);
        if (!breakdown.length) return;

        const labels = breakdown.map(d => d.label);
        const values = breakdown.map(d => d.value);

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: [this.palette.red, this.palette.amber, this.palette.green, this.palette.blue, this.palette.teal],
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 10,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '65%',
                animation: { animateRotate: true, animateScale: true, duration: this._dur(1300) },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text,
                            padding: 14,
                            usePointStyle: true,
                            pointStyle: 'circle',
                            generateLabels(chart) {
                                return chart.data.labels.map((label, i) => ({
                                    text: `${label} (${chart.data.datasets[0].data[i]})`,
                                    fillStyle: chart.data.datasets[0].backgroundColor[i],
                                    strokeStyle: UniversityCharts._c().surface,
                                    lineWidth: 2,
                                    hidden: false,
                                    fontColor: UniversityCharts._c().text,
                                    index: i,
                                    pointStyle: 'circle',
                                }));
                            }
                        },
                        onClick: (e, legendItem) => {
                            if (onDrillDown) onDrillDown(breakdown[legendItem.index].key, breakdown[legendItem.index].label);
                        }
                    },
                    tooltip: { callbacks: { label: (c) => ` ${c.label}: ${c.parsed} complaints${onDrillDown ? ' — click to view' : ''}` } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        onDrillDown(breakdown[index].key, breakdown[index].label);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // LI-2. BOOKS STATUS DOUGHNUT (Available / Issued / Overdue)
    // ─────────────────────────────────────────────────────────────
    renderLibraryStatusChart(library, onDrillDown) {
        const id = 'uni-library-status-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const issued   = library.books_issued || 0;
        const overdue  = library.overdue      || 0;
        const total    = library.total_books  || 0;
        const available = Math.max(0, total - issued - overdue);

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Available', 'Issued', 'Overdue'],
                datasets: [{
                    data: [available, issued, overdue],
                    backgroundColor: [this.palette.green, this.palette.blue, this.palette.red],
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 12,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '65%',
                animation: { animateRotate: true, animateScale: true, duration: this._dur(1300) },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text,
                            padding: 14,
                            usePointStyle: true,
                            pointStyle: 'circle',
                            generateLabels(chart) {
                                const d = chart.data;
                                return d.labels.map((label, i) => ({
                                    text: `${label} (${d.datasets[0].data[i]})`,
                                    fillStyle: d.datasets[0].backgroundColor[i],
                                    strokeStyle: UniversityCharts._c().surface,
                                    lineWidth: 2,
                                    hidden: false,
                                    fontColor: UniversityCharts._c().text,
                                    index: i,
                                    pointStyle: 'circle',
                                }));
                            }
                        },
                        onClick: (e, legendItem) => {
                            const keys = ['available', 'issued', 'overdue'];
                            if (onDrillDown) onDrillDown(keys[legendItem.index]);
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (c) => {
                                const total = c.dataset.data.reduce((a, b) => a + b, 0);
                                const pct = total ? ((c.parsed / total) * 100).toFixed(1) : 0;
                                return ` ${c.label}: ${c.parsed} books (${pct}%)`;
                            }
                        }
                    }
                }
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // PL-2. PLACEMENT SUMMARY DOUGHNUT (Placed vs Not Placed)
    // ─────────────────────────────────────────────────────────────
    renderPlacementSummaryChart(overview, onDrillDown) {
        const id = 'uni-placement-summary-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const placed    = overview.students_placed || 0;
        const total     = overview.total_students  || 0;
        const notPlaced = Math.max(0, total - placed);
        const sliceKeys = ['placed', 'not_placed'];

        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Placed', 'Not Yet Placed'],
                datasets: [{
                    data: [placed, notPlaced],
                    backgroundColor: [this.palette.green, this.palette.navy + '30'],
                    borderWidth: 3,
                    borderColor: this._c().surface,
                    hoverOffset: 12,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                animation: { animateRotate: true, animateScale: true, duration: this._dur(1300) },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text, padding: 14, usePointStyle: true, pointStyle: 'circle' },
                        onClick: (e, legendItem) => {
                            if (onDrillDown) onDrillDown(null, null, sliceKeys[legendItem.index]);
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (c) => {
                                const total = c.dataset.data.reduce((a, b) => a + b, 0);
                                const pct = total ? ((c.parsed / total) * 100).toFixed(1) : 0;
                                return ` ${c.label}: ${c.parsed} students (${pct}%)${onDrillDown ? ' — click to view' : ''}`;
                            }
                        }
                    }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        onDrillDown(null, null, sliceKeys[elements[0].index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // PL-3. PLACED VS TOTAL STUDENTS PER DEPT (Stacked Bar)
    // ─────────────────────────────────────────────────────────────
    renderPlacementStackedChart(deptStats, onDrillDown) {
        const id = 'uni-placement-stacked-chart';
        const canvas = this._canvas(id);
        if (!canvas || !deptStats || !deptStats.length) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const labels    = deptStats.map(d => d.name);
        const placed    = deptStats.map(d => Math.round((d.placement_rate || 0) / 100 * (d.students || 0)));
        const notPlaced = deptStats.map((d, i) => Math.max(0, (d.students || 0) - placed[i]));

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Placed',
                        data: placed,
                        backgroundColor: this.palette.green,
                        borderRadius: { topLeft: 0, topRight: 0, bottomLeft: 6, bottomRight: 6 },
                        stack: 'students',
                    },
                    {
                        label: 'Not Yet Placed',
                        data: notPlaced,
                        backgroundColor: this.palette.navy + '25',
                        borderRadius: { topLeft: 6, topRight: 6, bottomLeft: 0, bottomRight: 0 },
                        stack: 'students',
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text, padding: 14, usePointStyle: true, pointStyle: 'circle' }
                    },
                    tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.parsed.y} students${onDrillDown ? ' — click to view' : ''}` } }
                },
                scales: {
                    y: { beginAtZero: true, stacked: true, grid: { color: this._c().grid }, ticks: { stepSize: 1 } },
                    x: { stacked: true, grid: { display: false }, ticks: { font: { weight: '600' } } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const el = elements[0];
                        const dept = deptStats[el.index];
                        const sliceKey = el.datasetIndex === 0 ? 'placed' : 'not_placed';
                        if (dept) onDrillDown(dept.id, dept.name, sliceKey);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 9. EXAMINATION STATUS (Bar)
    // ─────────────────────────────────────────────────────────────
    renderExamsChart(exams, onDrillDown) {
        const id = 'uni-exams-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');

        const examKeys = ['active_exams', 'hall_tickets', 'results_published', 'revaluations'];

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['Active Exams', 'Hall Tickets', 'Results Published', 'Revaluations'],
                datasets: [{
                    label: 'Count',
                    data: [
                        exams.active_exams      || 0,
                        exams.hall_tickets      || 0,
                        exams.results_published || 0,
                        exams.revaluations      || 0,
                    ],
                    backgroundColor: [
                        this.palette.blue,
                        this.palette.green,
                        this.palette.amber,
                        this.palette.orange,
                    ],
                    borderRadius: 8,
                    barPercentage: 0.55,
                    categoryPercentage: 0.8,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.label}: ${ctx.parsed.y}${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: { color: this._c().grid },
                        ticks: { stepSize: 1 }
                    },
                    x: { grid: { display: false } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        onDrillDown(examKeys[elements[0].index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // 10. TRANSPORT OVERVIEW (Bar)
    // ─────────────────────────────────────────────────────────────
    renderTransportChart(overview, onDrillDown) {
        const id = 'uni-transport-chart';
        const canvas = this._canvas(id);
        if (!canvas) return;

        this._destroy(id);
        const ctx = canvas.getContext('2d');
        const barKeys = ['vehicles', 'routes', 'students'];

        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['Total Vehicles', 'Active Routes', 'Students Using Transport'],
                datasets: [{
                    label: 'Count',
                    data: [
                        overview.total_vehicles      || 0,
                        overview.active_routes       || 0,
                        overview.transport_students  || 0,
                    ],
                    backgroundColor: [
                        this.palette.blue,
                        this.palette.green,
                        this.palette.orange,
                    ],
                    borderRadius: 8,
                    barPercentage: 0.55,
                    categoryPercentage: 0.8,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1300), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.parsed.y}${onDrillDown ? ' — click to view' : ''}`
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: true, grid: { color: this._c().grid }, ticks: { stepSize: 1 } },
                    x: { grid: { display: false } }
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        onDrillDown(barKeys[elements[0].index]);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            }
        });
    },

    // ─────────────────────────────────────────────────────────────
    // MASTER RENDER
    // ─────────────────────────────────────────────────────────────

    // ─────────────────────────────────────────────────────────────
    // ASSET: Assets by Category (Doughnut)
    // ─────────────────────────────────────────────────────────────
    renderAssetsByCategory(data, onDrillDown) {
        const id = 'uni-asset-category-chart';
        const canvas = this._canvas(id);
        if (!canvas || !data || !data.length) return;
        this._destroy(id);
        const ctx = canvas.getContext('2d');
        this.instances[id] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: data.map(d => d.label),
                datasets: [{
                    data: data.map(d => d.value),
                    backgroundColor: [
                        this.palette.blue, this.palette.green, this.palette.amber,
                        this.palette.purple, this.palette.teal, this.palette.red,
                        this.palette.orange, this.palette.indigo,
                    ],
                    borderWidth: 2,
                    borderColor: this._c().surface,
                    hoverOffset: 8,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1100), easing: 'easeOutQuart' },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: this._c().text,
                            padding: 16,
                            usePointStyle: true,
                            generateLabels(chart) {
                                return chart.data.labels.map((label, i) => ({
                                    text: `${label} (${chart.data.datasets[0].data[i]})`,
                                    fillStyle: chart.data.datasets[0].backgroundColor[i],
                                    strokeStyle: UniversityCharts._c().surface,
                                    lineWidth: 2,
                                    hidden: false,
                                    fontColor: UniversityCharts._c().text,
                                    index: i,
                                    pointStyle: 'circle',
                                }));
                            }
                        },
                        onClick: (e, legendItem) => {
                            if (onDrillDown) onDrillDown(data[legendItem.index].id, data[legendItem.index].label);
                        }
                    },
                    tooltip: { callbacks: { label: (c) => ` ${c.label}: ${c.parsed} assets${onDrillDown ? ' — click to view' : ''}` } },
                },
                cutout: '60%',
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        onDrillDown(data[index].id, data[index].label);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            },
        });
    },

    // ─────────────────────────────────────────────────────────────
    // ASSET: Asset State Breakdown (Bar)
    // ─────────────────────────────────────────────────────────────
    renderAssetStateChart(data, onDrillDown) {
        const id = 'uni-asset-state-chart';
        const canvas = this._canvas(id);
        if (!canvas || !data || !data.length) return;
        this._destroy(id);
        const ctx = canvas.getContext('2d');
        const colors = {
            active: this.palette.green, draft: this.palette.blue,
            under_maintenance: this.palette.amber, transferred: this.palette.teal,
            audited: this.palette.indigo,
        };
        this.instances[id] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: data.map(d => d.label),
                datasets: [{
                    label: 'Assets',
                    data: data.map(d => d.value),
                    backgroundColor: data.map(d => colors[d.key] || this.palette.blue),
                    borderRadius: 8,
                    barPercentage: 0.6,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: this._dur(1100), easing: 'easeOutQuart' },
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (c) => `${c.parsed.y} assets${onDrillDown ? ' — click to view' : ''}` } }
                },
                scales: {
                    y: { beginAtZero: true, ticks: { stepSize: 1 },
                         grid: { color: this._c().grid } },
                    x: { grid: { display: false } },
                },
                onClick: (event, elements) => {
                    if (elements.length > 0 && onDrillDown) {
                        const index = elements[0].index;
                        onDrillDown(data[index].key, data[index].label);
                    }
                },
                onHover: (event, elements) => {
                    event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                },
            },
        });
    },

    renderAll(state, onDeptDrillDown, onProgramDrillDown, onFeeDrillDown, onSemDrillDown, onFacultyStatusDD, onCgpaDD, onDesignationDD, onExamDD, onAssetCatDD, onAssetStateDD, onHostelOccDD, onHostelRoomsDD, onComplaintDD, onLibActivityDD, onLibStatusDD, onPlacementDeptDD, onPlacementSumDD, onPlacementStackDD, onTransportDD) {
        if (!this._initDefaults()) return;

        // Fee trend
        if (state.feeCollectionMonthly && state.feeCollectionMonthly.length) {
            this.renderFeeTrend(state.feeCollectionMonthly, onFeeDrillDown);
        }

        // Semester admissions
        if (state.semesterAdmissions && state.semesterAdmissions.length) {
            this.renderSemesterAdmissions(state.semesterAdmissions, onSemDrillDown);
        }

        // Department charts (overview)
        if (state.departmentStats && state.departmentStats.length) {
            this.renderDepartmentDistribution(state.departmentStats, onDeptDrillDown);
        }

        // Program pie
        if (state.students && state.students.program_distribution) {
            this.renderProgramChart(state.students.program_distribution, onProgramDrillDown);
        }

        // Faculty doughnut
        if (state.faculty && state.faculty.total) {
            this.renderFacultyStatus(state.faculty, onFacultyStatusDD);
            this.renderFacultyDesignationChart(state.faculty, onDesignationDD);
        }
        if (state.departmentStats && state.departmentStats.length) {
            this.renderFacultyCgpaChart(state.departmentStats, onCgpaDD);
        }

        // Hostel doughnut
        if (state.hostel && state.hostel.total_rooms) {
            this.renderHostelOccupancy(state.hostel, onHostelOccDD);
            this.renderHostelRoomsChart(state.hostel, onHostelRoomsDD);
            this.renderHostelComplaintsChart(state.hostel, onComplaintDD);
        }

        // Library bar
        if (state.library) {
            this.renderLibraryChart(state.library, onLibActivityDD);
            this.renderLibraryStatusChart(state.library, onLibStatusDD);
        }

        // Placement charts
        if (state.departmentStats && state.departmentStats.length) {
            this.renderPlacementChart(state.departmentStats, onPlacementDeptDD);
            this.renderPlacementStackedChart(state.departmentStats, onPlacementStackDD);
        }
        if (state.overview) {
            this.renderPlacementSummaryChart(state.overview, onPlacementSumDD);
        }

        // Exams bar
        if (state.exams) {
            this.renderExamsChart(state.exams, onExamDD);
        }

        // Transport bar
        if (state.overview) {
            this.renderTransportChart(state.overview, onTransportDD);
        }

        // Asset charts
        if (state.assets?.charts) {
            this.renderAssetsByCategory(state.assets.charts.by_category || [], onAssetCatDD);
            this.renderAssetStateChart(state.assets.charts.by_state || [], onAssetStateDD);
        }
    },

    // ─────────────────────────────────────────────────────────────
    // Re-render only charts visible in the active module
    // ─────────────────────────────────────────────────────────────
    renderForModule(module, state, onDeptDrillDown, onProgramDrillDown, onFeeDrillDown, onSemDrillDown, onFacultyStatusDD, onCgpaDD, onDesignationDD, onExamDD, onAssetCatDD, onAssetStateDD, onHostelOccDD, onHostelRoomsDD, onComplaintDD, onLibActivityDD, onLibStatusDD, onPlacementDeptDD, onPlacementSumDD, onPlacementStackDD, onTransportDD) {
        if (!this._initDefaults()) return;

        setTimeout(() => {
            switch (module) {
                case 'overview':
                    if (state.feeCollectionMonthly?.length)
                        this.renderFeeTrend(state.feeCollectionMonthly, onFeeDrillDown);
                    if (state.departmentStats?.length)
                        this.renderDepartmentDistribution(state.departmentStats, onDeptDrillDown);
                    break;

                case 'students':
                    if (state.semesterAdmissions?.length)
                        this.renderSemesterAdmissions(state.semesterAdmissions, onSemDrillDown);
                    if (state.students?.program_distribution)
                        this.renderProgramChart(state.students.program_distribution, onProgramDrillDown);
                    break;

                case 'faculty':
                    if (state.faculty?.total) {
                        this.renderFacultyStatus(state.faculty, onFacultyStatusDD);
                        this.renderFacultyDesignationChart(state.faculty, onDesignationDD);
                    }
                    if (state.departmentStats?.length)
                        this.renderFacultyCgpaChart(state.departmentStats, onCgpaDD);
                    break;

                case 'fees':
                    if (state.feeCollectionMonthly?.length)
                        this.renderFeeTrend(state.feeCollectionMonthly, onFeeDrillDown);
                    break;

                case 'exams':
                    if (state.exams)
                        this.renderExamsChart(state.exams, onExamDD);
                    break;

                case 'hostel':
                    if (state.hostel?.total_rooms) {
                        this.renderHostelOccupancy(state.hostel, onHostelOccDD);
                        this.renderHostelRoomsChart(state.hostel, onHostelRoomsDD);
                        this.renderHostelComplaintsChart(state.hostel, onComplaintDD);
                    }
                    break;

                case 'library':
                    if (state.library) {
                        this.renderLibraryChart(state.library, onLibActivityDD);
                        this.renderLibraryStatusChart(state.library, onLibStatusDD);
                    }
                    break;

                case 'placement':
                    if (state.departmentStats?.length) {
                        this.renderPlacementChart(state.departmentStats, onPlacementDeptDD);
                        this.renderPlacementStackedChart(state.departmentStats, onPlacementStackDD);
                    }
                    if (state.overview)
                        this.renderPlacementSummaryChart(state.overview, onPlacementSumDD);
                    break;

                case 'transport':
                    if (state.overview)
                        this.renderTransportChart(state.overview, onTransportDD);
                    break;

                case 'assets':
                    if (state.assets?.charts) {
                        this.renderAssetsByCategory(state.assets.charts.by_category || [], onAssetCatDD);
                        this.renderAssetStateChart(state.assets.charts.by_state || [], onAssetStateDD);
                    }
                    break;
            }
        }, 100);
    },

    destroyAll() {
        Object.keys(this.instances).forEach(id => this._destroy(id));
    },

    exportChart(chartId, filename) {
        const chart = this.instances[chartId];
        if (chart) {
            const a = document.createElement('a');
            a.href = chart.toBase64Image();
            a.download = filename || chartId + '.png';
            a.click();
        }
    },
};

export { UniversityCharts };