const AGORA_BASE = 'https://agoraweb.binginternal.com';

/**
 * Extracts the session ID from an Agora URL.
 * Supports: https://agoraweb.binginternal.com/snd/<id>
 */
export function extractSessionId(url) {
  const match = url.trim().match(/\/snd\/([^/?#\s]+)/i);
  if (!match) throw new Error('Could not parse session ID from URL. Expected format: …/snd/<id>');
  return match[1];
}

/**
 * Shifts an ISO 8601 date string to the same month/day/time/timezone in targetYear.
 * If the original date is Feb 29 and targetYear is not a leap year, shifts to Mar 1.
 * Returns an ISO string.
 */
export function shiftToYear(isoString, targetYear) {
  const d = new Date(isoString);
  if (isNaN(d.getTime())) throw new Error(`Invalid date string: ${isoString}`);

  const wasLeapDay = d.getUTCMonth() === 1 && d.getUTCDate() === 29;
  d.setUTCFullYear(targetYear);

  // If original was Feb 29 and target year is not a leap year,
  // setUTCFullYear rolls over to Mar 1 automatically — that's fine.
  return { iso: d.toISOString(), leapDayAdjusted: wasLeapDay && d.getUTCMonth() === 2 };
}

/**
 * Given the original chart config returned by the MCP, builds an array of 3
 * chart config objects for the current year, T-1, and T-2.
 *
 * The MCP may represent time ranges under different keys — this function
 * probes common patterns and falls back gracefully.
 *
 * Returns { charts: [...], warnings: [...] }
 */
export function buildChartConfigs(originalConfig, currentYear) {
  const warnings = [];

  // Locate start/end time keys — probe common field names
  const startKey = findKey(originalConfig, 'starttime', 'start_time', 'startTime', 'from', 'startDate');
  const endKey   = findKey(originalConfig, 'endtime',   'end_time',   'endTime',   'to',   'endDate');

  if (!startKey || !endKey) {
    throw new Error(
      `Could not find time range fields in chart config. Keys found: ${Object.keys(originalConfig).join(', ')}`
    );
  }

  const charts = [currentYear, currentYear - 1, currentYear - 2].map((year, i) => {
    const labels = ['Current Year', 'T-1 Year', 'T-2 Year'];
    const startResult = shiftToYear(originalConfig[startKey], year);
    const endResult   = shiftToYear(originalConfig[endKey],   year);

    if (startResult.leapDayAdjusted) warnings.push(`Start date Feb 29 adjusted to Mar 1 for ${year}.`);
    if (endResult.leapDayAdjusted)   warnings.push(`End date Feb 29 adjusted to Mar 1 for ${year}.`);

    return {
      ...originalConfig,
      [startKey]: startResult.iso,
      [endKey]:   endResult.iso,
      grain: 'Daily',
      title: labels[i],
    };
  });

  return { charts, warnings };
}

/**
 * Constructs the full Agora session URL from a session ID or partial URL
 * returned by the MCP create-session tool.
 */
export function buildSessionUrl(mcpResponse) {
  // If the MCP already returns a full URL, use it
  if (typeof mcpResponse === 'string' && mcpResponse.startsWith('http')) return mcpResponse;
  if (mcpResponse?.url) return mcpResponse.url;
  if (mcpResponse?.session_url) return mcpResponse.session_url;

  // If it returned an ID, construct the URL
  const id = mcpResponse?.session_id ?? mcpResponse?.id ?? mcpResponse?.sessionId ?? mcpResponse;
  if (id && typeof id === 'string') return `${AGORA_BASE}/snd/${id}`;

  throw new Error(`Could not determine session URL from MCP response: ${JSON.stringify(mcpResponse)}`);
}

// Case-insensitive key lookup for a set of candidate names
function findKey(obj, ...candidates) {
  const lower = Object.fromEntries(Object.keys(obj).map(k => [k.toLowerCase(), k]));
  for (const c of candidates) {
    if (lower[c.toLowerCase()]) return lower[c.toLowerCase()];
  }
  return null;
}
