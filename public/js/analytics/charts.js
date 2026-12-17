(function () {
  'use strict';

  const registry = new Map();

  function getThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
      text: styles.getPropertyValue('--text').trim() || '#1e293b',
      muted: styles.getPropertyValue('--text-muted').trim() || '#64748b',
      border: styles.getPropertyValue('--border').trim() || '#e2e8f0',
      primary: styles.getPropertyValue('--primary').trim() || '#2563eb',
      success: styles.getPropertyValue('--success').trim() || '#16a34a',
      warning: styles.getPropertyValue('--warning').trim() || '#f59e0b',
      danger: styles.getPropertyValue('--danger').trim() || '#dc2626',
    };
  }

  function destroyChart(canvasId) {
    const existing = registry.get(canvasId);
    if (existing && typeof existing.destroy === 'function') {
      existing.destroy();
    }
    registry.delete(canvasId);
  }

  function renderFallbackSvg(canvas, config) {
    const parent = canvas.parentElement;
    if (!parent) return;
    const labels = config.data?.labels || [];
    const firstDataset = config.data?.datasets?.[0] || { data: [] };
    const values = firstDataset.data || [];
    const maxVal = Math.max(1, ...values.map(v => Number(v) || 0));
    const colors = getThemeColors();

    const width = 460;
    const height = 220;
    const barW = labels.length > 0 ? Math.max(8, Math.floor((width - 40) / labels.length) - 4) : 20;

    const bars = values.slice(0, 24).map((val, idx) => {
      const num = Number(val) || 0;
      const h = Math.round((num / maxVal) * (height - 45));
      const x = 20 + idx * (barW + 4);
      const y = height - 25 - h;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="3" fill="${colors.primary}" opacity="0.85"><title>${labels[idx] || ''}: ${num}</title></rect>`;
    }).join('');

    canvas.style.display = 'none';
    const existingSvg = parent.querySelector('.chart-fallback-svg');
    if (existingSvg) existingSvg.remove();

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('class', 'chart-fallback-svg');
    svg.innerHTML = `<line x1="16" y1="${height - 25}" x2="${width - 10}" y2="${height - 25}" stroke="${colors.border}" />${bars}`;
    parent.appendChild(svg);
  }

  function renderChart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;

    destroyChart(canvasId);
    const oldFallback = canvas.parentElement?.querySelector('.chart-fallback-svg');
    if (oldFallback) oldFallback.remove();
    canvas.style.display = 'block';

    if (typeof window.Chart !== 'function') {
      renderFallbackSvg(canvas, config);
      return null;
    }

    const theme = getThemeColors();
    const isPieLike = config.type === 'doughnut' || config.type === 'pie';

    const mergedOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: theme.text },
          ...(config.options?.plugins?.legend || {}),
        },
        ...(config.options?.plugins || {}),
      },
      scales: isPieLike ? undefined : {
        x: {
          ticks: { color: theme.muted },
          grid: { color: theme.border },
          ...(config.options?.scales?.x || {}),
        },
        y: {
          beginAtZero: true,
          ticks: { color: theme.muted },
          grid: { color: theme.border },
          ...(config.options?.scales?.y || {}),
        },
      },
      ...config.options,
    };

    const instance = new window.Chart(canvas.getContext('2d'), {
      ...config,
      options: mergedOptions,
    });
    registry.set(canvasId, instance);
    return instance;
  }

  window.SlotSyncAnalyticsCharts = {
    renderChart,
    destroyChart,
    getThemeColors,
    palette: ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#64748b'],
  };
})();
