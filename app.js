/* =============================================
   Crypto Comiks — App Logic
   Uses CoinGecko public API (no key required)
   ============================================= */

'use strict';

// ── Config ──────────────────────────────────────────────────────────────────
const COINS = [
  { id: 'bitcoin',   symbol: 'BTC', name: 'Bitcoin',  icon: '₿',  color: '#f7931a' },
  { id: 'ethereum',  symbol: 'ETH', name: 'Ethereum', icon: 'Ξ',  color: '#627eea' },
  { id: 'binancecoin', symbol: 'BNB', name: 'BNB',    icon: '◈',  color: '#f3ba2f' },
  { id: 'solana',    symbol: 'SOL', name: 'Solana',   icon: '◎',  color: '#9945ff' },
  { id: 'ripple',    symbol: 'XRP', name: 'XRP',      icon: '✕',  color: '#346aa9' },
  { id: 'cardano',   symbol: 'ADA', name: 'Cardano',  icon: '₳',  color: '#0033ad' },
];

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
const REFRESH_MS = 30_000; // 30 seconds

// ── State ────────────────────────────────────────────────────────────────────
let state = {
  prices: {},          // { coinId: { usd, usd_24h_change, usd_market_cap, usd_24h_vol, ... } }
  history: {},         // { coinId: { days: [[ts,price], ...] } }
  activeCoin: 'bitcoin',
  activeRange: 1,
  alerts: [],          // { id, coinId, condition, target, triggered }
  chart: null,
  sparkCharts: {},
  refreshTimer: null,
};

// Load alerts from localStorage
function loadAlerts() {
  try {
    state.alerts = JSON.parse(localStorage.getItem('cc_alerts') || '[]');
  } catch { state.alerts = []; }
}
function saveAlerts() {
  localStorage.setItem('cc_alerts', JSON.stringify(state.alerts));
}

// ── API ───────────────────────────────────────────────────────────────────────
async function fetchPrices() {
  const ids = COINS.map(c => c.id).join(',');
  const url = `${COINGECKO_BASE}/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true&include_7d_change=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Price fetch failed');
  return res.json();
}

async function fetchHistory(coinId, days) {
  const url = `${COINGECKO_BASE}/coins/${coinId}/market_chart?vs_currency=usd&days=${days}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('History fetch failed');
  const data = await res.json();
  return data.prices; // [[timestamp, price], ...]
}

async function fetchCoinDetail(coinId) {
  const url = `${COINGECKO_BASE}/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Detail fetch failed');
  return res.json();
}

// ── Formatting ────────────────────────────────────────────────────────────────
function fmtPrice(n) {
  if (n === undefined || n === null) return '—';
  if (n >= 1000) return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
  if (n >= 1)    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 6 }).format(n);
}

function fmtLarge(n) {
  if (!n) return '—';
  if (n >= 1e12) return `$${(n/1e12).toFixed(2)}T`;
  if (n >= 1e9)  return `$${(n/1e9).toFixed(2)}B`;
  if (n >= 1e6)  return `$${(n/1e6).toFixed(2)}M`;
  return `$${n.toFixed(0)}`;
}

function fmtChange(n) {
  if (n === undefined || n === null) return '—';
  const sign = n >= 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

function changeClass(n) { return n >= 0 ? 'up' : 'down'; }

function fmtDate(ts, days) {
  const d = new Date(ts);
  if (days <= 1) return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (days <= 7) return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

// ── Render: Nav Tabs ──────────────────────────────────────────────────────────
function renderNavTabs() {
  const el = document.getElementById('navTabs');
  el.innerHTML = COINS.map(c => `
    <button class="nav-tab ${c.id === state.activeCoin ? 'active' : ''}" data-id="${c.id}">
      <span class="tab-icon">${c.icon}</span> ${c.name}
    </button>
  `).join('');
  el.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => selectCoin(btn.dataset.id));
  });
}

// ── Render: Ticker Bar ────────────────────────────────────────────────────────
function renderTickerBar() {
  const el = document.getElementById('tickerBar');
  el.innerHTML = COINS.map(c => {
    const p = state.prices[c.id] || {};
    const ch = p.usd_24h_change;
    return `
      <div class="ticker-item ${c.id === state.activeCoin ? 'active' : ''}" data-id="${c.id}">
        <span class="ticker-symbol">${c.symbol}</span>
        <span class="ticker-price">${fmtPrice(p.usd)}</span>
        <span class="ticker-change ${changeClass(ch)}">${fmtChange(ch)}</span>
      </div>
    `;
  }).join('');
  el.querySelectorAll('.ticker-item').forEach(item => {
    item.addEventListener('click', () => selectCoin(item.dataset.id));
  });
}

// ── Render: Coin Info ─────────────────────────────────────────────────────────
function renderCoinInfo() {
  const coin = COINS.find(c => c.id === state.activeCoin);
  const p = state.prices[coin.id] || {};
  const ch = p.usd_24h_change;
  document.getElementById('coinInfo').innerHTML = `
    <div class="coin-name">
      <span style="color:${coin.color};font-size:1.6rem">${coin.icon}</span>
      ${coin.name}
      <span class="coin-badge">${coin.symbol}</span>
    </div>
    <div class="coin-price-big">${fmtPrice(p.usd)}</div>
    <div class="coin-change-big ${changeClass(ch)}">${fmtChange(ch)} (24h)</div>
  `;
}

// ── Render: Stats Cards ───────────────────────────────────────────────────────
function renderStats() {
  const coin = COINS.find(c => c.id === state.activeCoin);
  const p = state.prices[coin.id] || {};
  const stats = [
    { label: 'Market Cap',     value: fmtLarge(p.usd_market_cap),  sub: coin.symbol },
    { label: 'Volume 24h',     value: fmtLarge(p.usd_24h_vol),     sub: 'USD' },
    { label: 'Variation 7j',   value: fmtChange(p.usd_7d_change),  sub: '', cls: changeClass(p.usd_7d_change) },
    { label: 'Variation 24h',  value: fmtChange(p.usd_24h_change), sub: '', cls: changeClass(p.usd_24h_change) },
  ];
  document.getElementById('statsGrid').innerHTML = stats.map(s => `
    <div class="stat-card">
      <div class="stat-label">${s.label}</div>
      <div class="stat-value ${s.cls || ''}">${s.value}</div>
      ${s.sub ? `<div class="stat-sub">${s.sub}</div>` : ''}
    </div>
  `).join('');
}

// ── Render: Main Chart ────────────────────────────────────────────────────────
function renderChart() {
  const coin = COINS.find(c => c.id === state.activeCoin);
  const key = `${coin.id}_${state.activeRange}`;
  const history = state.history[key];
  if (!history || history.length === 0) return;

  const labels = history.map(([ts]) => fmtDate(ts, state.activeRange));
  const data   = history.map(([, p]) => p);

  const isUp = data[data.length - 1] >= data[0];
  const lineColor = isUp ? '#50fa7b' : '#ff5555';
  const fillColor = isUp ? 'rgba(80,250,123,.08)' : 'rgba(255,85,85,.08)';

  const ctx = document.getElementById('priceChart').getContext('2d');
  if (state.chart) { state.chart.destroy(); }

  state.chart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data,
        borderColor: lineColor,
        backgroundColor: fillColor,
        borderWidth: 2,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: lineColor,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#141720',
          borderColor: '#252a38',
          borderWidth: 1,
          titleColor: '#8892a4',
          bodyColor: '#e8ecf0',
          callbacks: {
            label: ctx => ` ${fmtPrice(ctx.raw)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(37,42,56,.6)' },
          ticks: {
            color: '#8892a4',
            maxTicksLimit: 8,
            maxRotation: 0,
            font: { size: 11 },
          },
        },
        y: {
          position: 'right',
          grid: { color: 'rgba(37,42,56,.6)' },
          ticks: {
            color: '#8892a4',
            font: { size: 11 },
            callback: v => fmtPrice(v),
          },
        },
      },
    },
  });
}

// ── Render: Coins Grid ────────────────────────────────────────────────────────
function renderCoinsGrid() {
  const grid = document.getElementById('coinsGrid');
  grid.innerHTML = COINS.map(c => {
    const p = state.prices[c.id] || {};
    const ch = p.usd_24h_change;
    return `
      <div class="coin-card ${c.id === state.activeCoin ? 'active' : ''}" data-id="${c.id}">
        <div class="coin-card-top">
          <div class="coin-card-name">
            <span class="coin-icon" style="color:${c.color}">${c.icon}</span>
            ${c.name}
            <span class="coin-sym">${c.symbol}</span>
          </div>
          <span class="coin-card-change ${changeClass(ch)}">${fmtChange(ch)}</span>
        </div>
        <div class="coin-card-price">${fmtPrice(p.usd)}</div>
        <div class="sparkline-wrap">
          <canvas id="spark_${c.id}" height="50"></canvas>
        </div>
        <div class="coin-card-stats">
          <div class="ccs-item">
            <div class="ccs-label">Market Cap</div>
            <div class="ccs-value">${fmtLarge(p.usd_market_cap)}</div>
          </div>
          <div class="ccs-item">
            <div class="ccs-label">Volume 24h</div>
            <div class="ccs-value">${fmtLarge(p.usd_24h_vol)}</div>
          </div>
          <div class="ccs-item">
            <div class="ccs-label">7 jours</div>
            <div class="ccs-value ${changeClass(p.usd_7d_change)}">${fmtChange(p.usd_7d_change)}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('.coin-card').forEach(card => {
    card.addEventListener('click', () => selectCoin(card.dataset.id));
  });

  // Render sparklines
  COINS.forEach(c => renderSparkline(c));
}

function renderSparkline(coin) {
  const key = `${coin.id}_7`;
  const history = state.history[key];
  const canvas = document.getElementById(`spark_${coin.id}`);
  if (!canvas || !history) return;

  const data   = history.map(([, p]) => p);
  const isUp   = data[data.length - 1] >= data[0];
  const color  = isUp ? '#50fa7b' : '#ff5555';

  if (state.sparkCharts[coin.id]) { state.sparkCharts[coin.id].destroy(); }

  state.sparkCharts[coin.id] = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels: data.map((_, i) => i),
      datasets: [{ data, borderColor: color, borderWidth: 1.5, fill: false, tension: 0.3, pointRadius: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: { x: { display: false }, y: { display: false } },
      animation: false,
    },
  });
}

// ── Render: Alert Modal List ──────────────────────────────────────────────────
function renderAlertsList() {
  const el = document.getElementById('alertsList');
  if (state.alerts.length === 0) {
    el.innerHTML = '<div class="alert-empty">Aucune alerte configurée</div>';
    return;
  }
  el.innerHTML = state.alerts.map(a => {
    const coin = COINS.find(c => c.id === a.coinId);
    const cond = a.condition === 'above' ? 'Au-dessus de' : 'En-dessous de';
    const status = a.triggered ? 'triggered' : 'active';
    const statusLabel = a.triggered ? 'Déclenchée' : 'Active';
    return `
      <div class="alert-item ${status}" data-id="${a.id}">
        <div class="alert-info">
          <div class="alert-coin">${coin ? coin.icon : ''} ${coin ? coin.name : a.coinId} <span style="color:var(--text2);font-size:.75rem">${coin ? coin.symbol : ''}</span></div>
          <div class="alert-cond">${cond}</div>
          <div class="alert-target">${fmtPrice(a.target)}</div>
        </div>
        <span class="alert-status ${status}">${statusLabel}</span>
        <button class="btn-del-alert" data-id="${a.id}">✕</button>
      </div>
    `;
  }).join('');

  el.querySelectorAll('.btn-del-alert').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      deleteAlert(btn.dataset.id);
    });
  });
}

// Update the alert bell badge
function updateAlertBadge() {
  const btn = document.getElementById('btnAlertOpen');
  const active = state.alerts.filter(a => !a.triggered).length;
  btn.classList.toggle('has-alerts', active > 0);
  btn.textContent = active > 0 ? `🔔 Alertes (${active})` : '🔔 Alertes';
}

// ── Alert Logic ───────────────────────────────────────────────────────────────
function addAlert() {
  const coinId    = document.getElementById('alertCoin').value;
  const condition = document.getElementById('alertCondition').value;
  const target    = parseFloat(document.getElementById('alertPrice').value);
  if (!coinId || !condition || isNaN(target) || target <= 0) {
    showToast('Veuillez remplir tous les champs.', 'alert-toast');
    return;
  }
  const alert = { id: Date.now().toString(), coinId, condition, target, triggered: false };
  state.alerts.push(alert);
  saveAlerts();
  renderAlertsList();
  updateAlertBadge();
  document.getElementById('alertPrice').value = '';
  showToast(`Alerte ajoutée pour ${COINS.find(c=>c.id===coinId)?.name} ${condition === 'above' ? '>' : '<'} ${fmtPrice(target)}`, 'success-toast');
}

function deleteAlert(id) {
  state.alerts = state.alerts.filter(a => a.id !== id);
  saveAlerts();
  renderAlertsList();
  updateAlertBadge();
}

function checkAlerts() {
  let changed = false;
  state.alerts.forEach(alert => {
    if (alert.triggered) return;
    const price = state.prices[alert.coinId]?.usd;
    if (price === undefined) return;
    const coin = COINS.find(c => c.id === alert.coinId);
    if (alert.condition === 'above' && price >= alert.target) {
      alert.triggered = true;
      changed = true;
      showToast(`🔔 Alerte! ${coin?.name} est au-dessus de ${fmtPrice(alert.target)} (actuel: ${fmtPrice(price)})`, 'alert-toast', 8000);
    } else if (alert.condition === 'below' && price <= alert.target) {
      alert.triggered = true;
      changed = true;
      showToast(`🔔 Alerte! ${coin?.name} est en-dessous de ${fmtPrice(alert.target)} (actuel: ${fmtPrice(price)})`, 'alert-toast', 8000);
    }
  });
  if (changed) { saveAlerts(); renderAlertsList(); updateAlertBadge(); }
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function showToast(msg, cls = '', duration = 4000) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${cls}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'fadeOut .4s ease forwards';
    setTimeout(() => toast.remove(), 400);
  }, duration);
}

// ── Data Loading ──────────────────────────────────────────────────────────────
async function loadPrices() {
  try {
    const data = await fetchPrices();
    state.prices = data;
    renderTickerBar();
    renderCoinInfo();
    renderStats();
    renderCoinsGrid();
    checkAlerts();
    document.getElementById('lastUpdate').textContent =
      'Mis à jour: ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch (err) {
    console.warn('Price fetch error:', err);
    document.getElementById('lastUpdate').textContent = 'Erreur de mise à jour';
  }
}

async function loadHistory(coinId, days) {
  const key = `${coinId}_${days}`;
  if (state.history[key]) { renderChart(); return; }
  try {
    const prices = await fetchHistory(coinId, days);
    state.history[key] = prices;
    renderChart();
  } catch (err) {
    console.warn('History fetch error:', err);
  }
}

async function loadSparklines() {
  await Promise.allSettled(COINS.map(async c => {
    const key = `${c.id}_7`;
    if (!state.history[key]) {
      try {
        state.history[key] = await fetchHistory(c.id, 7);
      } catch {}
    }
  }));
  // Re-render sparklines after data is available
  COINS.forEach(c => renderSparkline(c));
}

// ── Coin Selection ────────────────────────────────────────────────────────────
function selectCoin(coinId) {
  state.activeCoin = coinId;
  renderNavTabs();
  renderTickerBar();
  renderCoinInfo();
  renderStats();
  renderCoinsGrid();
  loadHistory(coinId, state.activeRange);
}

// ── Range Selection ───────────────────────────────────────────────────────────
function initRangeButtons() {
  document.querySelectorAll('.range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeRange = parseInt(btn.dataset.range);
      loadHistory(state.activeCoin, state.activeRange);
    });
  });
}

// ── Modal ─────────────────────────────────────────────────────────────────────
function initModal() {
  const overlay = document.getElementById('modalOverlay');
  document.getElementById('btnAlertOpen').addEventListener('click', () => {
    overlay.classList.add('open');
    renderAlertsList();
  });
  document.getElementById('modalClose').addEventListener('click', () => overlay.classList.remove('open'));
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('open'); });
  document.getElementById('btnAddAlert').addEventListener('click', addAlert);

  // Populate coin select
  const sel = document.getElementById('alertCoin');
  sel.innerHTML = COINS.map(c => `<option value="${c.id}">${c.icon} ${c.name} (${c.symbol})</option>`).join('');
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  loadAlerts();
  renderNavTabs();
  renderTickerBar();
  initRangeButtons();
  initModal();
  updateAlertBadge();

  // Initial data load
  await loadPrices();
  await Promise.all([
    loadHistory(state.activeCoin, state.activeRange),
    loadSparklines(),
  ]);

  // Auto-refresh every 30s
  state.refreshTimer = setInterval(async () => {
    await loadPrices();
    // Invalidate cached history for current coin/range to force refresh
    delete state.history[`${state.activeCoin}_${state.activeRange}`];
    COINS.forEach(c => delete state.history[`${c.id}_7`]);
    await Promise.all([
      loadHistory(state.activeCoin, state.activeRange),
      loadSparklines(),
    ]);
  }, REFRESH_MS);
}

document.addEventListener('DOMContentLoaded', init);
