import {
  MODULE_NAME,
  PROMPT_KEY,
  DEFAULT_DIRECTOR_QUESTIONS,
  DEFAULT_POLISH_PROMPT,
  DEFAULT_SETTINGS,
  cloneDirectorQuestions,
  clampOptionCount,
  mergeSettings,
  extractDreamOptionBlock,
  stripDreamOptionsForPrompt,
  buildOptionPrompt,
  assembleDirectorDirective,
  buildOpenAIChatUrl,
  buildOpenAIModelsUrl,
  parseModelListResponse,
  stripReasoningOutput,
  buildDraftPolishMessages,
  buildQuestionPolishMessages,
  parsePolishedQuestionsJson,
  cleanChatForGeneration,
} from './core.js';

const PANEL_ATTR = 'data-dao-panel';
const HIDDEN_CLASS = 'dao-hidden-raw';
const SETTINGS_ROOT_ID = 'dao_settings_root';

let isActive = false;
let isPolishingInternal = false;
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

function getRecentContextSnippet(maxChars = 900) {
  const ctx = getContextSafe();
  const chat = ctx?.chat;
  if (!Array.isArray(chat) || chat.length === 0) return '';

  const picked = [];
  for (let i = chat.length - 1; i >= 0 && picked.length < 2; i -= 1) {
    const msg = chat[i];
    if (!msg || msg.is_system || typeof msg.mes !== 'string') continue;
    const cleaned = stripDreamOptionsForPrompt(msg.mes)
      .replace(/<(think|thinking|thought|cot|[a-zA-Z0-9_]+_cot)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<\/?(?:ta|tw)_[a-zA-Z0-9_:-]+\b[^>]*>/gi, '')
      .trim();
    if (!cleaned) continue;
    const roleLabel = msg.is_user ? '用户' : msg.name || '叙事';
    picked.unshift(`[${roleLabel}] ${cleaned.slice(-Math.floor(maxChars / 2))}`);
  }
  return picked.join('\n\n').slice(-maxChars);
}

async function callPolishApi(systemPrompt, userPrompt, settings) {
  const cfg = mergeSettings(settings);

  if (cfg.apiMode === 'custom-openai') {
    const url = buildOpenAIChatUrl(cfg.apiBaseUrl);
    if (!url) {
      throw new Error('请先在扩展设置中填写副 API 地址（Base URL）');
    }
    if (!cfg.apiModel) {
      throw new Error('请先在扩展设置中填写副 API 模型名称（Model）');
    }

    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey && cfg.apiKey.trim()) {
      headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
    }

    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.apiModel,
          temperature: 0.7,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
    } catch (_networkError) {
      throw new Error('副 API 请求失败（可能是网络不可达或中转站未开启浏览器跨域 CORS，可改用“复用酒馆主 API”）');
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 180);
      } catch (_err) {
        // ignore body read error
      }
      throw new Error(`副 API 返回 HTTP ${response.status}${detail ? `：${detail}` : ''}`);
    }

    const data = await response.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    let text = '';
    if (typeof rawContent === 'string') {
      text = rawContent;
    } else if (Array.isArray(rawContent)) {
      text = rawContent
        .map(part => (typeof part === 'string' ? part : part?.text || ''))
        .join('');
    }
    const cleaned = stripReasoningOutput(text);
    if (!cleaned) {
      throw new Error('副 API 返回内容为空');
    }
    return cleaned;
  }

  // Default: reuse current SillyTavern connection via generateRaw
  const ctx = getContextSafe();
  if (!ctx || typeof ctx.generateRaw !== 'function') {
    throw new Error('当前酒馆上下文不支持 generateRaw，请在扩展设置切换到“自定义副 API”');
  }

  isPolishingInternal = true;
  try {
    const result = await ctx.generateRaw({
      prompt: userPrompt,
      systemPrompt,
      quietToLoud: false,
    });
    const cleaned = stripReasoningOutput(typeof result === 'string' ? result : String(result || ''));
    if (!cleaned) {
      throw new Error('主 API 返回内容为空');
    }
    return cleaned;
  } finally {
    isPolishingInternal = false;
  }
}

async function fetchAvailableModels(settings) {
  const cfg = mergeSettings(settings);
  const url = buildOpenAIModelsUrl(cfg.apiBaseUrl);
  if (!url) {
    throw new Error('请先填写副 API 地址（Base URL）');
  }

  const headers = {};
  if (cfg.apiKey && cfg.apiKey.trim()) {
    headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  }

  let response;
  try {
    response = await fetch(url, { method: 'GET', headers });
  } catch (_networkError) {
    throw new Error('拉取模型列表失败（可能是网络不通或中转站未开浏览器跨域 CORS，可继续手动填写模型名）');
  }

  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 140);
    } catch (_err) {
      // ignore body read error
    }
    throw new Error(`拉取模型列表返回 HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }

  const payload = await response.json();
  const models = parseModelListResponse(payload);
  if (models.length === 0) {
    throw new Error('接口已响应，但未解析到可用模型，请手动填写模型名称');
  }
  return models;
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

  mesText.querySelectorAll('dream_option').forEach(node => {
    node.classList.add(HIDDEN_CLASS);
  });

  const targetJoined = normalizeForCompare(extracted.options.join('|'));
  const targetRaw = normalizeForCompare(extracted.rawInner);
  const firstOpt = extracted.options[0] ? normalizeForCompare(extracted.options[0]) : '';
  const lastOpt =
    extracted.options.length > 1 ? normalizeForCompare(extracted.options[extracted.options.length - 1]) : '';

  const isWholeOptionText = text => {
    const norm = normalizeForCompare(text);
    if (!norm) return false;
    if (
      /<dream_option\b[\s\S]*<\/dream_option\s*>/i.test(norm) &&
      norm.replace(/<dream_option\b[\s\S]*<\/dream_option\s*>/gi, '').trim() === ''
    ) {
      return true;
    }
    if (norm === targetJoined || (targetRaw && norm === targetRaw)) {
      return true;
    }
    const unfenced = norm.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '').trim();
    if (unfenced === targetJoined || (targetRaw && unfenced === targetRaw)) {
      return true;
    }
    return false;
  };

  const blocks = Array.from(mesText.querySelectorAll('p, div, pre, blockquote'));
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const el = blocks[i];
    if (el.closest(`[${PANEL_ATTR}="1"]`) || el.classList.contains(HIDDEN_CLASS)) continue;
    if (el.querySelector('details, summary, table, iframe')) continue;
    if (isWholeOptionText(el.textContent || '')) {
      el.classList.add(HIDDEN_CLASS);
    }
  }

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

function showFeedback(statusEl, message, isError = false, durationMs = 2600) {
  if (statusEl) {
    statusEl.textContent = message;
    statusEl.dataset.error = isError ? '1' : '0';
    statusEl.hidden = false;
    clearTimeout(statusEl._daoTimer);
    if (durationMs > 0) {
      statusEl._daoTimer = setTimeout(() => {
        statusEl.hidden = true;
      }, durationMs);
    }
  }
  if (isError && window.toastr && typeof window.toastr.warning === 'function') {
    window.toastr.warning(message);
  }
}

function applyTextToChat(optionText, inputMode, statusEl) {
  const text = String(optionText || '').trim();
  if (!text) {
    showFeedback(statusEl, '请先点选至少一项或在下方输入推进内容', true);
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
    showFeedback(statusEl, '输入框内有斜杠命令，请先处理后再操作', true);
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
    showFeedback(statusEl, '已发送推进指引');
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

function createRuleEditorWidget({ onSaved, compact = false }) {
  const wrap = document.createElement('div');
  wrap.className = compact ? 'dao-rule-editor dao-rule-editor--compact' : 'dao-rule-editor';

  let activeTab = 'q1';
  let draftQuestions = cloneDirectorQuestions(getSettings().directorQuestions);
  let previousBeforePolish = null;

  const tabsBar = document.createElement('div');
  tabsBar.className = 'dao-editor-tabs';

  const tabMeta = [
    { key: 'q1', label: 'Q1 视角与走向' },
    { key: 'q2', label: 'Q2 拍法与侧重' },
    { key: 'q3', label: 'Q3 NSFW/氛围' },
  ];

  const hintEl = document.createElement('div');
  hintEl.className = 'dao-editor-hint';

  const fieldsHost = document.createElement('div');
  fieldsHost.className = 'dao-editor-fields';

  const statusEl = document.createElement('div');
  statusEl.className = 'dao-status';
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;

  const actionsBar = document.createElement('div');
  actionsBar.className = 'dao-editor-actions';

  const polishBtn = document.createElement('button');
  polishBtn.type = 'button';
  polishBtn.className = 'dao-btn dao-btn-accent';
  polishBtn.textContent = '✨ AI 润色规则';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'dao-btn';
  undoBtn.textContent = '撤销润色';
  undoBtn.hidden = true;

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'dao-btn dao-btn-primary';
  saveBtn.textContent = '保存生效';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'dao-btn';
  resetBtn.textContent = '恢复默认';

  actionsBar.append(polishBtn, undoBtn, saveBtn, resetBtn);

  function renderFields() {
    tabsBar.querySelectorAll('.dao-editor-tab').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.tab === activeTab);
    });

    if (activeTab === 'q1') {
      hintEl.textContent = '修改 Q1 会直接影响下一轮 AI 推荐给你的 4 条视角与剧情走向（保存后下一轮生效）。';
    } else if (activeTab === 'q2') {
      hintEl.textContent = '修改 Q2 会立即更新卡片上的拍法/侧重点按钮，并在勾选后发给主 AI。';
    } else {
      hintEl.textContent = '修改 Q3 会立即更新卡片上的尺度/氛围按钮（说明留空表示该项默认不额外干预）。';
    }

    fieldsHost.innerHTML = '';
    const qObj = draftQuestions[activeTab];

    const titleRow = document.createElement('div');
    titleRow.className = 'dao-field-row';
    const titleLabel = document.createElement('label');
    titleLabel.textContent = `${activeTab.toUpperCase()} 问题标题`;
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'dao-input';
    titleInput.value = qObj.title;
    titleInput.addEventListener('input', () => {
      qObj.title = titleInput.value;
    });
    titleRow.append(titleLabel, titleInput);
    fieldsHost.appendChild(titleRow);

    qObj.slots.forEach((slot, idx) => {
      const card = document.createElement('div');
      card.className = 'dao-slot-edit-card';

      const headRow = document.createElement('div');
      headRow.className = 'dao-slot-edit-head';

      const badge = document.createElement('span');
      badge.className = 'dao-slot-badge';
      badge.textContent = `选项 ${idx + 1}`;

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'dao-input dao-input-sm';
      nameInput.placeholder = '短标题（如：激进推进）';
      nameInput.value = slot.label;
      nameInput.addEventListener('input', () => {
        slot.label = nameInput.value;
      });

      headRow.append(badge, nameInput);

      const descInput = document.createElement('textarea');
      descInput.className = 'dao-textarea dao-textarea-sm';
      descInput.rows = 2;
      descInput.placeholder =
        activeTab === 'q1'
          ? '填写希望 AI 按什么视角与风格推荐此项，例如：【主角视角】激进推进，主动挑起冲突…'
          : '填写选中此项时发给 AI 的具体指引（留空表示默认不额外干预）';
      descInput.value = slot.desc;
      descInput.addEventListener('input', () => {
        slot.desc = descInput.value;
      });

      card.append(headRow, descInput);
      fieldsHost.appendChild(card);
    });
  }

  tabMeta.forEach(t => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dao-editor-tab';
    btn.dataset.tab = t.key;
    btn.textContent = t.label;
    btn.addEventListener('click', () => {
      activeTab = t.key;
      renderFields();
    });
    tabsBar.appendChild(btn);
  });

  polishBtn.addEventListener('click', async () => {
    if (polishBtn.disabled) return;
    polishBtn.disabled = true;
    const origText = polishBtn.textContent;
    polishBtn.textContent = '润色中...';
    showFeedback(statusEl, '正在调用 AI 润色 Q1/Q2/Q3 规则...', false, 0);

    try {
      const settings = getSettings();
      const { systemPrompt, userPrompt } = buildQuestionPolishMessages(draftQuestions, settings.polishPrompt);
      const raw = await callPolishApi(systemPrompt, userPrompt, settings);
      const polished = parsePolishedQuestionsJson(raw, draftQuestions);
      previousBeforePolish = cloneDirectorQuestions(draftQuestions);
      draftQuestions = polished;
      undoBtn.hidden = false;
      renderFields();
      showFeedback(statusEl, '润色完成！检查无误后点“保存生效”，不满意可点“撤销润色”。', false, 5000);
    } catch (error) {
      showFeedback(statusEl, error instanceof Error ? error.message : '润色失败', true, 5000);
    } finally {
      polishBtn.disabled = false;
      polishBtn.textContent = origText;
    }
  });

  undoBtn.addEventListener('click', () => {
    if (!previousBeforePolish) return;
    draftQuestions = cloneDirectorQuestions(previousBeforePolish);
    previousBeforePolish = null;
    undoBtn.hidden = true;
    renderFields();
    showFeedback(statusEl, '已恢复润色前的规则');
  });

  saveBtn.addEventListener('click', () => {
    const normalized = cloneDirectorQuestions(draftQuestions);
    draftQuestions = normalized;
    const next = saveSettings({ directorQuestions: normalized });
    syncExtensionPrompt();
    syncSettingsForm(next);
    showFeedback(statusEl, '已保存！Q2/Q3 立即刷新，Q1 将从下一轮开始生效。');
    if (typeof onSaved === 'function') {
      onSaved(next);
    }
  });

  resetBtn.addEventListener('click', () => {
    previousBeforePolish = cloneDirectorQuestions(draftQuestions);
    draftQuestions = cloneDirectorQuestions(DEFAULT_DIRECTOR_QUESTIONS);
    undoBtn.hidden = false;
    renderFields();
    showFeedback(statusEl, '已载入默认规则，点“保存生效”应用');
  });

  wrap.append(tabsBar, hintEl, fieldsHost, statusEl, actionsBar);
  renderFields();

  wrap._syncFromSettings = newSettings => {
    draftQuestions = cloneDirectorQuestions(newSettings.directorQuestions);
    renderFields();
  };

  return wrap;
}

function syncAllPanelSettings(settings) {
  document.querySelectorAll(`[${PANEL_ATTR}="1"]`).forEach(panel => {
    panel.dataset.theme = settings.theme;
    panel.classList.toggle('is-collapsed', Boolean(settings.collapsed));

    const themeBtn = panel.querySelector('.dao-pill-theme');
    if (themeBtn) {
      themeBtn.textContent = settings.theme === 'light' ? '浅白' : '酒馆';
    }

    const modeBtn = panel.querySelector('.dao-pill-mode');
    if (modeBtn) {
      modeBtn.textContent = settings.inputMode === 'direct-send' ? '直发' : '追加';
    }

    const collapseBtn = panel.querySelector('.dao-pill-collapse');
    if (collapseBtn) {
      collapseBtn.textContent = settings.collapsed ? '展开' : '收起';
      collapseBtn.setAttribute('aria-expanded', String(!settings.collapsed));
    }

    const bodyEl = panel.querySelector('.dao-body');
    if (bodyEl) {
      bodyEl.hidden = Boolean(settings.collapsed);
    }

    const primarySendBtn = panel.querySelector('.dao-send-primary');
    if (primarySendBtn) {
      primarySendBtn.textContent = settings.inputMode === 'direct-send' ? '直接发送' : '填入输入框';
    }
  });
}

function buildHeaderBar(titleText, countText, settings, extraButtons = []) {
  const header = document.createElement('div');
  header.className = 'dao-header';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'dao-title-group';

  const title = document.createElement('span');
  title.className = 'dao-title';
  title.textContent = titleText;

  const count = document.createElement('span');
  count.className = 'dao-count';
  count.textContent = countText;

  titleGroup.append(title, count);

  const controls = document.createElement('div');
  controls.className = 'dao-controls';

  extraButtons.forEach(btn => controls.appendChild(btn));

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
  return header;
}

function buildClassicPanel(options, settings, mesId) {
  const panel = document.createElement('section');
  panel.className = 'dao-panel';
  panel.setAttribute(PANEL_ATTR, '1');
  panel.setAttribute('aria-label', '梦境行动选项');
  panel.dataset.mesId = String(mesId);
  panel.dataset.mode = 'classic';
  panel.dataset.theme = settings.theme;
  panel.dataset.signature = `classic|${options.join('\u0001')}`;
  if (settings.collapsed) panel.classList.add('is-collapsed');

  const header = buildHeaderBar('梦境选项', `${options.length} 项`, settings);

  const statusEl = document.createElement('div');
  statusEl.className = 'dao-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.hidden = true;

  const body = document.createElement('div');
  body.className = 'dao-body';
  body.hidden = Boolean(settings.collapsed);

  const list = document.createElement('div');
  list.className = 'dao-list';
  list.setAttribute('role', 'list');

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
        applyTextToChat(optText, cur.inputMode, statusEl);
      } finally {
        setTimeout(() => btn.classList.remove('is-pending'), 420);
      }
    });

    list.appendChild(btn);
  });

  body.appendChild(list);
  panel.append(header, statusEl, body);
  return panel;
}

function buildDirectorPanel(options, settings, mesId) {
  const panel = document.createElement('section');
  panel.className = 'dao-panel dao-panel--director';
  panel.setAttribute(PANEL_ATTR, '1');
  panel.setAttribute('aria-label', '群像导演台');
  panel.dataset.mesId = String(mesId);
  panel.dataset.mode = 'director';
  panel.dataset.theme = settings.theme;
  panel.dataset.signature = `director|${JSON.stringify(settings.directorQuestions)}|${options.join('\u0001')}`;
  if (settings.collapsed) panel.classList.add('is-collapsed');

  const state = {
    q1Index: -1,
    q1Custom: '',
    q2Index: -1,
    q2Custom: '',
    q3Index: 0,
    q3Custom: '',
    draftBeforePolish: null,
  };

  const ruleToggleBtn = document.createElement('button');
  ruleToggleBtn.type = 'button';
  ruleToggleBtn.className = 'dao-pill dao-pill-rules';
  ruleToggleBtn.title = '编辑 Q1 / Q2 / Q3 选项规则与方向';
  ruleToggleBtn.textContent = '⚙ 规则';
  ruleToggleBtn.setAttribute('aria-expanded', 'false');

  const header = buildHeaderBar('群像导演台', `${options.length} 线`, settings, [ruleToggleBtn]);

  const statusEl = document.createElement('div');
  statusEl.className = 'dao-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.hidden = true;

  const body = document.createElement('div');
  body.className = 'dao-body';
  body.hidden = Boolean(settings.collapsed);

  // Inline collapsible Q1/Q2/Q3 rule editor drawer
  const ruleDrawer = document.createElement('div');
  ruleDrawer.className = 'dao-rule-drawer';
  ruleDrawer.hidden = true;
  const ruleWidget = createRuleEditorWidget({
    compact: true,
    onSaved: () => {
      scheduleRender(10);
    },
  });
  ruleDrawer.appendChild(ruleWidget);

  ruleToggleBtn.addEventListener('click', () => {
    const nextOpen = ruleDrawer.hidden;
    ruleDrawer.hidden = !nextOpen;
    ruleToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    ruleToggleBtn.classList.toggle('is-active', nextOpen);
    if (nextOpen && typeof ruleWidget._syncFromSettings === 'function') {
      ruleWidget._syncFromSettings(getSettings());
    }
  });

  const qs = settings.directorQuestions;

  // Draft box & updater
  const draftTextarea = document.createElement('textarea');
  draftTextarea.className = 'dao-textarea dao-draft-box';
  draftTextarea.rows = 4;
  draftTextarea.placeholder = '点选上方 Q1 / Q2 / Q3 自动生成本轮推进指引，你也可以直接在这里增删修改…';

  const undoDraftBtn = document.createElement('button');
  undoDraftBtn.type = 'button';
  undoDraftBtn.className = 'dao-btn';
  undoDraftBtn.textContent = '撤销润色';
  undoDraftBtn.hidden = true;

  function refreshDraftFromSelection() {
    const curQs = getSettings().directorQuestions;
    const q1Text = state.q1Index >= 0 ? options[state.q1Index] || '' : '';
    const q2Slot = state.q2Index >= 0 ? curQs.q2.slots[state.q2Index] || null : null;
    const rawQ3 = state.q3Index >= 0 ? curQs.q3.slots[state.q3Index] || null : null;
    const q3Slot = rawQ3 && rawQ3.desc ? rawQ3 : null;

    draftTextarea.value = assembleDirectorDirective({
      questions: curQs,
      q1Text,
      q1Custom: state.q1Custom,
      q2Slot,
      q2Custom: state.q2Custom,
      q3Slot,
      q3Custom: state.q3Custom,
    });
    state.draftBeforePolish = null;
    undoDraftBtn.hidden = true;
  }

  // --- Q1 Section ---
  const q1Section = document.createElement('div');
  q1Section.className = 'dao-q-section';

  const q1Title = document.createElement('div');
  q1Title.className = 'dao-q-title';
  q1Title.textContent = `Q1 · ${qs.q1.title}`;

  const q1List = document.createElement('div');
  q1List.className = 'dao-list';

  options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dao-option';
    btn.setAttribute('aria-pressed', 'false');

    const num = document.createElement('span');
    num.className = 'dao-option-index';
    num.textContent = String(idx + 1);

    const text = document.createElement('span');
    text.className = 'dao-option-text';
    text.textContent = optText;

    btn.append(num, text);
    btn.addEventListener('click', () => {
      state.q1Index = state.q1Index === idx ? -1 : idx;
      q1List.querySelectorAll('.dao-option').forEach((node, i) => {
        const selected = i === state.q1Index;
        node.classList.toggle('is-selected', selected);
        node.setAttribute('aria-pressed', String(selected));
      });
      refreshDraftFromSelection();
    });
    q1List.appendChild(btn);
  });

  const q1CustomInput = document.createElement('input');
  q1CustomInput.type = 'text';
  q1CustomInput.className = 'dao-input dao-q-custom';
  q1CustomInput.placeholder = '自定义视角或剧情走向（可选，如：切到某配角，直接摊牌）';
  q1CustomInput.addEventListener('input', () => {
    state.q1Custom = q1CustomInput.value;
    refreshDraftFromSelection();
  });

  q1Section.append(q1Title, q1List, q1CustomInput);

  // --- Q2 Section ---
  const q2Section = document.createElement('div');
  q2Section.className = 'dao-q-section';

  const q2Title = document.createElement('div');
  q2Title.className = 'dao-q-title';
  q2Title.textContent = `Q2 · ${qs.q2.title}`;

  const q2Chips = document.createElement('div');
  q2Chips.className = 'dao-chip-group';

  const q2DescHint = document.createElement('div');
  q2DescHint.className = 'dao-chip-hint';
  q2DescHint.hidden = true;

  qs.q2.slots.forEach((slot, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'dao-chip';
    chip.textContent = slot.label;
    chip.title = slot.desc || slot.label;
    chip.setAttribute('aria-pressed', 'false');
    chip.addEventListener('click', () => {
      state.q2Index = state.q2Index === idx ? -1 : idx;
      q2Chips.querySelectorAll('.dao-chip').forEach((node, i) => {
        const selected = i === state.q2Index;
        node.classList.toggle('is-selected', selected);
        node.setAttribute('aria-pressed', String(selected));
      });
      if (state.q2Index >= 0 && slot.desc) {
        q2DescHint.textContent = slot.desc;
        q2DescHint.hidden = false;
      } else {
        q2DescHint.hidden = true;
      }
      refreshDraftFromSelection();
    });
    q2Chips.appendChild(chip);
  });

  const q2CustomInput = document.createElement('input');
  q2CustomInput.type = 'text';
  q2CustomInput.className = 'dao-input dao-q-custom';
  q2CustomInput.placeholder = '补充拍法/节奏要求（可选）';
  q2CustomInput.addEventListener('input', () => {
    state.q2Custom = q2CustomInput.value;
    refreshDraftFromSelection();
  });

  q2Section.append(q2Title, q2Chips, q2DescHint, q2CustomInput);

  // --- Q3 Section ---
  const q3Section = document.createElement('div');
  q3Section.className = 'dao-q-section';

  const q3Title = document.createElement('div');
  q3Title.className = 'dao-q-title';
  q3Title.textContent = `Q3 · ${qs.q3.title}`;

  const q3Chips = document.createElement('div');
  q3Chips.className = 'dao-chip-group';

  qs.q3.slots.forEach((slot, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'dao-chip';
    chip.textContent = slot.label;
    chip.title = slot.desc || slot.label;
    const initSelected = idx === state.q3Index;
    chip.classList.toggle('is-selected', initSelected);
    chip.setAttribute('aria-pressed', String(initSelected));
    chip.addEventListener('click', () => {
      state.q3Index = state.q3Index === idx ? -1 : idx;
      q3Chips.querySelectorAll('.dao-chip').forEach((node, i) => {
        const selected = i === state.q3Index;
        node.classList.toggle('is-selected', selected);
        node.setAttribute('aria-pressed', String(selected));
      });
      refreshDraftFromSelection();
    });
    q3Chips.appendChild(chip);
  });

  const q3CustomInput = document.createElement('input');
  q3CustomInput.type = 'text';
  q3CustomInput.className = 'dao-input dao-q-custom';
  q3CustomInput.placeholder = '补充 NSFW 或氛围偏好（可选，默认禁 R18G）';
  q3CustomInput.addEventListener('input', () => {
    state.q3Custom = q3CustomInput.value;
    refreshDraftFromSelection();
  });

  q3Section.append(q3Title, q3Chips, q3CustomInput);

  // --- Draft & Polish Action Area ---
  const draftSection = document.createElement('div');
  draftSection.className = 'dao-draft-section';

  const draftHeader = document.createElement('div');
  draftHeader.className = 'dao-q-title';
  draftHeader.textContent = '本轮推进内容（可直接修改或 AI 润色）';

  const draftActions = document.createElement('div');
  draftActions.className = 'dao-draft-actions';

  const polishDraftBtn = document.createElement('button');
  polishDraftBtn.type = 'button';
  polishDraftBtn.className = 'dao-btn dao-btn-accent';
  polishDraftBtn.textContent = '✨ AI 润色';

  polishDraftBtn.addEventListener('click', async () => {
    const rawDraft = draftTextarea.value.trim();
    if (!rawDraft) {
      showFeedback(statusEl, '请先点选上方选项或在草稿框写几句想法再润色', true);
      return;
    }
    if (polishDraftBtn.disabled) return;
    polishDraftBtn.disabled = true;
    const origLabel = polishDraftBtn.textContent;
    polishDraftBtn.textContent = '润色中...';
    showFeedback(statusEl, '正在调用 AI 润色推进内容...', false, 0);

    try {
      const curSettings = getSettings();
      const contextSnippet = curSettings.polishIncludeContext ? getRecentContextSnippet() : '';
      const { systemPrompt, userPrompt } = buildDraftPolishMessages(
        rawDraft,
        contextSnippet,
        curSettings.polishPrompt,
      );
      const polished = await callPolishApi(systemPrompt, userPrompt, curSettings);
      state.draftBeforePolish = rawDraft;
      draftTextarea.value = polished;
      undoDraftBtn.hidden = false;
      showFeedback(statusEl, '润色完成！可直接修改或点发送');
    } catch (error) {
      showFeedback(statusEl, error instanceof Error ? error.message : '润色失败', true, 5000);
    } finally {
      polishDraftBtn.disabled = false;
      polishDraftBtn.textContent = origLabel;
    }
  });

  undoDraftBtn.addEventListener('click', () => {
    if (state.draftBeforePolish === null) return;
    draftTextarea.value = state.draftBeforePolish;
    state.draftBeforePolish = null;
    undoDraftBtn.hidden = true;
    showFeedback(statusEl, '已撤销润色');
  });

  const sendPrimaryBtn = document.createElement('button');
  sendPrimaryBtn.type = 'button';
  sendPrimaryBtn.className = 'dao-btn dao-btn-primary dao-send-primary';
  sendPrimaryBtn.textContent = settings.inputMode === 'direct-send' ? '直接发送' : '填入输入框';
  sendPrimaryBtn.addEventListener('click', () => {
    if (sendPrimaryBtn.disabled) return;
    sendPrimaryBtn.disabled = true;
    try {
      const cur = getSettings();
      applyTextToChat(draftTextarea.value, cur.inputMode, statusEl);
    } finally {
      setTimeout(() => {
        sendPrimaryBtn.disabled = false;
      }, 420);
    }
  });

  draftActions.append(polishDraftBtn, undoDraftBtn, sendPrimaryBtn);
  draftSection.append(draftHeader, draftTextarea, draftActions);

  body.append(ruleDrawer, q1Section, q2Section, q3Section, draftSection);
  panel.append(header, statusEl, body);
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

    hideRawOptionNodes(mesText, extracted);

    const shouldShowPanel = !settings.onlyShowLatest || mesId === latestAiIdx;
    if (!shouldShowPanel) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    const isDirector = settings.mode === 'director';
    const nextSig = isDirector
      ? `director|${JSON.stringify(settings.directorQuestions)}|${extracted.options.join('\u0001')}`
      : `classic|${extracted.options.join('\u0001')}`;

    if (existingPanel && existingPanel.dataset.signature === nextSig) {
      syncAllPanelSettings(settings);
      return;
    }

    if (existingPanel) existingPanel.remove();
    const panel = isDirector
      ? buildDirectorPanel(extracted.options, settings, mesId)
      : buildClassicPanel(extracted.options, settings, mesId);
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
  setVal('dao_api_mode', settings.apiMode);
  setVal('dao_api_base_url', settings.apiBaseUrl);
  setVal('dao_api_key', settings.apiKey);
  setVal('dao_api_model', settings.apiModel);
  setVal('dao_polish_prompt', settings.polishPrompt);
  setChecked('dao_only_latest', settings.onlyShowLatest);
  setChecked('dao_strip_history', settings.stripHistoryFromPrompt);
  setChecked('dao_compat_tail', settings.compatTailBlock);
  setChecked('dao_polish_context', settings.polishIncludeContext);

  const countRow = root.querySelector('#dao_option_count_wrap');
  if (countRow) {
    countRow.hidden = settings.mode === 'director' || settings.mode === 'off';
  }
  const customApiBox = root.querySelector('#dao_custom_api_fields');
  if (customApiBox) {
    customApiBox.hidden = settings.apiMode !== 'custom-openai';
  }

  const ruleEditor = root.querySelector('.dao-rule-editor');
  if (ruleEditor && typeof ruleEditor._syncFromSettings === 'function') {
    ruleEditor._syncFromSettings(settings);
  }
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
        <b>梦境行动选项 · 群像导演台</b>
        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
      </div>
      <div class="inline-drawer-content">
        <div class="dao-setting-row">
          <label for="dao_mode">工作模式</label>
          <select id="dao_mode" class="text_pole">
            <option value="director">群像导演台（Q1/Q2/Q3 可编辑问答 + AI 润色）</option>
            <option value="nsfw">经典梦境选项 · NSFW 推进（6 项一键点选）</option>
            <option value="normal">经典梦境选项 · 正常推进</option>
            <option value="off">关闭（不注入规则）</option>
          </select>
        </div>

        <div class="dao-setting-grid">
          <div class="dao-setting-row">
            <label for="dao_theme">简约皮肤</label>
            <select id="dao_theme" class="text_pole">
              <option value="tavern">跟随酒馆主题</option>
              <option value="light">简约浅白</option>
            </select>
          </div>
          <div class="dao-setting-row">
            <label for="dao_input_mode">默认点击行为</label>
            <select id="dao_input_mode" class="text_pole">
              <option value="append-input">追加到输入框</option>
              <option value="direct-send">直接发送</option>
            </select>
          </div>
        </div>

        <div class="dao-setting-row" id="dao_option_count_wrap">
          <label for="dao_option_count">经典模式选项数量</label>
          <input id="dao_option_count" class="text_pole" type="number" min="2" max="10" step="1" />
        </div>

        <label class="dao-checkbox-row" for="dao_only_latest">
          <input id="dao_only_latest" type="checkbox" />
          <span>仅在最新一条 AI 回复显示卡片（旧楼层仍自动隐藏原始标签）</span>
        </label>

        <label class="dao-checkbox-row" for="dao_strip_history">
          <input id="dao_strip_history" type="checkbox" />
          <span>发给 AI 前自动隐藏历史选项（不改动本地聊天记录）</span>
        </label>

        <label class="dao-checkbox-row" for="dao_compat_tail">
          <input id="dao_compat_tail" type="checkbox" />
          <span>兼容 TRANS-AM 等带尾块预设（约束选项排在正文/存档/变量更新之后）</span>
        </label>

        <div class="dao-setting-row">
          <label for="dao_custom_rules">附加全局规则（可选，留空即按上方配置）</label>
          <textarea id="dao_custom_rules" class="text_pole" rows="2" placeholder="例如：每条控制在30字以内；偏好暗黑悬疑基调"></textarea>
        </div>

        <hr class="sysHR" />
        <div class="dao-section-heading">Q1 / Q2 / Q3 自定义编辑面板（聊天卡片里点「⚙ 规则」也可直改）</div>
        <div id="dao_settings_rule_editor_host"></div>

        <hr class="sysHR" />
        <div class="dao-section-heading">✨ AI 润色 API 配置</div>

        <div class="dao-setting-row">
          <label for="dao_api_mode">润色接口通道</label>
          <select id="dao_api_mode" class="text_pole">
            <option value="reuse-st">复用酒馆当前主 API（免填 Key、无跨域问题）</option>
            <option value="custom-openai">自定义 OpenAI 兼容副 API（可用高速便宜小模型）</option>
          </select>
        </div>

        <div id="dao_custom_api_fields" class="dao-custom-api-box">
          <div class="dao-setting-row">
            <label for="dao_api_base_url">副 API 地址（Base URL）</label>
            <input id="dao_api_base_url" class="text_pole" type="text" placeholder="例如：https://api.openai.com/v1" />
          </div>
          <div class="dao-setting-row">
            <label for="dao_api_key">API Key（仅保存在你本地酒馆设置，不打日志）</label>
            <input id="dao_api_key" class="text_pole" type="password" autocomplete="off" placeholder="sk-..." />
          </div>
          <div class="dao-setting-row">
            <label for="dao_api_model">模型名称（支持拉取选取，也可手动填写）</label>
            <div class="dao-model-input-row">
              <input id="dao_api_model" class="text_pole" type="text" placeholder="例如：gpt-4o-mini / deepseek-chat / gemini-2.5-flash" />
              <button id="dao_fetch_models_btn" type="button" class="menu_button dao-fetch-models-btn">拉取模型</button>
            </div>
            <div id="dao_model_picker_wrap" class="dao-model-picker-wrap" hidden>
              <input id="dao_model_filter" class="text_pole" type="text" placeholder="输入关键词筛选模型（如 flash / deepseek / claude）" />
              <select id="dao_api_model_select" class="text_pole"></select>
            </div>
          </div>
        </div>

        <label class="dao-checkbox-row" for="dao_polish_context">
          <input id="dao_polish_context" type="checkbox" />
          <span>润色本轮推进草稿时，自动附带最近 2 楼剧情摘要以贴合人名与上下文</span>
        </label>

        <div class="dao-setting-row">
          <label for="dao_polish_prompt">润色系统提示词（可自定义润色风格）</label>
          <textarea id="dao_polish_prompt" class="text_pole" rows="3"></textarea>
        </div>

        <div id="dao_api_test_status" class="dao-status" role="status" hidden></div>

        <div class="dao-setting-actions">
          <button id="dao_test_api_btn" type="button" class="menu_button">测试润色 API</button>
          <button id="dao_reset_btn" type="button" class="menu_button">全部恢复默认</button>
        </div>
      </div>
    </div>
  `;

  host.appendChild(root);

  const editorHost = root.querySelector('#dao_settings_rule_editor_host');
  if (editorHost) {
    const widget = createRuleEditorWidget({
      compact: false,
      onSaved: () => {
        scheduleRender(10);
      },
    });
    editorHost.appendChild(widget);
  }

  syncSettingsForm(settings);

  const onFieldChange = (id, key, eventName = 'change', transform = v => v) => {
    const el = root.querySelector(`#${id}`);
    if (!el) return;
    el.addEventListener(eventName, () => {
      const next = saveSettings({ [key]: transform(el.value) });
      syncExtensionPrompt();
      syncAllPanelSettings(next);
      if (id === 'dao_mode' || id === 'dao_api_mode') {
        syncSettingsForm(next);
      }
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

  onFieldChange('dao_mode', 'mode');
  onFieldChange('dao_theme', 'theme');
  onFieldChange('dao_input_mode', 'inputMode');
  onFieldChange('dao_option_count', 'optionCount', 'change', v => {
    const clamped = clampOptionCount(v);
    const input = root.querySelector('#dao_option_count');
    if (input) input.value = String(clamped);
    return clamped;
  });
  onFieldChange('dao_custom_rules', 'customRules', 'input');
  onFieldChange('dao_api_mode', 'apiMode');
  onFieldChange('dao_api_base_url', 'apiBaseUrl', 'input', v => v.trim());
  onFieldChange('dao_api_key', 'apiKey', 'input');
  onFieldChange('dao_api_model', 'apiModel', 'input', v => v.trim());
  onFieldChange('dao_polish_prompt', 'polishPrompt', 'input', v => (v.trim() ? v : DEFAULT_POLISH_PROMPT));

  onCheckChange('dao_only_latest', 'onlyShowLatest');
  onCheckChange('dao_strip_history', 'stripHistoryFromPrompt');
  onCheckChange('dao_compat_tail', 'compatTailBlock');
  onCheckChange('dao_polish_context', 'polishIncludeContext');

  const testBtn = root.querySelector('#dao_test_api_btn');
  const testStatus = root.querySelector('#dao_api_test_status');
  const fetchModelsBtn = root.querySelector('#dao_fetch_models_btn');
  const modelPickerWrap = root.querySelector('#dao_model_picker_wrap');
  const modelFilterInput = root.querySelector('#dao_model_filter');
  const modelSelect = root.querySelector('#dao_api_model_select');
  const modelInput = root.querySelector('#dao_api_model');
  let fetchedModels = [];

  function renderModelSelectOptions(filterText = '') {
    if (!modelSelect) return;
    const kw = String(filterText || '').trim().toLowerCase();
    const list = kw ? fetchedModels.filter(id => id.toLowerCase().includes(kw)) : fetchedModels;
    const currentModel = getSettings().apiModel;

    modelSelect.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent =
      list.length > 0
        ? `—— 请选择模型（共 ${list.length}${kw ? ` / ${fetchedModels.length}` : ''} 个）——`
        : '—— 没有匹配的模型 ——';
    modelSelect.appendChild(placeholder);

    list.forEach(id => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      if (id === currentModel) opt.selected = true;
      modelSelect.appendChild(opt);
    });
  }

  if (modelFilterInput) {
    modelFilterInput.addEventListener('input', () => {
      renderModelSelectOptions(modelFilterInput.value);
    });
  }

  if (modelSelect) {
    modelSelect.addEventListener('change', () => {
      const picked = modelSelect.value;
      if (!picked) return;
      if (modelInput) modelInput.value = picked;
      saveSettings({ apiModel: picked });
      showFeedback(testStatus, `已选择模型：${picked}`);
    });
  }

  if (fetchModelsBtn) {
    fetchModelsBtn.addEventListener('click', async () => {
      if (fetchModelsBtn.disabled) return;
      fetchModelsBtn.disabled = true;
      const orig = fetchModelsBtn.textContent;
      fetchModelsBtn.textContent = '拉取中...';
      showFeedback(testStatus, '正在从副 API 拉取模型列表...', false, 0);
      try {
        const cur = getSettings();
        fetchedModels = await fetchAvailableModels(cur);
        if (modelPickerWrap) modelPickerWrap.hidden = false;
        if (modelFilterInput) modelFilterInput.value = '';
        renderModelSelectOptions('');
        showFeedback(testStatus, `拉取成功，共 ${fetchedModels.length} 个模型，可在下方下拉框选择`, false, 5000);
      } catch (error) {
        showFeedback(testStatus, error instanceof Error ? error.message : '拉取模型失败', true, 6000);
      } finally {
        fetchModelsBtn.disabled = false;
        fetchModelsBtn.textContent = orig;
      }
    });
  }

  if (testBtn) {
    testBtn.addEventListener('click', async () => {
      if (testBtn.disabled) return;
      testBtn.disabled = true;
      const orig = testBtn.textContent;
      testBtn.textContent = '测试中...';
      showFeedback(testStatus, '正在发送测试请求...', false, 0);
      try {
        const cur = getSettings();
        const reply = await callPolishApi(
          '你是连接测试助手，只需简短回复“连接正常”。',
          '请回复“连接正常”。',
          cur,
        );
        showFeedback(testStatus, `连接成功！模型返回：${reply.slice(0, 60)}`, false, 5000);
      } catch (error) {
        showFeedback(testStatus, error instanceof Error ? error.message : '测试失败', true, 6000);
      } finally {
        testBtn.disabled = false;
        testBtn.textContent = orig;
      }
    });
  }

  const resetBtn = root.querySelector('#dao_reset_btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      const cur = getSettings();
      const next = saveSettings({
        ...DEFAULT_SETTINGS,
        directorQuestions: cloneDirectorQuestions(DEFAULT_DIRECTOR_QUESTIONS),
        // Preserve API credentials so user does not lose their entered key on accidental reset
        apiBaseUrl: cur.apiBaseUrl,
        apiKey: cur.apiKey,
        apiModel: cur.apiModel,
      });
      syncSettingsForm(next);
      syncExtensionPrompt();
      syncAllPanelSettings(next);
      scheduleRender(10);
      showFeedback(testStatus, '已恢复默认规则与外观（已保留已填副 API 凭据）');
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

globalThis.DreamActionOptions_interceptGeneration = async function (chat, _contextSize, _abort, type) {
  if (!isActive || isPolishingInternal) return;

  const settings = getSettings();

  if (type === 'quiet' || type === 'impersonate') {
    syncExtensionPrompt(true);
    return;
  }

  syncExtensionPrompt(false);
  cleanChatForGeneration(chat, settings.stripHistoryFromPrompt);
};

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
