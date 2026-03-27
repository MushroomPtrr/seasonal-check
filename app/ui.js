import { initialize, getAccount, getAgoraToken, signOut } from './auth.js';
import { discoverTools, getChartConfig, createSession } from './mcp.js';
import { extractSessionId, buildChartConfigs, buildSessionUrl } from './agora.js';
import { analyzeSeasonality } from './analysis.js';

// DOM refs
const analyzeBtn  = document.getElementById('analyze-btn');
const urlInput    = document.getElementById('agora-link');
const statusEl    = document.getElementById('status');
const resultsEl   = document.getElementById('results');
const sessionLinkEl = document.getElementById('session-link');
const verdictBoxEl  = document.getElementById('verdict-box');
const userNameEl    = document.getElementById('user-name');
const signOutBtn    = document.getElementById('sign-out-btn');

// ── Startup ──────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  setStatus('Signing in…', 'running');
  try {
    const account = await initialize();
    if (!account) return; // redirect in progress

    userNameEl.textContent = account.name ?? account.username;
    signOutBtn.style.display = 'inline-block';
    analyzeBtn.disabled = false;
    clearStatus();
  } catch (err) {
    setStatus(`Sign-in failed: ${err.message}`, 'error');
  }
});

signOutBtn.addEventListener('click', () => signOut());

// ── Analyze pipeline ─────────────────────────────────────────────────────────

analyzeBtn.addEventListener('click', async () => {
  const url = urlInput.value.trim();
  if (!url) {
    setStatus('Please enter an Agora chart URL.', 'error');
    return;
  }

  analyzeBtn.disabled = true;
  resultsEl.classList.remove('visible');
  clearResults();

  try {
    // 1. Acquire Agora token
    setStatus('Acquiring Agora token…', 'running');
    const token = await getAgoraToken();

    // 2. Discover MCP tools
    setStatus('Connecting to Agora MCP…', 'running');
    const tools = await discoverTools(token);
    if (tools.length === 0) throw new Error('No tools returned by Agora MCP.');

    // 3. Extract session ID and read config
    const sessionId = extractSessionId(url);
    setStatus('Reading chart configuration…', 'running');
    const config = await getChartConfig(sessionId, token);

    // 4. Build 3-year chart configs
    setStatus('Computing time ranges…', 'running');
    const currentYear = new Date().getFullYear();
    const { charts, warnings } = buildChartConfigs(config, currentYear);
    if (warnings.length) console.warn('Seasonal Check warnings:', warnings);

    // 5. Create new session
    setStatus('Creating Agora session with 3 charts…', 'running');
    const createResponse = await createSession(charts, token);
    const sessionUrl = buildSessionUrl(createResponse);

    // 6. Extract result data for analysis (MCP may embed data points in config)
    setStatus('Analyzing seasonality…', 'running');
    const chartData = extractChartData(createResponse, charts);
    const analysis  = analyzeSeasonality(chartData);

    // 7. Render results
    renderSessionLink(sessionUrl);
    renderVerdict(analysis, warnings);
    resultsEl.classList.add('visible');
    clearStatus();

  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    analyzeBtn.disabled = false;
  }
});

// ── Rendering ─────────────────────────────────────────────────────────────────

function renderSessionLink(url) {
  sessionLinkEl.innerHTML = `<a href="${escHtml(url)}" target="_blank" rel="noopener">${escHtml(url)}</a>`;
}

function renderVerdict(analysis, warnings) {
  let html = '';

  if (analysis.seasonal === null) {
    html = `
      <div class="verdict-box unknown">
        <div class="verdict-title">Analysis unavailable</div>
        <div>The Agora MCP did not return data points for the 3 chart windows.
        Open the generated session to compare the trends manually.</div>
      </div>`;
  } else if (analysis.seasonal) {
    const dir = analysis.direction === 'up' ? 'rise' : 'drop';
    html = `
      <div class="verdict-box seasonal">
        <div class="verdict-title">Potentially seasonal</div>
        <div>All 3 years show a <strong>${dir}</strong> over this time window — the current trend is consistent with prior years.</div>
        ${renderDeltas(analysis)}
      </div>`;
  } else {
    html = `
      <div class="verdict-box not-seasonal">
        <div class="verdict-title">Not seasonal</div>
        <div>The trend direction differs across years — the current movement does not match a consistent seasonal pattern.</div>
        ${renderDeltas(analysis)}
      </div>`;
  }

  if (warnings.length) {
    html += `<p style="font-size:0.8rem;color:#605e5c;margin-top:8px;">⚠ ${warnings.join(' ')}</p>`;
  }

  verdictBoxEl.innerHTML = html;
}

function renderDeltas(analysis) {
  if (!analysis.deltas) return '';
  const items = analysis.labels.map((label, i) => {
    const d = analysis.deltas[i];
    const cls = d > 0 ? 'delta-up' : d < 0 ? 'delta-down' : 'delta-flat';
    const arrow = d > 0 ? '▲' : d < 0 ? '▼' : '─';
    return `<span class="delta-item ${cls}">${escHtml(label)}: ${arrow} ${formatDelta(d)}</span>`;
  });
  return `<div class="chart-deltas">${items.join('')}</div>`;
}

function formatDelta(d) {
  if (Math.abs(d) >= 1_000_000) return `${(d / 1_000_000).toFixed(2)}M`;
  if (Math.abs(d) >= 1_000)     return `${(d / 1_000).toFixed(2)}K`;
  return d.toFixed(2);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function setStatus(msg, type = 'running') {
  statusEl.className = type;
  statusEl.innerHTML = type === 'running'
    ? `<span class="spinner"></span>${escHtml(msg)}`
    : escHtml(msg);
}

function clearStatus() {
  statusEl.className = '';
  statusEl.innerHTML = '';
}

function clearResults() {
  sessionLinkEl.innerHTML = '';
  verdictBoxEl.innerHTML  = '';
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Attempts to extract data point arrays from the MCP create-session response.
 * Returns [dataForCurrentYear, dataForT1, dataForT2], each null if unavailable.
 */
function extractChartData(createResponse, charts) {
  // If the response includes per-chart data series, extract them
  const responseCharts = createResponse?.charts ?? createResponse?.data?.charts ?? null;
  if (Array.isArray(responseCharts) && responseCharts.length === 3) {
    return responseCharts.map(c => c?.data ?? c?.series ?? c?.values ?? null);
  }
  // Data not available in create response
  return [null, null, null];
}
