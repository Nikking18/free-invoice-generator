import { buildPrefillUrl, parseSelectionText } from './shared/parser.js';

const MENU_ID = 'fi-send-selection';
const CLEAR_BADGE_ALARM = 'fi-clear-badge';

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Send to Free Invoice',
      contexts: ['selection'],
    });
  } catch (err) {
    console.error('Free Invoice context menu setup failed:', err);
  }
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID) return;
  try {
    const parsed = parseSelectionText(info.selectionText || '');
    const url = buildPrefillUrl(parsed);
    await chrome.tabs.create({ url });
    await chrome.action.setBadgeBackgroundColor({ color: '#112A1F' });
    if (typeof chrome.action.setBadgeTextColor === 'function') {
      await chrome.action.setBadgeTextColor({ color: '#9FE870' });
    }
    await chrome.action.setBadgeText({ text: 'OK' });
    await chrome.alarms.create(CLEAR_BADGE_ALARM, { delayInMinutes: 0.5 });
  } catch (err) {
    console.error('Free Invoice send-selection failed:', err);
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== CLEAR_BADGE_ALARM) return;
  try {
    await chrome.action.setBadgeText({ text: '' });
  } catch (err) {
    console.error('Free Invoice badge clear failed:', err);
  }
});
