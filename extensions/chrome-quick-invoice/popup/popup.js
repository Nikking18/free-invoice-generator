import {
  EXT_CURRENCIES,
  EXT_TAX_PRESETS,
  buildPrefillUrl,
  computeTaxTotals,
  parseSelectionText,
} from '../shared/parser.js';

const STORAGE_KEY = 'fi_quick_tool_state_v1';

const currencySelect = document.getElementById('calc-currency');
const presetSelect = document.getElementById('calc-preset');
const qtyInput = document.getElementById('calc-qty');
const rateInput = document.getElementById('calc-rate');
const customTaxRow = document.getElementById('custom-tax-row');
const customTaxInput = document.getElementById('calc-custom-tax');
const descInput = document.getElementById('calc-desc');
const sumSubtotal = document.getElementById('sum-subtotal');
const sumTaxLabel = document.getElementById('sum-tax-label');
const sumTax = document.getElementById('sum-tax');
const sumSecondaryRow = document.getElementById('sum-secondary-row');
const sumSecondaryLabel = document.getElementById('sum-secondary-label');
const sumSecondary = document.getElementById('sum-secondary');
const sumTotal = document.getElementById('sum-total');
const calcOpenBtn = document.getElementById('calc-open-btn');

const timerClientInput = document.getElementById('timer-client');
const timerTaskInput = document.getElementById('timer-task');
const timerRateInput = document.getElementById('timer-rate');
const timerClock = document.getElementById('timer-clock');
const timerEarned = document.getElementById('timer-earned');
const timerToggleBtn = document.getElementById('timer-toggle-btn');
const timerResetBtn = document.getElementById('timer-reset-btn');
const timerBillBtn = document.getElementById('timer-bill-btn');

const pasteInput = document.getElementById('paste-input');
const pastePreview = document.getElementById('paste-preview');
const pasteOpenBtn = document.getElementById('paste-open-btn');

let state = {
  currency: 'USD',
  presetId: 'none',
  customTax: 8.875,
  timerRate: 100,
  timerClient: '',
  timerTask: '',
  timerRunning: false,
  timerStartedAt: 0,
  timerElapsedMs: 0,
};

let tickerId = null;

function getCurrency() {
  return EXT_CURRENCIES.find((c) => c.code === state.currency) || EXT_CURRENCIES[0];
}

function getActiveTax() {
  const preset = EXT_TAX_PRESETS.find((p) => p.id === state.presetId) || EXT_TAX_PRESETS[0];
  if (preset.id === 'custom') {
    return { primary: Number(state.customTax) || 0, secondary: 0, secondaryLabel: '' };
  }
  return preset;
}

function getCombinedTaxPayload() {
  const tax = getActiveTax();
  const taxRate = Math.round((tax.primary + (tax.secondary || 0)) * 1000) / 1000;
  const notes =
    tax.secondary > 0
      ? `Includes ${tax.primary}% GST + ${tax.secondary}% ${tax.secondaryLabel || 'Tax 2'}`
      : undefined;
  return { taxRate, notes };
}

function fmtMoney(amount) {
  const cur = getCurrency();
  return `${cur.symbol}${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function saveState() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      await chrome.storage.local.set({ [STORAGE_KEY]: state });
    } catch {
      /* ignore storage quota errors */
    }
  }
}

function populateSelectors() {
  for (const c of EXT_CURRENCIES) {
    const opt = document.createElement('option');
    opt.value = c.code;
    opt.textContent = `${c.code} (${c.symbol.trim()})`;
    currencySelect.appendChild(opt);
  }
  for (const p of EXT_TAX_PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    presetSelect.appendChild(opt);
  }
}

function renderCalculator() {
  const tax = getActiveTax();
  customTaxRow.classList.toggle('hidden', state.presetId !== 'custom');

  const res = computeTaxTotals({
    quantity: Number(qtyInput.value) || 0,
    unitPrice: Number(rateInput.value) || 0,
    primaryRate: tax.primary,
    secondaryRate: tax.secondary,
  });

  sumSubtotal.textContent = fmtMoney(res.subtotal);
  sumTaxLabel.textContent = tax.primary > 0 ? `Tax (${tax.primary}%)` : 'Tax (0%)';
  sumTax.textContent = fmtMoney(res.primaryTax);

  if (tax.secondary > 0) {
    sumSecondaryRow.classList.remove('hidden');
    sumSecondaryLabel.textContent = `${tax.secondaryLabel || 'Tax 2'} (${tax.secondary}%)`;
    sumSecondary.textContent = fmtMoney(res.secondaryTax);
  } else {
    sumSecondaryRow.classList.add('hidden');
  }
  sumTotal.textContent = fmtMoney(res.total);
}

function getTimerElapsedMs() {
  if (state.timerRunning && state.timerStartedAt > 0) {
    return state.timerElapsedMs + Math.max(0, Date.now() - state.timerStartedAt);
  }
  return state.timerElapsedMs;
}

function renderTimer() {
  const ms = getTimerElapsedMs();
  const totalSec = Math.floor(ms / 1000);
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  timerClock.textContent = `${hh}:${mm}:${ss}`;

  const hours = ms / 3600000;
  const rate = Number(timerRateInput.value) || 0;
  timerEarned.textContent = `${fmtMoney(hours * rate)} earned`;
  timerToggleBtn.textContent = state.timerRunning ? 'Pause Timer' : ms > 0 ? 'Resume Timer' : 'Start Timer';
}

function syncTicker() {
  if (tickerId) {
    clearInterval(tickerId);
    tickerId = null;
  }
  if (state.timerRunning) {
    tickerId = setInterval(renderTimer, 1000);
  }
}

function renderPastePreview() {
  const parsed = parseSelectionText(pasteInput.value);
  const lines = [];
  if (parsed.clientName) lines.push(`Client: ${parsed.clientName}`);
  if (parsed.clientEmail) lines.push(`Email: ${parsed.clientEmail}`);
  if (parsed.clientPhone) lines.push(`Phone: ${parsed.clientPhone}`);
  if (parsed.poNumber) lines.push(`PO #: ${parsed.poNumber}`);
  if (parsed.currencyCode) lines.push(`Currency: ${parsed.currencyCode}`);
  if (parsed.taxRate !== undefined) lines.push(`Tax: ${parsed.taxRate}%`);
  if (parsed.unitPrice !== undefined) {
    lines.push(`Line: ${parsed.description || 'Item'} (${parsed.quantity || 1} × ${parsed.unitPrice})`);
  }
  if (parsed.notes) lines.push(`Notes: ${parsed.notes}`);

  pastePreview.textContent =
    lines.length > 0 ? lines.join(' · ') : 'Detected fields will appear here as you paste.';
  pasteOpenBtn.disabled = lines.length === 0;
}

async function openTabUrl(url) {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function wireTabs() {
  const tabs = document.querySelectorAll('.fi-tab');
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      for (const t of tabs) {
        const active = t.dataset.tab === target;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      }
      document.getElementById('panel-calc').classList.toggle('active', target === 'calc');
      document.getElementById('panel-timer').classList.toggle('active', target === 'timer');
      document.getElementById('panel-paste').classList.toggle('active', target === 'paste');
    });
  }
}

async function init() {
  populateSelectors();
  wireTabs();

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const saved = await chrome.storage.local.get(STORAGE_KEY);
    if (saved?.[STORAGE_KEY]) {
      state = { ...state, ...saved[STORAGE_KEY] };
    }
  }

  currencySelect.value = state.currency;
  presetSelect.value = state.presetId;
  customTaxInput.value = String(state.customTax);
  timerRateInput.value = String(state.timerRate);
  timerClientInput.value = state.timerClient;
  timerTaskInput.value = state.timerTask;

  renderCalculator();
  renderTimer();
  syncTicker();

  currencySelect.addEventListener('change', async () => {
    state.currency = currencySelect.value;
    renderCalculator();
    renderTimer();
    await saveState();
  });

  presetSelect.addEventListener('change', async () => {
    state.presetId = presetSelect.value;
    renderCalculator();
    await saveState();
  });

  customTaxInput.addEventListener('input', async () => {
    state.customTax = Number(customTaxInput.value) || 0;
    renderCalculator();
    await saveState();
  });

  qtyInput.addEventListener('input', renderCalculator);
  rateInput.addEventListener('input', renderCalculator);

  calcOpenBtn.addEventListener('click', async () => {
    const taxPayload = getCombinedTaxPayload();
    const url = buildPrefillUrl({
      currencyCode: state.currency,
      taxRate: taxPayload.taxRate,
      notes: taxPayload.notes,
      description: descInput.value.trim() || 'Services rendered',
      quantity: Number(qtyInput.value) || 1,
      unitType: 'item',
      unitPrice: Number(rateInput.value) || 0,
    });
    await openTabUrl(url);
  });

  timerClientInput.addEventListener('input', async () => {
    state.timerClient = timerClientInput.value;
    await saveState();
  });

  timerTaskInput.addEventListener('input', async () => {
    state.timerTask = timerTaskInput.value;
    await saveState();
  });

  timerRateInput.addEventListener('input', async () => {
    state.timerRate = Number(timerRateInput.value) || 0;
    renderTimer();
    await saveState();
  });

  timerToggleBtn.addEventListener('click', async () => {
    if (state.timerRunning) {
      state.timerElapsedMs = getTimerElapsedMs();
      state.timerStartedAt = 0;
      state.timerRunning = false;
    } else {
      state.timerStartedAt = Date.now();
      state.timerRunning = true;
    }
    syncTicker();
    renderTimer();
    await saveState();
  });

  timerResetBtn.addEventListener('click', async () => {
    state.timerRunning = false;
    state.timerStartedAt = 0;
    state.timerElapsedMs = 0;
    syncTicker();
    renderTimer();
    await saveState();
  });

  timerBillBtn.addEventListener('click', async () => {
    const hours = Math.max(0.25, Math.round((getTimerElapsedMs() / 3600000) * 100) / 100);
    const taxPayload = getCombinedTaxPayload();
    const url = buildPrefillUrl({
      clientName: timerClientInput.value.trim(),
      currencyCode: state.currency,
      taxRate: taxPayload.taxRate,
      notes: taxPayload.notes,
      description: timerTaskInput.value.trim() || 'Tracked billable time',
      quantity: hours,
      unitType: 'hour',
      unitPrice: Number(timerRateInput.value) || 0,
    });
    await openTabUrl(url);
  });

  pasteInput.addEventListener('input', renderPastePreview);

  pasteOpenBtn.addEventListener('click', async () => {
    const parsed = parseSelectionText(pasteInput.value);
    const url = buildPrefillUrl(parsed);
    await openTabUrl(url);
  });
}

init().catch((err) => {
  console.error('Free Invoice popup init failed:', err);
});
