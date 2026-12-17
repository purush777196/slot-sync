(function () {
  'use strict';

  const chartInstances = new Map();

  function getThemeColors() {
    const s = getComputedStyle(document.documentElement);
    return {
      text: s.getPropertyValue('--text').trim() || '#1e293b',
      muted: s.getPropertyValue('--text-muted').trim() || '#64748b',
      border: s.getPropertyValue('--border').trim() || '#e2e8f0',
      primary: s.getPropertyValue('--primary').trim() || '#2563eb',
      success: s.getPropertyValue('--success').trim() || '#16a34a',
      warning: s.getPropertyValue('--warning').trim() || '#f59e0b',
      danger: s.getPropertyValue('--danger').trim() || '#dc2626',
    };
  }

  function destroyChart(id) {
    const inst = chartInstances.get(id);
    if (inst && typeof inst.destroy === 'function') inst.destroy();
    chartInstances.delete(id);
  }

  function renderSvgFallback(canvas, config) {
    const parent = canvas.parentElement;
    if (!parent) return;
    const labels = config.data?.labels || [];
    const values = config.data?.datasets?.[0]?.data || [];
    const maxVal = Math.max(1, ...values.map(v => Math.abs(Number(v) || 0)));
    const colors = getThemeColors();
    const w = 460;
    const h = 210;
    const bw = labels.length ? Math.max(8, Math.floor((w - 40) / labels.length) - 4) : 20;

    const bars = values.slice(0, 24).map((val, i) => {
      const n = Math.max(0, Number(val) || 0);
      const bh = Math.round((n / maxVal) * (h - 40));
      const x = 20 + i * (bw + 4);
      const y = h - 20 - bh;
      return `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="${colors.primary}" opacity="0.85"><title>${labels[i] || ''}: ${val}</title></rect>`;
    }).join('');

    canvas.style.display = 'none';
    parent.querySelector('.chart-fallback-svg')?.remove();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('class', 'chart-fallback-svg');
    svg.innerHTML = `<line x1="16" y1="${h - 20}" x2="${w - 10}" y2="${h - 20}" stroke="${colors.border}" />${bars}`;
    parent.appendChild(svg);
  }

  function renderChart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;
    destroyChart(canvasId);
    canvas.parentElement?.querySelector('.chart-fallback-svg')?.remove();
    canvas.style.display = 'block';

    if (typeof window.Chart !== 'function') {
      renderSvgFallback(canvas, config);
      return null;
    }

    const c = getThemeColors();
    const isPie = config.type === 'doughnut' || config.type === 'pie';
    const inst = new window.Chart(canvas.getContext('2d'), {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: c.text } },
          ...(config.options?.plugins || {}),
        },
        scales: isPie ? undefined : {
          x: { ticks: { color: c.muted }, grid: { color: c.border }, ...(config.options?.scales?.x || {}) },
          y: { beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.border }, ...(config.options?.scales?.y || {}) },
        },
        ...config.options,
      },
    });
    chartInstances.set(canvasId, inst);
    return inst;
  }

  window.SlotSyncFinanceCharts = {
    renderChart,
    destroyChart,
    getThemeColors,
    palette: ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#64748b'],
  };
})();
