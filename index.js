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
  buildAuxDirectorGenerateMessages,
  parseAuxDirectorResponse,
  formatPovCountLabel,
  assembleDirectorDirective,
  buildOpenAIChatUrl,
  buildOpenAIModelsUrl,
  parseModelListResponse,
  stripReasoningOutput,
  extractDirectorCotOutput,
  buildDraftPolishMessages,
  buildQuestionPolishMessages,
  parsePolishedQuestionsJson,
  cleanChatForGeneration,
} from './core.js';

const PANEL_ATTR = 'data-dao-panel';
const HIDDEN_CLASS = 'dao-hidden-raw';
const SETTINGS_ROOT_ID = 'dao_settings_root';
const METADATA_CACHE_KEY = 'dream_action_options_overrides';
const MAX_CACHED_OVERRIDES = 40;

let isActive = false;
let isInternalAuxCall = false;
let boundEvents = [];
let renderTimer = null;
let warnedMissingPromptApi = false;
const inFlightRefreshKeys = new Set();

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

function getMessageCacheKey(mesId, msg) {
  const swipeId = Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0;
  return `${mesId}:${swipeId}`;
}

function readCachedOverride(mesId, msg) {
  const ctx = getContextSafe();
  const store = ctx?.chatMetadata?.[METADATA_CACHE_KEY];
  if (!store || typeof store !== 'object') return null;
  const entry = store[getMessageCacheKey(mesId, msg)];
  if (!entry || typeof entry !== 'object') return null;
  return entry;
}

async function writeCachedOverride(mesId, msg, sections) {
  const ctx = getContextSafe();
  if (!ctx || !ctx.chatMetadata || typeof ctx.chatMetadata !== 'object') return;
  if (!ctx.chatMetadata[METADATA_CACHE_KEY] || typeof ctx.chatMetadata[METADATA_CACHE_KEY] !== 'object') {
    ctx.chatMetadata[METADATA_CACHE_KEY] = {};
  }
  const store = ctx.chatMetadata[METADATA_CACHE_KEY];
  const key = getMessageCacheKey(mesId, msg);
  store[key] = {
    q1: Array.isArray(sections.q1) ? sections.q1 : [],
    q2: Array.isArray(sections.q2) ? sections.q2 : [],
    q3: Array.isArray(sections.q3) ? sections.q3 : [],
    source: 'aux-api',
    updatedAt: Date.now(),
  };

  // Prune oldest entries to keep chatMetadata lightweight
  const keys = Object.keys(store);
  if (keys.length > MAX_CACHED_OVERRIDES) {
    keys
      .sort((a, b) => (store[a]?.updatedAt || 0) - (store[b]?.updatedAt || 0))
      .slice(0, keys.length - MAX_CACHED_OVERRIDES)
      .forEach(oldKey => {
        delete store[oldKey];
      });
  }

  try {
    await ctx.saveMetadata?.();
  } catch (error) {
    console.warn('[DreamActionOptions] 保存导演台缓存失败', error);
  }
}

function getContextSnippetUpTo(endMesId = null, maxMessages = 3, maxChars = 2200) {
  const ctx = getContextSafe();
  const chat = ctx?.chat;
  if (!Array.isArray(chat) || chat.length === 0) return '';

  const startIdx =
    Number.isInteger(endMesId) && endMesId >= 0 && endMesId < chat.length ? endMesId : chat.length - 1;

  const picked = [];
  for (let i = startIdx; i >= 0 && picked.length < maxMessages; i -= 1) {
    const msg = chat[i];
    if (!msg || msg.is_system || typeof msg.mes !== 'string') continue;
    const cleaned = stripDreamOptionsForPrompt(msg.mes)
      .replace(/<(think|thinking|thought|cot|[a-zA-Z0-9_]+_cot)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(?:ta|tw)_(?:plan|choices|record|hub|status|resolve|noise_pad)\b[^>]*>[\s\S]*?<\/(?:ta|tw)_[a-z_]+\s*>/gi, '')
      .replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable\s*>/gi, '')
      .replace(/<\/?(?:ta|tw)_[a-zA-Z0-9_:-]+\b[^>]*>/gi, '')
      .trim();
    if (!cleaned) continue;
    const roleLabel = msg.is_user ? '用户' : msg.name || '叙事';
    const perLimit = Math.floor(maxChars / Math.max(1, maxMessages));
    picked.unshift(`[${roleLabel}] ${cleaned.slice(-perLimit)}`);
  }
  return picked.join('\n\n').slice(-maxChars);
}

async function callAuxApi(systemPrompt, userPrompt, settings, { keepReasoning = false } = {}) {
  const cfg = mergeSettings(settings);

  if (cfg.apiMode === 'custom-openai') {
    const url = buildOpenAIChatUrl(cfg.apiBaseUrl);
    if (!url) {
      throw new Error('请先在扩展设置中填写副 API 地址（Base URL）');
    }
    if (!cfg.apiModel) {
      throw new Error('请先在扩展设置中填写或拉取选择副 API 模型名称');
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
          temperature: 0.75,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
    } catch (_networkError) {
      throw new Error('额外模型请求失败（可能是网络不可达或中转站未开启浏览器跨域 CORS，可改用“复用酒馆主 API”）');
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 180);
      } catch (_err) {
        // ignore
      }
      throw new Error(`额外模型返回 HTTP ${response.status}${detail ? `：${detail}` : ''}`);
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
    const output = keepReasoning ? String(text || '').trim() : stripReasoningOutput(text);
    if (!output) {
      throw new Error('额外模型返回内容为空');
    }
    return output;
  }

  // Fallback: reuse current SillyTavern connection via generateRaw
  const ctx = getContextSafe();
  if (!ctx || typeof ctx.generateRaw !== 'function') {
    throw new Error('当前酒馆上下文不支持 generateRaw，请在扩展设置切换到“自定义 OpenAI 兼容副 API”');
  }

  isInternalAuxCall = true;
  try {
    const result = await ctx.generateRaw({
      prompt: userPrompt,
      systemPrompt,
      quietToLoud: false,
    });
    const rawStr = typeof result === 'string' ? result : String(result || '');
    const output = keepReasoning ? rawStr.trim() : stripReasoningOutput(rawStr);
    if (!output) {
      throw new Error('主 API 返回内容为空');
    }
    return output;
  } finally {
    isInternalAuxCall = false;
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
      // ignore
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

async function refreshDirectorOptionsForMessage(mesId, statusEl = null) {
  const ctx = getContextSafe();
  const msg = ctx?.chat?.[mesId];
  if (!msg || msg.is_user || msg.is_system) {
    throw new Error('未找到对应的 AI 回复楼层');
  }

  const cacheKey = getMessageCacheKey(mesId, msg);
  if (inFlightRefreshKeys.has(cacheKey)) {
    return null;
  }

  inFlightRefreshKeys.add(cacheKey);
  try {
    const settings = getSettings();
    const channelHint =
      settings.apiMode === 'custom-openai' && settings.apiModel
        ? `额外模型（${settings.apiModel}）`
        : '当前润色通道';
    if (statusEl) {
      showFeedback(statusEl, `正在调用${channelHint}重刷 Q1 视角与行动选项...`, false, 0);
    }
    const snippet = getContextSnippetUpTo(mesId, 3, 2200);
    const { systemPrompt, userPrompt } = buildAuxDirectorGenerateMessages(settings, snippet);
    const raw = await callAuxApi(systemPrompt, userPrompt, settings);
    const parsedSections = parseAuxDirectorResponse(raw);
    await writeCachedOverride(mesId, msg, parsedSections);
    renderAllMessages();
    return parsedSections;
  } finally {
    inFlightRefreshKeys.delete(cacheKey);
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

function buildHiddenTargets(extracted) {
  const exactSet = new Set();
  const firstItems = [];

  const addJoined = arr => {
    if (!Array.isArray(arr) || arr.length === 0) return;
    const joined = normalizeForCompare(arr.join('|'));
    if (joined) exactSet.add(joined);
    if (arr.length >= 2 && arr[0]) {
      firstItems.push({ first: arr[0], joined });
    }
  };

  if (extracted.rawInner) {
    exactSet.add(normalizeForCompare(extracted.rawInner));
    extracted.rawInner.split(/\r?\n/).forEach(line => {
      const norm = normalizeForCompare(line);
      if (norm && (norm.includes('|') || /^(?:\[|【)?Q[123](?:\]|】)?[:：]?$/i.test(norm))) {
        exactSet.add(norm);
      }
    });
  }

  addJoined(extracted.options);
  if (extracted.sections) {
    addJoined(extracted.sections.q1);
    addJoined(extracted.sections.q2);
    addJoined(extracted.sections.q3);
  }

  return { exactSet, firstItems };
}

function hideRawOptionNodes(mesText, extracted) {
  if (!mesText || !extracted || !extracted.found) return;

  mesText.querySelectorAll('dream_option').forEach(node => {
    node.classList.add(HIDDEN_CLASS);
  });

  const { exactSet, firstItems } = buildHiddenTargets(extracted);

  const isWholeOptionText = text => {
    const norm = normalizeForCompare(text);
    if (!norm) return false;
    if (
      /<dream_option\b[\s\S]*<\/dream_option\s*>/i.test(norm) &&
      norm.replace(/<dream_option\b[\s\S]*<\/dream_option\s*>/gi, '').trim() === ''
    ) {
      return true;
    }
    if (exactSet.has(norm)) return true;

    const unfenced = norm
      .replace(/^```[a-zA-Z]*\s*/, '')
      .replace(/\s*```$/, '')
      .replace(/^(?:\[|【)?Q[123](?:\]|】)?[:：]?\s*/i, '')
      .trim();
    if (unfenced && exactSet.has(unfenced)) return true;

    // Multi-section combined paragraph (e.g. "[Q1] ... [Q2] ... [Q3] ...")
    const stripMarkers = norm
      .replace(/(?:\[|【)Q[123](?:\]|】)[:：]?/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripMarkers && exactSet.has(stripMarkers)) return true;

    // Check if paragraph contains ONLY lines from exactSet / Q markers
    const lines = String(text || '')
      .split(/\r?\n/)
      .map(l => normalizeForCompare(l))
      .filter(Boolean);
    if (
      lines.length >= 2 &&
      lines.every(
        l =>
          exactSet.has(l) ||
          /^(?:\[|【)?Q[123](?:\]|】)?[:：]?$/i.test(l) ||
          exactSet.has(l.replace(/^(?:\[|【)?Q[123](?:\]|】)?[:：]?\s*/i, '')),
      )
    ) {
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

  const wrapSuffix = (tn, startIdx) => {
    const wrapNode = tn.splitText(startIdx);
    const span = document.createElement('span');
    span.className = HIDDEN_CLASS;
    span.dataset.daoWrapped = '1';
    wrapNode.parentNode.insertBefore(span, wrapNode);
    span.appendChild(wrapNode);
  };

  for (let i = textNodes.length - 1; i >= 0; i -= 1) {
    const tn = textNodes[i];
    const val = tn.nodeValue || '';
    const trimmed = val.trim();
    if (!trimmed) continue;

    const tagMatch = val.match(/(?:&lt;|＜|<)\s*\/?\s*dream_option\b[\s\S]*$/i);
    if (tagMatch && typeof tagMatch.index === 'number') {
      wrapSuffix(tn, tagMatch.index);
      continue;
    }

    const norm = normalizeForCompare(trimmed);
    if (exactSet.has(norm) || /^(?:\[|【)?Q[123](?:\]|】)?[:：]?$/i.test(norm)) {
      wrapSuffix(tn, 0);
      continue;
    }

    if (/[|｜]/.test(val)) {
      for (const item of firstItems) {
        const idx = val.indexOf(item.first);
        if (idx >= 0) {
          const tail = val.slice(idx);
          const normTail = normalizeForCompare(tail);
          if (normTail === item.joined || exactSet.has(normTail)) {
            wrapSuffix(tn, idx);
            break;
          }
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

function showFeedback(statusEl, message, isError = false, durationMs = 2800) {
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
    { key: 'q1', label: 'Q1 镜头(4)' },
    { key: 'q2', label: 'Q2 方向(5)' },
    { key: 'q3', label: 'Q3 烈度(4)' },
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
      hintEl.textContent =
        'Q1 由 AI 动态生成：保存后下一轮生效，点卡片右上角「🔄 重刷」可立刻按新偏好重出本轮 Q1。';
    } else {
      hintEl.textContent =
        'Q2、Q3 为固定可编辑选项：点「保存生效」后当前卡片立刻刷新，选中后由「✨ AI 导演规划」结合 Q1 精准落地，永不打架。';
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
      descInput.placeholder = '填写希望 AI 按什么方向/风格动态生成此项…';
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
      const raw = await callAuxApi(systemPrompt, userPrompt, settings);
      const polished = parsePolishedQuestionsJson(raw, draftQuestions);
      previousBeforePolish = cloneDirectorQuestions(draftQuestions);
      draftQuestions = polished;
      undoBtn.hidden = false;
      renderFields();
      showFeedback(statusEl, '润色完成！点“保存生效”保存，不满意可点“撤销润色”。', false, 5000);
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
    showFeedback(statusEl, '已保存！点卡片上的「🔄 重刷」可立即按新规则重出本轮选项。', false, 4000);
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

function buildQuestionCardSection({
  qTag,
  title,
  items,
  placeholder,
  fallbackNote = '',
  multiSelect = false,
  onSelectChange,
  onCustomChange,
}) {
  const section = document.createElement('div');
  section.className = 'dao-q-section';

  const titleRow = document.createElement('div');
  titleRow.className = 'dao-q-title-row';

  const titleEl = document.createElement('div');
  titleEl.className = 'dao-q-title';
  titleEl.textContent = `${qTag} · ${title}`;
  titleRow.appendChild(titleEl);

  const selBadge = document.createElement('span');
  selBadge.className = 'dao-q-sel-badge';
  selBadge.hidden = true;
  if (multiSelect) {
    titleRow.appendChild(selBadge);
  }

  if (fallbackNote) {
    const noteEl = document.createElement('span');
    noteEl.className = 'dao-q-note';
    noteEl.textContent = fallbackNote;
    titleRow.appendChild(noteEl);
  }

  const list = document.createElement('div');
  list.className = 'dao-list';

  let selectedIndices = [];
  items.forEach((optText, idx) => {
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
      if (multiSelect) {
        const pos = selectedIndices.indexOf(idx);
        if (pos >= 0) {
          selectedIndices.splice(pos, 1);
        } else {
          selectedIndices.push(idx);
        }
      } else {
        selectedIndices = selectedIndices[0] === idx ? [] : [idx];
      }

      list.querySelectorAll('.dao-option').forEach((node, i) => {
        const active = selectedIndices.includes(i);
        node.classList.toggle('is-selected', active);
        node.setAttribute('aria-pressed', String(active));
      });

      if (multiSelect) {
        if (selectedIndices.length > 0) {
          selBadge.textContent = `已选 ${selectedIndices.length} · ${formatPovCountLabel(selectedIndices.length)}`;
          selBadge.hidden = false;
        } else {
          selBadge.hidden = true;
        }
        onSelectChange(selectedIndices.map(i => items[i]));
      } else {
        onSelectChange(selectedIndices.length > 0 ? items[selectedIndices[0]] : '');
      }
    });
    list.appendChild(btn);
  });

  const customInput = document.createElement('input');
  customInput.type = 'text';
  customInput.className = 'dao-input dao-q-custom';
  customInput.placeholder = placeholder;
  customInput.addEventListener('input', () => {
    onCustomChange(customInput.value);
  });

  section.append(titleRow, list, customInput);
  return section;
}

function buildCompactSlotSection({ qTag, title, slots, placeholder, onSelectChange, onCustomChange }) {
  const section = document.createElement('div');
  section.className = 'dao-q-section';

  const titleRow = document.createElement('div');
  titleRow.className = 'dao-q-title-row';

  const titleEl = document.createElement('div');
  titleEl.className = 'dao-q-title';
  titleEl.textContent = `${qTag} · ${title}`;
  titleRow.appendChild(titleEl);

  const grid = document.createElement('div');
  grid.className = 'dao-compact-grid';

  const descBox = document.createElement('div');
  descBox.className = 'dao-compact-desc';
  descBox.hidden = true;

  let selectedIdx = -1;
  const hasOddLast = slots.length % 2 === 1;

  slots.forEach((slot, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dao-compact-card';
    if (hasOddLast && idx === slots.length - 1) {
      btn.classList.add('dao-compact-card--full');
    }
    btn.setAttribute('aria-pressed', 'false');
    btn.title = slot.desc || slot.label;

    const num = document.createElement('span');
    num.className = 'dao-option-index';
    num.textContent = String(idx + 1);

    const labelEl = document.createElement('span');
    labelEl.className = 'dao-compact-label';
    labelEl.textContent = slot.label;

    btn.append(num, labelEl);
    btn.addEventListener('click', () => {
      selectedIdx = selectedIdx === idx ? -1 : idx;
      grid.querySelectorAll('.dao-compact-card').forEach((node, i) => {
        const active = i === selectedIdx;
        node.classList.toggle('is-selected', active);
        node.setAttribute('aria-pressed', String(active));
      });

      if (selectedIdx >= 0) {
        const chosen = slots[selectedIdx];
        if (chosen.desc) {
          descBox.textContent = chosen.desc;
          descBox.hidden = false;
        } else {
          descBox.hidden = true;
        }
        onSelectChange(chosen.desc ? `${chosen.label}（${chosen.desc}）` : chosen.label);
      } else {
        descBox.hidden = true;
        onSelectChange('');
      }
    });

    grid.appendChild(btn);
  });

  const customInput = document.createElement('input');
  customInput.type = 'text';
  customInput.className = 'dao-input dao-q-custom';
  customInput.placeholder = placeholder;
  customInput.addEventListener('input', () => {
    onCustomChange(customInput.value);
  });

  section.append(titleRow, grid, descBox, customInput);
  return section;
}

function buildDirectorPanel({ sections, isAuxOverride, settings, mesId, signature }) {
  const panel = document.createElement('section');
  panel.className = 'dao-panel dao-panel--director';
  panel.setAttribute(PANEL_ATTR, '1');
  panel.setAttribute('aria-label', '小导演');
  panel.dataset.mesId = String(mesId);
  panel.dataset.mode = 'director';
  panel.dataset.theme = settings.theme;
  panel.dataset.signature = signature;
  if (settings.collapsed) panel.classList.add('is-collapsed');

  const qs = settings.directorQuestions;
  const q1Items = sections.q1 || [];

  const state = {
    q1Items: [],
    q1Custom: '',
    q2Text: '',
    q2Custom: '',
    q3Text: '',
    q3Custom: '',
    draftBeforePolish: null,
  };

  const statusEl = document.createElement('div');
  statusEl.className = 'dao-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.hidden = true;

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'dao-pill dao-pill-refresh';
  refreshBtn.title = '不重刷正文，调用额外模型按最新 Q1/Q2/Q3 规则重新生成本轮选项';
  refreshBtn.textContent = '🔄 重刷';
  refreshBtn.addEventListener('click', async () => {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    const origText = refreshBtn.textContent;
    refreshBtn.textContent = '重刷中...';
    try {
      await refreshDirectorOptionsForMessage(mesId, statusEl);
    } catch (error) {
      showFeedback(statusEl, error instanceof Error ? error.message : '重刷选项失败', true, 5000);
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = origText;
    }
  });

  const ruleToggleBtn = document.createElement('button');
  ruleToggleBtn.type = 'button';
  ruleToggleBtn.className = 'dao-pill dao-pill-rules';
  ruleToggleBtn.title = '编辑 Q1 / Q2 / Q3 选项规则与方向';
  ruleToggleBtn.textContent = '⚙ 规则';
  ruleToggleBtn.setAttribute('aria-expanded', 'false');

  const badgeText = isAuxOverride ? '额外模型重刷' : `${q1Items.length} 线`;
  const header = buildHeaderBar('小导演', badgeText, settings, [refreshBtn, ruleToggleBtn]);

  const body = document.createElement('div');
  body.className = 'dao-body';
  body.hidden = Boolean(settings.collapsed);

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

  const draftTextarea = document.createElement('textarea');
  draftTextarea.className = 'dao-textarea dao-draft-box';
  draftTextarea.rows = 6;
  draftTextarea.placeholder = '点选上方 Q1 / Q2 / Q3 自动汇总本轮推进指引，你也可以直接在这里修改或点 AI 润色…';

  const undoDraftBtn = document.createElement('button');
  undoDraftBtn.type = 'button';
  undoDraftBtn.className = 'dao-btn';
  undoDraftBtn.textContent = '撤销规划';
  undoDraftBtn.hidden = true;

  const cotWrap = document.createElement('div');
  cotWrap.className = 'dao-cot-wrap';
  cotWrap.hidden = true;

  const cotToggleBtn = document.createElement('button');
  cotToggleBtn.type = 'button';
  cotToggleBtn.className = 'dao-cot-toggle';
  cotToggleBtn.setAttribute('aria-expanded', 'false');
  cotToggleBtn.textContent = '查看小导演思路 ▾';

  const cotBox = document.createElement('pre');
  cotBox.className = 'dao-cot-box';
  cotBox.hidden = true;

  cotToggleBtn.addEventListener('click', () => {
    const nextOpen = cotBox.hidden;
    cotBox.hidden = !nextOpen;
    cotToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    cotToggleBtn.textContent = nextOpen ? '收起小导演思路 ▴' : '查看小导演思路 ▾';
  });
  cotWrap.append(cotToggleBtn, cotBox);

  function resetCotView() {
    cotBox.textContent = '';
    cotBox.hidden = true;
    cotToggleBtn.setAttribute('aria-expanded', 'false');
    cotToggleBtn.textContent = '查看小导演思路 ▾';
    cotWrap.hidden = true;
  }

  let activeQTab = 'q1';
  const qTabsBar = document.createElement('div');
  qTabsBar.className = 'dao-q-tabs';
  qTabsBar.setAttribute('role', 'tablist');

  const qTabMeta = [
    { key: 'q1', baseLabel: 'Q1 视角' },
    { key: 'q2', baseLabel: 'Q2 方向' },
    { key: 'q3', baseLabel: 'Q3 烈度' },
  ];
  const qTabButtons = {};

  function syncQTabBadges() {
    const q1Count = state.q1Items.length;
    const q1HasCustom = Boolean(state.q1Custom.trim());
    const q2Has = Boolean(state.q2Text || state.q2Custom.trim());
    const q3Has = Boolean(state.q3Text || state.q3Custom.trim());

    const updateTab = (key, suffix, hasSel) => {
      const btn = qTabButtons[key];
      if (!btn) return;
      const meta = qTabMeta.find(t => t.key === key);
      btn.textContent = suffix ? `${meta.baseLabel} ${suffix}` : meta.baseLabel;
      btn.classList.toggle('has-selection', hasSel);
    };

    updateTab('q1', q1Count > 0 ? `(${q1Count})` : q1HasCustom ? '✓' : '', q1Count > 0 || q1HasCustom);
    updateTab('q2', q2Has ? '✓' : '', q2Has);
    updateTab('q3', q3Has ? '✓' : '', q3Has);
  }

  function refreshDraftFromSelection() {
    const curSettings = getSettings();
    draftTextarea.value = assembleDirectorDirective({
      questions: curSettings.directorQuestions,
      q1Items: state.q1Items,
      q1Custom: state.q1Custom,
      q2Text: state.q2Text,
      q2Custom: state.q2Custom,
      q3Text: state.q3Text,
      q3Custom: state.q3Custom,
      decentralizeUser: curSettings.decentralizeUser,
    });
    state.draftBeforePolish = null;
    undoDraftBtn.hidden = true;
    resetCotView();
    syncQTabBadges();
  }

  const q1Section = buildQuestionCardSection({
    qTag: 'Q1',
    title: qs.q1.title,
    items: q1Items,
    placeholder: '补充其他角色视角（可选，支持上面多选叠加双/三视角）',
    multiSelect: true,
    onSelectChange: vals => {
      state.q1Items = Array.isArray(vals) ? vals : [];
      refreshDraftFromSelection();
    },
    onCustomChange: val => {
      state.q1Custom = val;
      refreshDraftFromSelection();
    },
  });

  const q2Section = buildCompactSlotSection({
    qTag: 'Q2',
    title: qs.q2.title,
    slots: qs.q2.slots,
    placeholder: '自定义本轮推进方向（可选）',
    onSelectChange: val => {
      state.q2Text = val;
      refreshDraftFromSelection();
    },
    onCustomChange: val => {
      state.q2Custom = val;
      refreshDraftFromSelection();
    },
  });

  const q3Section = buildCompactSlotSection({
    qTag: 'Q3',
    title: qs.q3.title,
    slots: qs.q3.slots,
    placeholder: '补充 NSFW 烈度或细节偏好（可选，不选则顺其自然）',
    onSelectChange: val => {
      state.q3Text = val;
      refreshDraftFromSelection();
    },
    onCustomChange: val => {
      state.q3Custom = val;
      refreshDraftFromSelection();
    },
  });

  const draftSection = document.createElement('div');
  draftSection.className = 'dao-draft-section';

  const draftHeader = document.createElement('div');
  draftHeader.className = 'dao-q-title';
  draftHeader.textContent = '本轮推进内容（可直接修改，或点「✨ AI 导演规划」完善分镜）';

  const draftActions = document.createElement('div');
  draftActions.className = 'dao-draft-actions';

  const polishDraftBtn = document.createElement('button');
  polishDraftBtn.type = 'button';
  polishDraftBtn.className = 'dao-btn dao-btn-accent';
  polishDraftBtn.textContent = '✨ AI 导演规划';

  polishDraftBtn.addEventListener('click', async () => {
    const rawDraft = draftTextarea.value.trim();
    if (!rawDraft) {
      showFeedback(statusEl, '请先点选上方 Q1/Q2/Q3 或在草稿框写几句想法再规划', true);
      return;
    }
    if (polishDraftBtn.disabled) return;
    polishDraftBtn.disabled = true;
    const origLabel = polishDraftBtn.textContent;
    polishDraftBtn.textContent = '规划中...';
    showFeedback(statusEl, '小导演正在结合最近剧情规划本轮分镜...', false, 0);

    try {
      const curSettings = getSettings();
      const contextSnippet = curSettings.polishIncludeContext ? getContextSnippetUpTo(mesId, 3, 2200) : '';
      const { systemPrompt, userPrompt } = buildDraftPolishMessages(
        rawDraft,
        contextSnippet,
        curSettings.polishPrompt,
        { decentralizeUser: curSettings.decentralizeUser },
      );
      const rawOutput = await callAuxApi(systemPrompt, userPrompt, curSettings, { keepReasoning: true });
      const { cot, directive } = extractDirectorCotOutput(rawOutput);
      if (!directive) {
        throw new Error('小导演未输出有效的分镜正文，请重试');
      }
      state.draftBeforePolish = rawDraft;
      draftTextarea.value = directive;
      undoDraftBtn.hidden = false;
      if (cot) {
        cotBox.textContent = cot;
        cotBox.hidden = true;
        cotToggleBtn.setAttribute('aria-expanded', 'false');
        cotToggleBtn.textContent = '查看小导演思路 ▾';
        cotWrap.hidden = false;
      } else {
        resetCotView();
      }
      showFeedback(statusEl, '分镜规划完成！可直接微调或发送');
    } catch (error) {
      showFeedback(statusEl, error instanceof Error ? error.message : '导演规划失败', true, 5000);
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
    resetCotView();
    showFeedback(statusEl, '已撤销规划');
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

  const qSectionsMap = { q1: q1Section, q2: q2Section, q3: q3Section };

  function setActiveQTab(nextKey) {
    activeQTab = nextKey;
    qTabMeta.forEach(t => {
      const isCurrent = t.key === activeQTab;
      const btn = qTabButtons[t.key];
      if (btn) {
        btn.classList.toggle('is-active', isCurrent);
        btn.setAttribute('aria-selected', String(isCurrent));
      }
      const sec = qSectionsMap[t.key];
      if (sec) {
        sec.hidden = !isCurrent;
      }
    });
  }

  qTabMeta.forEach(t => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dao-q-tab';
    btn.setAttribute('role', 'tab');
    btn.dataset.qtab = t.key;
    btn.textContent = t.baseLabel;
    btn.addEventListener('click', () => {
      setActiveQTab(t.key);
    });
    qTabButtons[t.key] = btn;
    qTabsBar.appendChild(btn);
  });

  setActiveQTab('q1');
  syncQTabBadges();

  draftActions.append(polishDraftBtn, undoDraftBtn, sendPrimaryBtn);
  draftSection.append(draftHeader, cotWrap, draftTextarea, draftActions);

  body.append(ruleDrawer, qTabsBar, q1Section, q2Section, q3Section, draftSection);
  panel.append(header, statusEl, body);
  return panel;
}

function buildEmptyRescueBar(mesId, settings, isBusy = false) {
  const panel = document.createElement('section');
  panel.className = 'dao-panel dao-panel--rescue';
  panel.setAttribute(PANEL_ATTR, '1');
  panel.dataset.mesId = String(mesId);
  panel.dataset.mode = 'rescue';
  panel.dataset.theme = settings.theme;
  panel.dataset.signature = `rescue|${mesId}|${isBusy ? '1' : '0'}`;

  const statusEl = document.createElement('div');
  statusEl.className = 'dao-status';
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;

  const row = document.createElement('div');
  row.className = 'dao-header';

  const label = document.createElement('span');
  label.className = 'dao-title';
  label.textContent = isBusy ? '小导演 · 正在由额外模型生成...' : '小导演（本楼暂无选项）';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dao-pill dao-pill-refresh';
  btn.textContent = isBusy ? '生成中...' : '🔄 用额外模型生成';
  btn.disabled = isBusy;
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '生成中...';
    try {
      await refreshDirectorOptionsForMessage(mesId, statusEl);
    } catch (error) {
      showFeedback(statusEl, error instanceof Error ? error.message : '生成失败', true, 5000);
      btn.disabled = false;
      btn.textContent = '🔄 用额外模型生成';
    }
  });

  row.append(label, btn);
  panel.append(row, statusEl);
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

function mountPanelIntoMessage(mesEl, mesText, panel) {
  const mesBlock = mesEl.querySelector('.mes_block') || mesText.parentElement || mesEl;
  if (mesText.parentElement === mesBlock) {
    mesText.insertAdjacentElement('afterend', panel);
  } else {
    mesBlock.appendChild(panel);
  }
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
    if (extracted.found) {
      hideRawOptionNodes(mesText, extracted);
    }

    const cached = readCachedOverride(mesId, msg);
    const hasMainOptions = extracted.found && extracted.options.length > 0;
    const hasCachedOptions = Boolean(cached && Array.isArray(cached.q1) && cached.q1.length > 0);
    const isLatestAi = mesId === latestAiIdx;

    const shouldShowPanel = !settings.onlyShowLatest || isLatestAi;
    if (!shouldShowPanel) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    if (settings.mode === 'director') {
      if (!hasMainOptions && !hasCachedOptions) {
        if (isLatestAi) {
          const busy = inFlightRefreshKeys.has(getMessageCacheKey(mesId, msg));
          const rescueSig = `rescue|${mesId}|${busy ? '1' : '0'}`;
          if (existingPanel && existingPanel.dataset.signature === rescueSig) return;
          if (existingPanel) existingPanel.remove();
          mountPanelIntoMessage(mesEl, mesText, buildEmptyRescueBar(mesId, settings, busy));
        } else if (existingPanel) {
          existingPanel.remove();
        }
        return;
      }

      const activeSections = hasCachedOptions
        ? { q1: cached.q1, q2: cached.q2 || [], q3: cached.q3 || [] }
        : extracted.sections;

      const sig = `director|${hasCachedOptions ? `aux:${cached.updatedAt}` : 'main'}|${JSON.stringify(
        settings.directorQuestions,
      )}|${JSON.stringify(activeSections)}`;

      if (existingPanel && existingPanel.dataset.signature === sig) {
        syncAllPanelSettings(settings);
        return;
      }

      if (existingPanel) existingPanel.remove();
      const panel = buildDirectorPanel({
        sections: activeSections,
        isAuxOverride: hasCachedOptions,
        settings,
        mesId,
        signature: sig,
      });
      mountPanelIntoMessage(mesEl, mesText, panel);
      return;
    }

    // Classic mode
    if (!hasMainOptions) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    const nextSig = `classic|${extracted.options.join('\u0001')}`;
    if (existingPanel && existingPanel.dataset.signature === nextSig) {
      syncAllPanelSettings(settings);
      return;
    }

    if (existingPanel) existingPanel.remove();
    mountPanelIntoMessage(mesEl, mesText, buildClassicPanel(extracted.options, settings, mesId));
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
  setVal('dao_director_source', settings.directorGenSource);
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
  setChecked('dao_decentralize_user', settings.decentralizeUser);
  setChecked('dao_polish_context', settings.polishIncludeContext);

  const sourceWrap = root.querySelector('#dao_director_source_wrap');
  if (sourceWrap) {
    sourceWrap.hidden = settings.mode !== 'director';
  }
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
        <b>小导演</b>
        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
      </div>
      <div class="inline-drawer-content">
        <div class="dao-setting-row">
          <label for="dao_mode">工作模式</label>
          <select id="dao_mode" class="text_pole">
            <option value="director">小导演模式（Q1 动态视角行动 + Q2/Q3 双列可编辑 + AI 规划）</option>
            <option value="nsfw">经典梦境选项 · NSFW 推进（一键点选）</option>
            <option value="normal">经典梦境选项 · 正常推进</option>
            <option value="off">关闭（不注入规则）</option>
          </select>
        </div>

        <div class="dao-setting-row" id="dao_director_source_wrap">
          <label for="dao_director_source">每轮默认选项生成来源</label>
          <select id="dao_director_source" class="text_pole">
            <option value="main-model">主模型顺带生成 Q1（推荐：吃完整世界书；点「🔄 重刷」调用下方额外模型）</option>
            <option value="aux-api">额外模型每轮独立生成 Q1（主模型不写选项，正文完自动调下方模型）</option>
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

        <label class="dao-checkbox-row" for="dao_decentralize_user">
          <input id="dao_decentralize_user" type="checkbox" />
          <span>群像去主角中心化护栏（{{user}} 在场时自然伴随不抢戏，异地无关线才自然缺席）</span>
        </label>

        <div class="dao-setting-row">
          <label for="dao_custom_rules">附加全局规则（可选，留空即按上方配置）</label>
          <textarea id="dao_custom_rules" class="text_pole" rows="2" placeholder="例如：每条控制在30字以内；偏好暗黑悬疑基调"></textarea>
        </div>

        <hr class="sysHR" />
        <div class="dao-section-heading">Q1 / Q2 / Q3 自定义编辑面板（聊天卡片点「⚙ 规则」也可直改）</div>
        <div id="dao_settings_rule_editor_host"></div>

        <hr class="sysHR" />
        <div class="dao-section-heading">🔄 重刷选项 & ✨ AI 润色 · 额外模型 API 配置</div>

        <div class="dao-setting-row">
          <label for="dao_api_mode">额外模型 / 润色通道</label>
          <select id="dao_api_mode" class="text_pole">
            <option value="reuse-st">复用酒馆当前主 API（免填 Key、无跨域问题）</option>
            <option value="custom-openai">自定义 OpenAI 兼容副 API（用于重刷选项与 AI 润色）</option>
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
          <span>小导演规划分镜时，自动附带最近 3 楼剧情摘要以核对地点、人名与情绪</span>
        </label>

        <div class="dao-setting-row">
          <label for="dao_polish_prompt">小导演思维链与规划提示词（可随时自定义思考步骤与留白字数）</label>
          <textarea id="dao_polish_prompt" class="text_pole" rows="6"></textarea>
        </div>

        <div id="dao_api_test_status" class="dao-status" role="status" hidden></div>

        <div class="dao-setting-actions">
          <button id="dao_reset_cot_btn" type="button" class="menu_button">恢复默认思维链</button>
          <button id="dao_test_api_btn" type="button" class="menu_button">测试额外模型 API</button>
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
      if (id === 'dao_mode' || id === 'dao_api_mode' || id === 'dao_director_source') {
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
  onFieldChange('dao_director_source', 'directorGenSource');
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
  onCheckChange('dao_decentralize_user', 'decentralizeUser');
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
        const reply = await callAuxApi(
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

  const resetCotBtn = root.querySelector('#dao_reset_cot_btn');
  if (resetCotBtn) {
    resetCotBtn.addEventListener('click', () => {
      const next = saveSettings({ polishPrompt: DEFAULT_POLISH_PROMPT });
      syncSettingsForm(next);
      showFeedback(testStatus, '已恢复默认小导演思维链提示词');
    });
  }

  const resetBtn = root.querySelector('#dao_reset_btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      const cur = getSettings();
      const next = saveSettings({
        ...DEFAULT_SETTINGS,
        directorQuestions: cloneDirectorQuestions(DEFAULT_DIRECTOR_QUESTIONS),
        apiMode: cur.apiMode,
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

function handleGenerationEnded() {
  scheduleRender(60);

  if (!isActive || isInternalAuxCall) return;
  const settings = getSettings();
  if (settings.mode !== 'director' || settings.directorGenSource !== 'aux-api') return;

  const ctx = getContextSafe();
  const chat = ctx?.chat;
  const latestIdx = findLatestAiMessageIndex(chat);
  if (latestIdx < 0) return;

  const msg = chat[latestIdx];
  const extracted = extractDreamOptionBlock(msg?.mes || '');
  if (extracted.found && extracted.options.length > 0) return;
  if (readCachedOverride(latestIdx, msg)) return;

  setTimeout(() => {
    if (!isActive) return;
    renderAllMessages();
    refreshDirectorOptionsForMessage(latestIdx).catch(error => {
      console.warn('[DreamActionOptions] 自动由额外模型生成导演台失败', error);
      renderAllMessages();
    });
  }, 150);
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
  subscribe('GENERATION_ENDED', handleGenerationEnded);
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
  if (!isActive || isInternalAuxCall) return;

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
