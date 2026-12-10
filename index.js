import {
  MODULE_NAME,
  PROMPT_KEY,
  DEFAULT_SETTINGS,
  clampOptionCount,
  mergeSettings,
  extractDreamOptionBlock,
  buildOptionPrompt,
  cleanChatForGeneration,
} from './core.js';

const PANEL_ATTR = 'data-dao-panel';
const HIDDEN_CLASS = 'dao-hidden-raw';
const SETTINGS_ROOT_ID = 'dao_settings_root';

let isActive = false;
let boundEvents = [];
let renderTimer = null;
let warnedMissingPromptApi = false;

function getContextSafe() {
  try {
    return window.SillyTavern?.getContext?.() || null;
  } catch (_error) {
    return null;
  }
}

function getSettings() {
  const ctx = getContextSafe();
  if (!ctx || !ctx.extensionSettings) {
    return mergeSettings(DEFAULT_SETTINGS);
  }
  const merged = mergeSettings(ctx.extensionSettings[MODULE_NAME]);
  ctx.extensionSettings[MODULE_NAME] = merged;
  return merged;
}

function saveSettings(partial) {
  const ctx = getContextSafe();
  const current = getSettings();
  const next = mergeSettings({ ...current, ...partial });
  if (ctx && ctx.extensionSettings) {
    ctx.extensionSettings[MODULE_NAME] = next;
    try {
      ctx.saveSettingsDebounced?.();
    } catch (error) {
      console.warn('[DreamActionOptions] 保存设置失败', error);
    }
  }
  return next;
}

function syncExtensionPrompt(forceClear = false) {
  const ctx = getContextSafe();
  if (!ctx) return;

  if (typeof ctx.setExtensionPrompt !== 'function') {
    if (!warnedMissingPromptApi) {
      warnedMissingPromptApi = true;
      console.warn('[DreamActionOptions] 当前酒馆上下文未暴露 setExtensionPrompt，无法自动注入选项提示词。');
    }
    return;
  }

  const settings = getSettings();
  const promptText = forceClear || !isActive ? '' : buildOptionPrompt(settings);
  const pos = ctx.extension_prompt_types?.IN_CHAT ?? 1;
  const role = ctx.extension_prompt_roles?.SYSTEM ?? 0;

  try {
    ctx.setExtensionPrompt(PROMPT_KEY, promptText, pos, 0, false, role);
  } catch (error) {
    console.warn('[DreamActionOptions] 更新扩展提示词失败', error);
  }
}

function normalizeForCompare(str) {
  return String(str || '')
    .replace(/｜/g, '|')
    .replace(/\s+/g, ' ')
    .replace(/\s*\|\s*/g, '|')
    .trim();
}

function unwrapHiddenSpans(container) {
  container.querySelectorAll(`span.${HIDDEN_CLASS}[data-dao-wrapped="1"]`).forEach(span => {
    const parent = span.parentNode;
    if (!parent) return;
    while (span.firstChild) {
      parent.insertBefore(span.firstChild, span);
    }
    parent.removeChild(span);
    parent.normalize();
  });
  container.querySelectorAll(`.${HIDDEN_CLASS}`).forEach(el => {
    el.classList.remove(HIDDEN_CLASS);
  });
}

function hideRawOptionNodes(mesText, extracted) {
  if (!mesText || !extracted || !extracted.found) return;

  // 1. Custom <dream_option> elements that survived sanitization
  mesText.querySelectorAll('dream_option').forEach(node => {
    node.classList.add(HIDDEN_CLASS);
  });

  const targetJoined = normalizeForCompare(extracted.options.join('|'));
  const targetRaw = normalizeForCompare(extracted.rawInner);
  const firstOpt = extracted.options[0] ? normalizeForCompare(extracted.options[0]) : '';
  const lastOpt = extracted.options.length > 1 ? normalizeForCompare(extracted.options[extracted.options.length - 1]) : '';

  const isWholeOptionText = text => {
    const norm = normalizeForCompare(text);
    if (!norm) return false;
    if (/<dream_option\b[\s\S]*<\/dream_option\s*>/i.test(norm) && norm.replace(/<dream_option\b[\s\S]*<\/dream_option\s*>/gi, '').trim() === '') {
      return true;
    }
    if (norm === targetJoined || (targetRaw && norm === targetRaw)) {
      return true;
    }
    // Strip markdown code fence wrappers if AI wrapped the block
    const unfenced = norm.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '').trim();
    if (unfenced === targetJoined || (targetRaw && unfenced === targetRaw)) {
      return true;
    }
    return false;
  };

  // 2. Block elements whose entire text is the raw option block
  const blocks = Array.from(mesText.querySelectorAll('p, div, pre, blockquote'));
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const el = blocks[i];
    if (el.closest(`[${PANEL_ATTR}="1"]`) || el.classList.contains(HIDDEN_CLASS)) continue;
    if (el.querySelector('details, summary, table, iframe')) continue;
    if (isWholeOptionText(el.textContent || '')) {
      el.classList.add(HIDDEN_CLASS);
    }
  }

  // 3. Inline trailing match inside a mixed paragraph (story text + raw options without blank line)
  const walker = document.createTreeWalker(mesText, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let cur;
  while ((cur = walker.nextNode())) {
    const parent = cur.parentElement;
    if (!parent || parent.closest(`.${HIDDEN_CLASS}`) || parent.closest(`[${PANEL_ATTR}="1"]`)) continue;
    textNodes.push(cur);
  }

  for (let i = textNodes.length - 1; i >= 0; i -= 1) {
    const tn = textNodes[i];
    const val = tn.nodeValue || '';
    if (!val.trim()) continue;

    // Case A: escaped or literal <dream_option> or </dream_option> inside text node
    const tagMatch = val.match(/(?:&lt;|＜|<)\s*\/?\s*dream_option\b[\s\S]*$/i);
    if (tagMatch && typeof tagMatch.index === 'number') {
      const wrapNode = tn.splitText(tagMatch.index);
      const span = document.createElement('span');
      span.className = HIDDEN_CLASS;
      span.dataset.daoWrapped = '1';
      wrapNode.parentNode.insertBefore(span, wrapNode);
      span.appendChild(wrapNode);
      continue;
    }

    // Case B: DOMPurify stripped tags, leaving "opt1|opt2|..." appended to a paragraph or between <br>s
    if (firstOpt && lastOpt && /[|｜]/.test(val)) {
      const idx = val.indexOf(extracted.options[0]);
      if (idx >= 0) {
        const tail = val.slice(idx);
        const normTail = normalizeForCompare(tail);
        if (normTail === targetJoined || (targetRaw && normTail === targetRaw)) {
          const wrapNode = tn.splitText(idx);
          const span = document.createElement('span');
          span.className = HIDDEN_CLASS;
          span.dataset.daoWrapped = '1';
          wrapNode.parentNode.insertBefore(span, wrapNode);
          span.appendChild(wrapNode);
        }
      }
    }
  }
}

function findInputTextarea() {
  const selectors = ['#send_textarea', 'textarea[name="send_textarea"]', 'textarea.text_pole'];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

function setTextareaValue(target, nextValue) {
  const proto = window.HTMLTextAreaElement?.prototype;
  const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
  if (descriptor && typeof descriptor.set === 'function') {
    descriptor.set.call(target, nextValue);
  } else {
    target.value = nextValue;
  }
  try {
    target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  } catch (_error) {
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }
  target.dispatchEvent(new Event('change', { bubbles: true }));
  if (typeof window.$ === 'function') {
    window.$(target).trigger('input').trigger('change');
  }
}

function showFeedback(statusEl, message, isError = false) {
  if (statusEl) {
    statusEl.textContent = message;
    statusEl.dataset.error = isError ? '1' : '0';
    statusEl.hidden = false;
    clearTimeout(statusEl._daoTimer);
    statusEl._daoTimer = setTimeout(() => {
      statusEl.hidden = true;
    }, 2200);
  }
  if (isError && window.toastr && typeof window.toastr.warning === 'function') {
    window.toastr.warning(message);
  }
}

function applyOptionChoice(optionText, inputMode, statusEl) {
  const text = String(optionText || '').trim();
  if (!text) {
    showFeedback(statusEl, '选项内容为空', true);
    return;
  }

  const textarea = findInputTextarea();
  if (!textarea) {
    showFeedback(statusEl, '未找到酒馆输入框', true);
    return;
  }
  if (textarea.disabled || textarea.readOnly) {
    showFeedback(statusEl, '输入框当前不可编辑', true);
    return;
  }

  const current = String(textarea.value || '');
  if (current.trimStart().startsWith('/')) {
    showFeedback(statusEl, '输入框内有斜杠命令，请先处理后再点选项', true);
    return;
  }

  const next = current.trim() ? `${current.replace(/\s+$/, '')}\n${text}` : text;
  setTextareaValue(textarea, next);

  if (inputMode === 'direct-send') {
    const sendBtn = document.querySelector('#send_but, [data-testid="send-button"]');
    const isBusy =
      !sendBtn ||
      sendBtn.disabled ||
      sendBtn.classList.contains('displayNone') ||
      window.getComputedStyle(sendBtn).display === 'none';

    if (isBusy) {
      showFeedback(statusEl, '当前正在生成或发送按钮不可用，已改为填入输入框', true);
      return;
    }
    sendBtn.click();
    showFeedback(statusEl, '已发送该选项');
    return;
  }

  try {
    textarea.focus({ preventScroll: false });
    if (typeof textarea.setSelectionRange === 'function') {
      textarea.setSelectionRange(next.length, next.length);
    }
    textarea.scrollTop = textarea.scrollHeight;
  } catch (_error) {
    // Ignore focus restriction on mobile browsers.
  }
  showFeedback(statusEl, '已追加到输入框');
}

function syncAllPanelSettings(settings) {
  document.querySelectorAll(`[${PANEL_ATTR}="1"]`).forEach(panel => {
    panel.dataset.theme = settings.theme;
    panel.classList.toggle('is-collapsed', Boolean(settings.collapsed));

    const themeBtn = panel.querySelector('.dao-pill-theme');
    if (themeBtn) {
      themeBtn.textContent = settings.theme === 'light' ? '浅白' : '酒馆';
      themeBtn.setAttribute('aria-label', `切换皮肤，当前：${settings.theme === 'light' ? '简约浅白' : '跟随酒馆'}`);
    }

    const modeBtn = panel.querySelector('.dao-pill-mode');
    if (modeBtn) {
      modeBtn.textContent = settings.inputMode === 'direct-send' ? '直发' : '追加';
      modeBtn.setAttribute(
        'aria-label',
        `切换点击行为，当前：${settings.inputMode === 'direct-send' ? '直接发送' : '追加到输入框'}`,
      );
    }

    const collapseBtn = panel.querySelector('.dao-pill-collapse');
    if (collapseBtn) {
      collapseBtn.textContent = settings.collapsed ? '展开' : '收起';
      collapseBtn.setAttribute('aria-expanded', String(!settings.collapsed));
    }

    const listEl = panel.querySelector('.dao-list');
    if (listEl) {
      listEl.hidden = Boolean(settings.collapsed);
    }
  });
}

function buildOptionPanel(options, settings, mesId) {
  const panel = document.createElement('section');
  panel.className = 'dao-panel';
  panel.setAttribute(PANEL_ATTR, '1');
  panel.setAttribute('aria-label', '梦境行动选项');
  panel.dataset.mesId = String(mesId);
  panel.dataset.theme = settings.theme;
  panel.dataset.signature = options.join('\u0001');
  if (settings.collapsed) {
    panel.classList.add('is-collapsed');
  }

  const header = document.createElement('div');
  header.className = 'dao-header';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'dao-title-group';

  const title = document.createElement('span');
  title.className = 'dao-title';
  title.textContent = '梦境选项';

  const count = document.createElement('span');
  count.className = 'dao-count';
  count.textContent = `${options.length} 项`;

  titleGroup.append(title, count);

  const controls = document.createElement('div');
  controls.className = 'dao-controls';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'dao-pill dao-pill-theme';
  themeBtn.title = '切换简约皮肤（跟随酒馆 / 简约浅白）';
  themeBtn.textContent = settings.theme === 'light' ? '浅白' : '酒馆';
  themeBtn.addEventListener('click', () => {
    const cur = getSettings();
    const next = saveSettings({ theme: cur.theme === 'light' ? 'tavern' : 'light' });
    syncAllPanelSettings(next);
    syncSettingsForm(next);
  });

  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = 'dao-pill dao-pill-mode';
  modeBtn.title = '切换点击行为（追加到输入框 / 直接发送）';
  modeBtn.textContent = settings.inputMode === 'direct-send' ? '直发' : '追加';
  modeBtn.addEventListener('click', () => {
    const cur = getSettings();
    const next = saveSettings({
      inputMode: cur.inputMode === 'direct-send' ? 'append-input' : 'direct-send',
    });
    syncAllPanelSettings(next);
    syncSettingsForm(next);
  });

  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'dao-pill dao-pill-collapse';
  collapseBtn.setAttribute('aria-expanded', String(!settings.collapsed));
  collapseBtn.textContent = settings.collapsed ? '展开' : '收起';
  collapseBtn.addEventListener('click', () => {
    const cur = getSettings();
    const next = saveSettings({ collapsed: !cur.collapsed });
    syncAllPanelSettings(next);
  });

  controls.append(themeBtn, modeBtn, collapseBtn);
  header.append(titleGroup, controls);

  const statusEl = document.createElement('div');
  statusEl.className = 'dao-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.hidden = true;

  const list = document.createElement('div');
  list.className = 'dao-list';
  list.setAttribute('role', 'list');
  list.hidden = Boolean(settings.collapsed);

  options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dao-option';
    btn.setAttribute('role', 'listitem');

    const num = document.createElement('span');
    num.className = 'dao-option-index';
    num.textContent = String(idx + 1);

    const text = document.createElement('span');
    text.className = 'dao-option-text';
    text.textContent = optText;

    btn.append(num, text);
    btn.addEventListener('click', () => {
      if (btn.classList.contains('is-pending')) return;
      btn.classList.add('is-pending');
      try {
        const cur = getSettings();
        applyOptionChoice(optText, cur.inputMode, statusEl);
      } finally {
        setTimeout(() => btn.classList.remove('is-pending'), 420);
      }
    });

    list.appendChild(btn);
  });

  panel.append(header, statusEl, list);
  return panel;
}

function findLatestAiMessageIndex(chat) {
  if (!Array.isArray(chat)) return -1;
  for (let i = chat.length - 1; i >= 0; i -= 1) {
    const msg = chat[i];
    if (msg && !msg.is_user && !msg.is_system) {
      return i;
    }
  }
  return -1;
}

function renderAllMessages() {
  if (!isActive) return;
  const ctx = getContextSafe();
  const chat = ctx?.chat;
  const chatEl = document.getElementById('chat');
  if (!chatEl || !Array.isArray(chat)) return;

  const settings = getSettings();
  const latestAiIdx = findLatestAiMessageIndex(chat);

  chatEl.querySelectorAll('.mes').forEach(mesEl => {
    const rawId = mesEl.getAttribute('mesid');
    const mesId = rawId !== null ? Number(rawId) : NaN;
    const msg = Number.isInteger(mesId) ? chat[mesId] : null;
    const mesText = mesEl.querySelector('.mes_text');
    const existingPanel = mesEl.querySelector(`[${PANEL_ATTR}="1"]`);

    if (!msg || msg.is_user || msg.is_system || !mesText) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    const extracted = extractDreamOptionBlock(msg.mes || '');
    if (!extracted.found || extracted.options.length === 0) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    // Always hide the raw <dream_option> block in .mes_text so history never leaks pipe text.
    hideRawOptionNodes(mesText, extracted);

    const shouldShowPanel = !settings.onlyShowLatest || mesId === latestAiIdx;
    if (!shouldShowPanel) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    const sig = extracted.options.join('\u0001');
    if (existingPanel && existingPanel.dataset.signature === sig) {
      syncAllPanelSettings(settings);
      return;
    }

    if (existingPanel) existingPanel.remove();
    const panel = buildOptionPanel(extracted.options, settings, mesId);
    const mesBlock = mesEl.querySelector('.mes_block') || mesText.parentElement || mesEl;
    if (mesText.parentElement === mesBlock) {
      mesText.insertAdjacentElement('afterend', panel);
    } else {
      mesBlock.appendChild(panel);
    }
  });
}

function scheduleRender(delayMs = 40) {
  if (!isActive) return;
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    renderTimer = null;
    renderAllMessages();
  }, delayMs);
}

function syncSettingsForm(settings) {
  const root = document.getElementById(SETTINGS_ROOT_ID);
  if (!root) return;

  const setVal = (id, val) => {
    const el = root.querySelector(`#${id}`);
    if (el) el.value = String(val);
  };
  const setChecked = (id, val) => {
    const el = root.querySelector(`#${id}`);
    if (el) el.checked = Boolean(val);
  };

  setVal('dao_mode', settings.mode);
  setVal('dao_option_count', settings.optionCount);
  setVal('dao_theme', settings.theme);
  setVal('dao_input_mode', settings.inputMode);
  setVal('dao_custom_rules', settings.customRules);
  setChecked('dao_only_latest', settings.onlyShowLatest);
  setChecked('dao_strip_history', settings.stripHistoryFromPrompt);
  setChecked('dao_compat_tail', settings.compatTailBlock);
}

function mountSettingsPanel() {
  if (document.getElementById(SETTINGS_ROOT_ID)) {
    syncSettingsForm(getSettings());
    return;
  }

  const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
  if (!host) return;

  const settings = getSettings();
  const root = document.createElement('div');
  root.id = SETTINGS_ROOT_ID;
  root.className = 'dao-settings';

  root.innerHTML = `
    <div class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header">
        <b>梦境行动选项</b>
        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
      </div>
      <div class="inline-drawer-content">
        <div class="dao-setting-row">
          <label for="dao_mode">选项模式</label>
          <select id="dao_mode" class="text_pole">
            <option value="off">关闭（不注入规则）</option>
            <option value="normal">正常推进</option>
            <option value="nsfw">NSFW 推进（自动切换，禁 R18G）</option>
          </select>
        </div>

        <div class="dao-setting-grid">
          <div class="dao-setting-row">
            <label for="dao_option_count">选项数量</label>
            <input id="dao_option_count" class="text_pole" type="number" min="2" max="10" step="1" />
          </div>
          <div class="dao-setting-row">
            <label for="dao_theme">简约皮肤</label>
            <select id="dao_theme" class="text_pole">
              <option value="tavern">跟随酒馆主题</option>
              <option value="light">简约浅白</option>
            </select>
          </div>
        </div>

        <div class="dao-setting-row">
          <label for="dao_input_mode">点击选项行为</label>
          <select id="dao_input_mode" class="text_pole">
            <option value="append-input">追加到输入框（推荐，可再编辑）</option>
            <option value="direct-send">直接发送</option>
          </select>
        </div>

        <label class="dao-checkbox-row" for="dao_only_latest">
          <input id="dao_only_latest" type="checkbox" />
          <span>仅在最新一条 AI 回复显示选项框（旧楼层仍自动隐藏原始标签）</span>
        </label>

        <label class="dao-checkbox-row" for="dao_strip_history">
          <input id="dao_strip_history" type="checkbox" />
          <span>发给 AI 前自动隐藏历史选项（不改动本地聊天记录）</span>
        </label>

        <label class="dao-checkbox-row" for="dao_compat_tail">
          <input id="dao_compat_tail" type="checkbox" />
          <span>兼容 TRANS-AM 等带尾块预设（约束选项放在正文/存档/变量更新之后）</span>
        </label>

        <div class="dao-setting-row">
          <label for="dao_custom_rules">附加自定义规则（可选，留空即用原版规则）</label>
          <textarea id="dao_custom_rules" class="text_pole" rows="3" placeholder="例如：每条选项控制在25字以内；保留1条整活选项"></textarea>
        </div>

        <div class="dao-setting-actions">
          <button id="dao_reset_btn" type="button" class="menu_button">恢复默认设置</button>
        </div>
      </div>
    </div>
  `;

  host.appendChild(root);
  syncSettingsForm(settings);

  const onSelectChange = (id, key, transform = v => v) => {
    const el = root.querySelector(`#${id}`);
    if (!el) return;
    el.addEventListener('change', () => {
      const next = saveSettings({ [key]: transform(el.value) });
      syncExtensionPrompt();
      syncAllPanelSettings(next);
      scheduleRender(10);
    });
  };

  const onCheckChange = (id, key) => {
    const el = root.querySelector(`#${id}`);
    if (!el) return;
    el.addEventListener('change', () => {
      const next = saveSettings({ [key]: Boolean(el.checked) });
      syncExtensionPrompt();
      syncAllPanelSettings(next);
      scheduleRender(10);
    });
  };

  onSelectChange('dao_mode', 'mode');
  onSelectChange('dao_option_count', 'optionCount', v => {
    const clamped = clampOptionCount(v);
    const input = root.querySelector('#dao_option_count');
    if (input) input.value = String(clamped);
    return clamped;
  });
  onSelectChange('dao_theme', 'theme');
  onSelectChange('dao_input_mode', 'inputMode');

  onCheckChange('dao_only_latest', 'onlyShowLatest');
  onCheckChange('dao_strip_history', 'stripHistoryFromPrompt');
  onCheckChange('dao_compat_tail', 'compatTailBlock');

  const customRulesEl = root.querySelector('#dao_custom_rules');
  if (customRulesEl) {
    customRulesEl.addEventListener('input', () => {
      saveSettings({ customRules: customRulesEl.value });
      syncExtensionPrompt();
    });
  }

  const resetBtn = root.querySelector('#dao_reset_btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      const next = saveSettings({ ...DEFAULT_SETTINGS });
      syncSettingsForm(next);
      syncExtensionPrompt();
      syncAllPanelSettings(next);
      scheduleRender(10);
    });
  }
}

function registerEvents() {
  const ctx = getContextSafe();
  const eventSource = ctx?.eventSource;
  const eventTypes = ctx?.eventTypes || ctx?.event_types;
  if (!eventSource || !eventTypes) return;

  const subscribe = (eventKey, handler) => {
    const eventName = eventTypes[eventKey];
    if (!eventName) return;
    eventSource.on(eventName, handler);
    boundEvents.push([eventName, handler]);
  };

  const onRenderTrigger = () => scheduleRender(40);
  const onChatChanged = () => {
    syncExtensionPrompt();
    scheduleRender(80);
  };
  const onAppReady = () => {
    mountSettingsPanel();
    syncExtensionPrompt();
    scheduleRender(60);
  };

  subscribe('APP_READY', onAppReady);
  subscribe('CHARACTER_MESSAGE_RENDERED', onRenderTrigger);
  subscribe('MESSAGE_UPDATED', onRenderTrigger);
  subscribe('MESSAGE_SWIPED', onRenderTrigger);
  subscribe('MESSAGE_EDITED', onRenderTrigger);
  subscribe('MESSAGE_DELETED', onRenderTrigger);
  subscribe('MORE_MESSAGES_LOADED', onRenderTrigger);
  subscribe('GENERATION_ENDED', onRenderTrigger);
  subscribe('CHAT_CHANGED', onChatChanged);
}

function unregisterEvents() {
  const ctx = getContextSafe();
  const eventSource = ctx?.eventSource;
  if (eventSource && typeof eventSource.removeListener === 'function') {
    for (const [eventName, handler] of boundEvents) {
      try {
        eventSource.removeListener(eventName, handler);
      } catch (_error) {
        // Ignore cleanup errors during teardown.
      }
    }
  }
  boundEvents = [];
}

function mount() {
  if (isActive) return;
  isActive = true;

  registerEvents();
  syncExtensionPrompt();

  const mountDom = () => {
    if (!isActive) return;
    mountSettingsPanel();
    scheduleRender(60);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountDom, { once: true });
  } else {
    mountDom();
  }
}

function unmount() {
  if (!isActive) return;
  isActive = false;

  clearTimeout(renderTimer);
  renderTimer = null;

  unregisterEvents();
  syncExtensionPrompt(true);

  document.querySelectorAll(`[${PANEL_ATTR}="1"]`).forEach(panel => panel.remove());
  const chatEl = document.getElementById('chat');
  if (chatEl) {
    unwrapHiddenSpans(chatEl);
  }
  const settingsRoot = document.getElementById(SETTINGS_ROOT_ID);
  if (settingsRoot) settingsRoot.remove();
}

// Registered globally per SillyTavern's manifest.generate_interceptor contract.
globalThis.DreamActionOptions_interceptGeneration = async function (chat, _contextSize, _abort, type) {
  if (!isActive) return;

  const settings = getSettings();

  // Do not inject action options during background quiet prompts or impersonation.
  if (type === 'quiet' || type === 'impersonate') {
    syncExtensionPrompt(true);
    return;
  }

  syncExtensionPrompt(false);
  cleanChatForGeneration(chat, settings.stripHistoryFromPrompt);
};

// Lifecycle hooks for SillyTavern v1.17+ / v1.18+
export function onActivate() {
  mount();
}

export function onEnable() {
  mount();
}

export function onDisable() {
  unmount();
}

export function onClean() {
  const ctx = getContextSafe();
  if (ctx?.extensionSettings && Object.hasOwn(ctx.extensionSettings, MODULE_NAME)) {
    delete ctx.extensionSettings[MODULE_NAME];
    ctx.saveSettingsDebounced?.();
  }
}

// Legacy fallback for SillyTavern v1.14–v1.16 where manifest.hooks is not invoked.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const bootFallback = () => {
    if (!isActive) mount();
  };
  if (typeof window.jQuery === 'function') {
    window.jQuery(bootFallback);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootFallback, { once: true });
  } else {
    queueMicrotask(bootFallback);
  }
}
