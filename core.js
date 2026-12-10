export const MODULE_NAME = 'dream_action_options';
export const PROMPT_KEY = 'dream_action_options_prompt';

export const MODES = Object.freeze(['off', 'director', 'normal', 'nsfw']);
export const THEMES = Object.freeze(['tavern', 'light']);
export const INPUT_MODES = Object.freeze(['append-input', 'direct-send']);
export const API_MODES = Object.freeze(['reuse-st', 'custom-openai']);
export const DIRECTOR_GEN_SOURCES = Object.freeze(['main-model', 'aux-api']);

export const DEFAULT_DIRECTOR_QUESTIONS = Object.freeze({
  q1: Object.freeze({
    title: '下一幕镜头给谁？（可多选叠加视角）',
    slots: Object.freeze([
      Object.freeze({
        label: '核心角色 A',
        desc: '聚焦当前核心角色视角，简述此刻状态',
      }),
      Object.freeze({
        label: '关联角色 B',
        desc: '切到另一位同伴或支线角色视角，简述此刻动向',
      }),
      Object.freeze({
        label: '反派视角',
        desc: '切到反派或幕后势力视角，简述此刻动向',
      }),
      Object.freeze({
        label: '上帝群像',
        desc: '正反派多方俯瞰 / 群像交错视角',
      }),
    ]),
  }),
  q2: Object.freeze({
    title: '这一幕的推进方向？',
    slots: Object.freeze([
      Object.freeze({
        label: '【单视角 · 顺势推进】',
        desc: '顺着眼前的行动、对话或原计划自然往前推一步',
      }),
      Object.freeze({
        label: '【单视角 · 谨慎试探】',
        desc: '先缓半步，侧重观察、试探、收集情报、布防或留后手',
      }),
      Object.freeze({
        label: '【单视角 · 激进破局】',
        desc: '主动加码或冒险出手，直接施压、摊牌、突进或先发制人',
      }),
      Object.freeze({
        label: '【多视角 · 平行信息差】',
        desc: '同一时间多方分头推进，利用“角色互不知情但读者全看见”的信息差拉满张力',
      }),
      Object.freeze({
        label: '【多视角 · 推进节点】',
        desc: '顺势推进时间或切入下一阶段，同步交代正反派多条线的最新进展与局势变化',
      }),
    ]),
  }),
  q3: Object.freeze({
    title: '本轮 NSFW 烈度倾向？（不选即纯剧情）',
    slots: Object.freeze([
      Object.freeze({
        label: '一档 · 轻度擦边',
        desc: '前戏试探、肢体贴近与情欲铺垫，不进入实质性爱',
      }),
      Object.freeze({
        label: '二档 · 常规性爱',
        desc: '进入正常尺度的实质性爱与基础亲密互动，节奏自然',
      }),
      Object.freeze({
        label: '三档 · 烈度升级 / 玩法加码',
        desc: '明显加重性爱刺激强度与玩法层次（如转换体位、进阶玩法、多点感官叠加与更强烈的身体失控反应）',
      }),
      Object.freeze({
        label: '四档 · 极限强刺激 / 玩法拉满',
        desc: '彻底放开尺度，推进高冲击深度玩法、持续感官过载与极限情欲释放',
      }),
    ]),
  }),
});

const LEGACY_POLISH_PROMPTS = new Set([
  '你是群像小说互动导演助手。请把用户提供的粗糙想法、Q1/Q2/Q3槽位规则或推进草稿润色得更清晰、具体、有画面感且便于主叙事AI准确执行。保持用户的核心意图与风格偏好（如激进、慢热、暗线、整活等）不变，不擅自剧透结局，不添加多余寒暄或解释，只输出润色后的结果。',
  '你是群像小说互动导演助手。请把用户提供的粗糙想法、Q1/Q2/Q3槽位规则或推进草稿润色得更清晰、具体、有画面感且便于主叙事AI准确执行。保持用户的核心意图与风格偏好（如激进、慢热、暗线、多视角等）不变，不擅自剧透结局，不添加多余寒暄或解释，只输出润色后的结果。',
]);

export const DEFAULT_POLISH_PROMPT = [
  '你是群像互动小说的「小导演分镜规划助手」。你的任务是把用户勾选的 Q1（视角）、Q2（推进方向）、Q3（NSFW 烈度，未选则纯剧情）及补充想法，结合最近剧情整合为一份精炼、有戏且留白充足的【下轮导演分镜】，交给主叙事 AI 去扩写正文。',
  '',
  '在输出最终分镜前，必须先在 <director_cot>...</director_cot> 中依次完成以下 3 步简短思考：',
  '1. 现场核对：确认最近剧情里的地点、在场人物、情绪状态与立场（若要求去主角中心化且用户主角不在所选视角内，绝不硬拉其出场）。',
  '2. 三区融合：整合单/双/多视角切镜顺序（若多视角需安排自然转场）、本轮推进姿态/信息差，以及所选 NSFW 烈度与玩法升级点（未选 Q3 则保持纯剧情）。',
  '3. 留白校准：只规划 1～2 个关键行动节拍，最多附 1～2 句贴人设的引子台词或细节抓手；严禁代写完整正文，严禁写死角色最终反应或结局，正文留给主模型发挥。',
  '',
  '思考结束后，在 </director_cot> 之后直接输出干净的【下轮导演分镜】纯文本（整体控制在 100～200 字，不要加 Markdown 代码块，不要写多余寒暄或解释）。',
].join('\n');

export function cloneDirectorQuestions(source = DEFAULT_DIRECTOR_QUESTIONS) {
  const out = {};
  for (const key of ['q1', 'q2', 'q3']) {
    const fb = DEFAULT_DIRECTOR_QUESTIONS[key];
    const src = source && typeof source[key] === 'object' && source[key] ? source[key] : fb;
    const rawSlots = Array.isArray(src.slots) ? src.slots : fb.slots;
    out[key] = {
      title: typeof src.title === 'string' && src.title.trim() ? src.title.trim() : fb.title,
      slots: fb.slots.map((fbSlot, idx) => {
        const item = rawSlots[idx];
        if (!item || typeof item !== 'object') {
          return { label: fbSlot.label, desc: fbSlot.desc };
        }
        const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : fbSlot.label;
        const desc = typeof item.desc === 'string' ? item.desc.trim() : fbSlot.desc;
        return { label, desc };
      }),
    };
  }
  return out;
}

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'director',
  directorGenSource: 'main-model',
  decentralizeUser: true,
  optionCount: 6,
  compatTailBlock: true,
  stripHistoryFromPrompt: true,
  onlyShowLatest: true,
  theme: 'tavern',
  inputMode: 'append-input',
  collapsed: false,
  customRules: '',
  directorQuestions: cloneDirectorQuestions(DEFAULT_DIRECTOR_QUESTIONS),
  apiMode: 'reuse-st',
  apiBaseUrl: '',
  apiKey: '',
  apiModel: '',
  polishPrompt: DEFAULT_POLISH_PROMPT,
  polishIncludeContext: true,
});

const MALFORMED_OPEN_RE =
  /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*(dream_option\b[^<>＜＞]*?)\s*(?:&(?:amp;)*gt;|&#0*62;|&#x0*3e;|＞|>)/gi;
const MALFORMED_CLOSE_RE =
  /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*\/\s*dream_option\s*(?:&(?:amp;)*gt;|&#0*62;|&#x0*3e;|＞|>)/gi;
const CLOSED_BLOCK_RE =
  /(?:```[a-zA-Z]*[ \t]*\r?\n)?[ \t]*<dream_option\b[^>]*>([\s\S]*?)<\/dream_option\s*>[ \t]*(?:\r?\n```)?/gi;
const UNCLOSED_TAIL_RE = /(?:```[a-zA-Z]*[ \t]*\r?\n)?[ \t]*<dream_option\b[^>]*>([\s\S]*)$/i;
const LEGACY_OPTION_RE = /<option\b[^>]*>([\s\S]*?)<\/option\s*>/gi;

export function clampOptionCount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.optionCount;
  return Math.max(2, Math.min(10, Math.round(num)));
}

export function mergeSettings(saved) {
  const base = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
  return {
    ...base,
    mode: MODES.includes(base.mode) ? base.mode : DEFAULT_SETTINGS.mode,
    directorGenSource: DIRECTOR_GEN_SOURCES.includes(base.directorGenSource)
      ? base.directorGenSource
      : DEFAULT_SETTINGS.directorGenSource,
    decentralizeUser:
      typeof base.decentralizeUser === 'boolean' ? base.decentralizeUser : DEFAULT_SETTINGS.decentralizeUser,
    optionCount: clampOptionCount(base.optionCount),
    compatTailBlock: typeof base.compatTailBlock === 'boolean' ? base.compatTailBlock : DEFAULT_SETTINGS.compatTailBlock,
    stripHistoryFromPrompt:
      typeof base.stripHistoryFromPrompt === 'boolean'
        ? base.stripHistoryFromPrompt
        : DEFAULT_SETTINGS.stripHistoryFromPrompt,
    onlyShowLatest: typeof base.onlyShowLatest === 'boolean' ? base.onlyShowLatest : DEFAULT_SETTINGS.onlyShowLatest,
    theme: THEMES.includes(base.theme) ? base.theme : DEFAULT_SETTINGS.theme,
    inputMode: INPUT_MODES.includes(base.inputMode) ? base.inputMode : DEFAULT_SETTINGS.inputMode,
    collapsed: typeof base.collapsed === 'boolean' ? base.collapsed : DEFAULT_SETTINGS.collapsed,
    customRules: typeof base.customRules === 'string' ? base.customRules : DEFAULT_SETTINGS.customRules,
    directorQuestions: cloneDirectorQuestions(base.directorQuestions),
    apiMode: API_MODES.includes(base.apiMode) ? base.apiMode : DEFAULT_SETTINGS.apiMode,
    apiBaseUrl: typeof base.apiBaseUrl === 'string' ? base.apiBaseUrl.trim() : DEFAULT_SETTINGS.apiBaseUrl,
    apiKey: typeof base.apiKey === 'string' ? base.apiKey : DEFAULT_SETTINGS.apiKey,
    apiModel: typeof base.apiModel === 'string' ? base.apiModel.trim() : DEFAULT_SETTINGS.apiModel,
    polishPrompt:
      typeof base.polishPrompt === 'string' &&
      base.polishPrompt.trim() &&
      !LEGACY_POLISH_PROMPTS.has(base.polishPrompt.trim())
        ? base.polishPrompt
        : DEFAULT_POLISH_PROMPT,
    polishIncludeContext:
      typeof base.polishIncludeContext === 'boolean'
        ? base.polishIncludeContext
        : DEFAULT_SETTINGS.polishIncludeContext,
  };
}

export function normalizeDreamOptionTags(text) {
  if (typeof text !== 'string' || !text) return '';
  if (!/dream_option/i.test(text)) return text;
  return text.replace(MALFORMED_OPEN_RE, '<$1>').replace(MALFORMED_CLOSE_RE, '</dream_option>');
}

export function hasDreamOptionTag(text) {
  if (typeof text !== 'string' || !text) return false;
  return /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*dream_option\b/i.test(text);
}

export function parseOptionItems(rawInner) {
  if (typeof rawInner !== 'string') return [];
  const trimmed = rawInner.trim();
  if (!trimmed) return [];

  const legacyMatches = [];
  let m;
  LEGACY_OPTION_RE.lastIndex = 0;
  while ((m = LEGACY_OPTION_RE.exec(trimmed)) !== null) {
    const item = String(m[1] || '').trim();
    if (item) legacyMatches.push(item);
  }
  if (legacyMatches.length > 0) {
    return legacyMatches;
  }

  if (/[|｜]/.test(trimmed)) {
    return trimmed
      .split(/[|｜]/)
      .map(item => item.replace(/\s*\r?\n\s*/g, ' ').trim())
      .filter(Boolean);
  }

  return trimmed
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim())
    .filter(Boolean);
}

export function parseStructuredDirectorInner(rawInner) {
  if (typeof rawInner !== 'string' || !rawInner.trim()) {
    return { isStructured: false, q1: [], q2: [], q3: [] };
  }

  const sectionRe = /(?:^|\r?\n)[ \t]*(?:\[|【)?\s*Q([123])\s*(?:\]|】)?[ \t]*[:：]?[ \t]*/gi;
  const markers = [];
  let match;
  while ((match = sectionRe.exec(rawInner)) !== null) {
    markers.push({
      qNum: Number(match[1]),
      start: match.index,
      bodyStart: match.index + match[0].length,
    });
  }

  if (markers.length === 0) {
    return { isStructured: false, q1: parseOptionItems(rawInner), q2: [], q3: [] };
  }

  const sections = { q1: [], q2: [], q3: [] };
  for (let i = 0; i < markers.length; i += 1) {
    const cur = markers[i];
    const nextStart = i + 1 < markers.length ? markers[i + 1].start : rawInner.length;
    const chunk = rawInner.slice(cur.bodyStart, nextStart).trim();
    const items = parseOptionItems(chunk);
    const key = `q${cur.qNum}`;
    if (items.length > 0) {
      sections[key] = items;
    }
  }

  return {
    isStructured: sections.q1.length > 0 || sections.q2.length > 0 || sections.q3.length > 0,
    q1: sections.q1,
    q2: sections.q2,
    q3: sections.q3,
  };
}

export function extractDreamOptionBlock(text) {
  if (typeof text !== 'string' || !hasDreamOptionTag(text)) {
    return {
      found: false,
      isStructured: false,
      options: [],
      sections: { q1: [], q2: [], q3: [] },
      rawInner: '',
      normalizedRaw: '',
    };
  }
  const normalized = normalizeDreamOptionTags(text);
  let lastInner = null;
  let match;
  CLOSED_BLOCK_RE.lastIndex = 0;
  while ((match = CLOSED_BLOCK_RE.exec(normalized)) !== null) {
    lastInner = match[1];
  }

  if (lastInner === null) {
    const tailMatch = UNCLOSED_TAIL_RE.exec(normalized);
    if (tailMatch && tailMatch[1] && /[|｜\n]/.test(tailMatch[1])) {
      lastInner = tailMatch[1];
    }
  }

  if (lastInner === null) {
    return {
      found: false,
      isStructured: false,
      options: [],
      sections: { q1: [], q2: [], q3: [] },
      rawInner: '',
      normalizedRaw: normalized,
    };
  }

  const parsed = parseStructuredDirectorInner(lastInner);
  const flatOptions = parsed.isStructured ? parsed.q1 : parseOptionItems(lastInner);
  return {
    found: true,
    isStructured: parsed.isStructured,
    options: flatOptions,
    sections: {
      q1: parsed.q1,
      q2: parsed.q2,
      q3: parsed.q3,
    },
    rawInner: lastInner.trim(),
    normalizedRaw: normalized,
  };
}

export function stripDreamOptionsForPrompt(text) {
  if (typeof text !== 'string' || !hasDreamOptionTag(text)) {
    return typeof text === 'string' ? text : '';
  }
  const normalized = normalizeDreamOptionTags(text);
  return normalized
    .replace(CLOSED_BLOCK_RE, '')
    .replace(UNCLOSED_TAIL_RE, '')
    .replace(/[ \t]+\r?\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

function appendSlotRules(lines, heading, qObj) {
  lines.push(`${heading}（${qObj.title}，共${qObj.slots.length}条）：`);
  qObj.slots.forEach((slot, idx) => {
    const ruleText = slot.desc ? `${slot.label}：${slot.desc}` : slot.label;
    lines.push(`  ${idx + 1}. ${ruleText}`);
  });
}

export function buildOptionPrompt(rawSettings) {
  const settings = mergeSettings(rawSettings);
  if (settings.mode === 'off') {
    return '';
  }

  if (settings.mode === 'director') {
    if (settings.directorGenSource === 'aux-api') {
      return '';
    }

    const qs = settings.directorQuestions;
    const q1N = qs.q1.slots.length;
    const q2N = qs.q2.slots.length;
    const q3N = qs.q3.slots.length;

    const lines = [
      '# 群像流导演问答台生成规则',
      '在正文之后，需要在<dream_option></dream_option>中按[Q1]、[Q2]、[Q3]三段，结合当前剧情与已出场/暗线人物动态生成互动选项。',
      '三道题必须严格按用户当前槽位配置依次生成：',
    ];

    appendSlotRules(lines, '[Q1] 镜头视角候选', qs.q1);
    appendSlotRules(lines, '[Q2] 剧情推进方向', qs.q2);
    appendSlotRules(lines, '[Q3] NSFW 烈度倾向', qs.q3);

    lines.push('输出格式与约束：');
    lines.push(
      `- [Q1]共${q1N}条：每条以【具体角色或阵营名】开头，用10～25字简述此刻状态或动向（轻巧精炼、不写死后续动作，方便用户多选叠加成双/三视角）。`,
    );
    lines.push(
      `- [Q2]共${q2N}条：结合当前局面动态生成推进方向，1～3为单视角具体抉择姿态（顺势/谨慎/激进，写法保持活口以适配Q1任意角色），4～5为多视角群像推法，每条15～42字，不剧透结局。`,
    );
    lines.push(
      `- [Q3]共${q3N}条：结合当前气氛由轻到重按四档生成4条NSFW选项（1轻度擦边、2常规性爱、3烈度升级/玩法加码、4极限强刺激/玩法拉满），每条12～38字。`,
    );
    lines.push('- 每段内各选项用`|`分隔，不要输出槽位编号或规则名称，只保留干净自然的选项文本。');

    if (settings.decentralizeUser) {
      lines.push(
        '- 群像去主角中心化：不单独为{{user}}强行预留槽位；当{{user}}不在用户所选镜头内时，允许其他角色或反派独立推进剧情，禁止强行让{{user}}瞬移、插话或抢戏。',
      );
    }

    if (settings.compatTailBlock) {
      lines.push(
        '- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。',
      );
      lines.push('- 选项仅作为下一步候选导演指引，不计入正文字数；若历史中残留旧选项，均视为未发生事件。');
      lines.push(
        '- 当用户输入包含【下轮导演指引】时，严格按其指定的单/双/多视角数量、推进方向与NSFW烈度推进下一幕（若未提及NSFW则按纯剧情自然推进）。',
      );
    }

    const custom = settings.customRules.trim();
    if (custom) {
      lines.push('- 附加自定义要求：');
      lines.push(custom);
    }

    lines.push('- 输出示例：');
    lines.push('```');
    lines.push('<dream_option>');
    lines.push('[Q1]');
    lines.push('【角色A】此刻状态……|【角色B】此刻动向……|【反派阵营】暗中动向……|【上帝群像】正反派全局……');
    lines.push('[Q2]');
    lines.push('单视角顺势推进……|单视角谨慎试探……|单视角激进破局……|多视角平行信息差……|多视角推进节点……');
    lines.push('[Q3]');
    lines.push('轻度擦边……|常规展开……|深度激烈……|极限烈度……');
    lines.push('</dream_option>');
    lines.push('```');
    return lines.join('\n');
  }

  // Classic 梦鲸思客 mode ('normal' | 'nsfw')
  const count = clampOptionCount(settings.optionCount);
  const isNsfw = settings.mode === 'nsfw';

  const lines = [
    '# 剧情推进选项生成规则',
    '在正文之后，需要在<dream_option></dream_option>中生成选项。',
    '选项格式生成规则：',
    '- 选项为下一步的角色行动。',
    '- 选项需要符合当前场景，以及用户扮演角色的人设，避免人设崩坏。',
    '- 选项类型有：顺延当前场景、剧情小幅度推进、时间推进、剧情新奇变化。',
  ];

  if (isNsfw) {
    lines.push('- 若当前剧情为NSFW剧情，则选项类型改为：转换姿势、角色对白、扩展玩法、剧情小幅度推进。');
  }

  lines.push('- 每个选项之间使用`|`分隔符隔离，不包含选项类型名称。');
  lines.push(`- 选项数量为${count}个。`);

  if (settings.compatTailBlock) {
    lines.push(
      '- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。',
    );
    lines.push('- 选项仅作为下一步候选行动，不计入正文字数；若历史中残留旧选项，均视为未发生事件。');
  }

  const custom = settings.customRules.trim();
  if (custom) {
    lines.push('- 附加自定义要求：');
    lines.push(custom);
  }

  lines.push('- 输出示例：');
  lines.push('```');
  lines.push('<dream_option>');
  lines.push('选项1|选项2|选项3|选项4|……');
  lines.push('</dream_option>');
  lines.push('```');

  return lines.join('\n');
}

export function buildAuxDirectorGenerateMessages(rawSettings, recentContextSnippet) {
  const settings = mergeSettings(rawSettings);
  const qs = settings.directorQuestions;
  const q1N = qs.q1.slots.length;
  const q2N = qs.q2.slots.length;
  const q3N = qs.q3.slots.length;

  const sys =
    '你是群像互动小说的专属导演选项生成器。请严格根据提供的最近剧情片段和用户的 Q1/Q2/Q3 槽位偏好，为下一幕生成贴合当前人物、地点、伏笔与气氛的动态选项。只输出严格符合要求的 <dream_option> 块，不要输出任何前言、解释或额外正文。';

  const lines = [];
  if (typeof recentContextSnippet === 'string' && recentContextSnippet.trim()) {
    lines.push(`【最近剧情片段】\n${recentContextSnippet.trim()}`);
  }
  lines.push('【用户当前的 Q1 / Q2 / Q3 槽位偏好】');
  appendSlotRules(lines, '[Q1] 镜头视角候选', qs.q1);
  appendSlotRules(lines, '[Q2] 剧情推进方向', qs.q2);
  appendSlotRules(lines, '[Q3] NSFW 烈度倾向', qs.q3);

  if (settings.decentralizeUser) {
    lines.push('【群像原则】\n不强行围绕用户主角预留视角，聚焦已出场的各主要角色、同伴与反派阵营。');
  }

  const custom = settings.customRules.trim();
  if (custom) {
    lines.push(`【附加全局要求】\n${custom}`);
  }

  lines.push(
    [
      '【严格输出要求】',
      `- [Q1]共${q1N}条：以【具体角色/阵营名】开头，10～25字简述此刻状态或动向，不写死后续动作；`,
      `- [Q2]共${q2N}条：1～3为单视角顺势/谨慎/激进具体推法，4～5为多视角平行信息差与节点推进，每条15～42字；`,
      `- [Q3]共${q3N}条：按1轻度擦边、2常规性爱、3烈度升级/玩法加码、4极限强刺激/玩法拉满结合当前场景生成，每条12～38字；`,
      '- 每段内用 `|` 分隔，严格按以下格式输出（不要加 Markdown 代码块）：',
      '<dream_option>',
      '[Q1]',
      Array.from({ length: q1N }, (_, i) => `视角${i + 1}`).join('|'),
      '[Q2]',
      Array.from({ length: q2N }, (_, i) => `方向${i + 1}`).join('|'),
      '[Q3]',
      Array.from({ length: q3N }, (_, i) => `烈度${i + 1}`).join('|'),
      '</dream_option>',
    ].join('\n'),
  );

  return {
    systemPrompt: sys,
    userPrompt: lines.join('\n\n'),
  };
}

export function parseAuxDirectorResponse(rawText) {
  const cleaned = stripReasoningOutput(rawText);
  if (!cleaned) {
    throw new Error('额外模型返回内容为空');
  }

  if (hasDreamOptionTag(cleaned)) {
    const ext = extractDreamOptionBlock(cleaned);
    if (ext.found && (ext.sections.q1.length > 0 || ext.sections.q2.length > 0 || ext.sections.q3.length > 0)) {
      return ext.sections;
    }
  }

  const unwrapped = cleaned.replace(/^```[a-zA-Z]*\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsedSections = parseStructuredDirectorInner(unwrapped);
  if (parsedSections.isStructured && parsedSections.q1.length > 0) {
    return {
      q1: parsedSections.q1,
      q2: parsedSections.q2,
      q3: parsedSections.q3,
    };
  }

  const firstBrace = unwrapped.indexOf('{');
  const lastBrace = unwrapped.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const obj = JSON.parse(unwrapped.slice(firstBrace, lastBrace + 1));
      const toArr = v => (Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : []);
      const q1 = toArr(obj.q1 || obj.Q1);
      const q2 = toArr(obj.q2 || obj.Q2);
      const q3 = toArr(obj.q3 || obj.Q3);
      if (q1.length > 0 || q2.length > 0 || q3.length > 0) {
        return { q1, q2, q3 };
      }
    } catch (_err) {
      // fall through
    }
  }

  throw new Error('未能从额外模型返回中解析出 Q1 / Q2 / Q3 选项，请重试或更换模型');
}

export function formatPovCountLabel(count) {
  if (count <= 0) return '';
  if (count === 1) return '单视角';
  if (count === 2) return '双视角并行';
  if (count === 3) return '三视角交错';
  return `${count}视角群像`;
}

export function assembleDirectorDirective({
  questions = DEFAULT_DIRECTOR_QUESTIONS,
  q1Items = [],
  q1Text = '',
  q1Custom = '',
  q2Text = '',
  q2Custom = '',
  q3Text = '',
  q3Custom = '',
  decentralizeUser = false,
} = {}) {
  const qs = cloneDirectorQuestions(questions);
  const parts = [];

  const normalizedQ1 = Array.isArray(q1Items)
    ? q1Items.map(item => String(item || '').trim()).filter(Boolean)
    : [];
  const legacyQ1 = String(q1Text || '').trim();
  if (normalizedQ1.length === 0 && legacyQ1) {
    normalizedQ1.push(legacyQ1);
  }
  const q1Extra = String(q1Custom || '').trim();

  if (normalizedQ1.length === 1) {
    const line = q1Extra ? `${normalizedQ1[0]}（补充：${q1Extra}）` : normalizedQ1[0];
    parts.push(`视角（单视角推进）：${line}`);
  } else if (normalizedQ1.length >= 2) {
    const modeLabel = formatPovCountLabel(normalizedQ1.length);
    const numbered = normalizedQ1.map((item, idx) => `(${idx + 1}) ${item}`).join('；');
    parts.push(`视角（${modeLabel}）：${numbered}${q1Extra ? `；补充：${q1Extra}` : ''}`);
  } else if (q1Extra) {
    parts.push(`视角：${q1Extra}`);
  }

  const pushAnswer = (label, mainText, customText) => {
    const main = String(mainText || '').trim();
    const extra = String(customText || '').trim();
    if (main && extra) {
      parts.push(`${label}：${main}（补充：${extra}）`);
    } else if (main) {
      parts.push(`${label}：${main}`);
    } else if (extra) {
      parts.push(`${label}：${extra}`);
    }
  };

  pushAnswer(qs.q2.title.replace(/[？?]$/, ''), q2Text, q2Custom);
  pushAnswer('NSFW 烈度', q3Text, q3Custom);

  if (parts.length === 0) return '';
  if (decentralizeUser && (normalizedQ1.length > 0 || q1Extra)) {
    parts.push('群像约束：若{{user}}不在所选视角内，请保持其退居幕后，不要强行出场或抢戏。');
  }
  return `【下轮导演指引】\n${parts.join('\n')}`;
}

export function buildOpenAIChatUrl(baseUrl) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return '';
  const clean = raw.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v\d+$/i.test(clean)) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

export function buildOpenAIModelsUrl(baseUrl) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return '';
  const clean = raw.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
  if (/\/models$/i.test(clean)) return clean;
  if (/\/v\d+$/i.test(clean)) return `${clean}/models`;
  return `${clean}/v1/models`;
}

export function parseModelListResponse(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const rawList = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];

  const seen = new Set();
  const ids = [];
  for (const item of rawList) {
    let id = '';
    if (typeof item === 'string') {
      id = item.trim();
    } else if (item && typeof item === 'object') {
      id = String(item.id || item.name || item.model || '').trim();
      if (id.startsWith('models/')) {
        id = id.slice('models/'.length);
      }
    }
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids.sort((a, b) => a.localeCompare(b));
}

export function stripReasoningOutput(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<(director_cot|think|thinking|thought|cot|[a-zA-Z0-9_]+_cot)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .trim();
}

export function extractDirectorCotOutput(rawText) {
  if (typeof rawText !== 'string') {
    return { cot: '', directive: '' };
  }
  const cotParts = [];
  const cotRe = /<(director_cot|think|thinking|thought|cot|[a-zA-Z0-9_]+_cot)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
  let match;
  while ((match = cotRe.exec(rawText)) !== null) {
    const inner = String(match[2] || '').trim();
    if (inner) cotParts.push(inner);
  }

  const directive = stripReasoningOutput(rawText)
    .replace(/^```[a-zA-Z]*\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return {
    cot: cotParts.join('\n\n'),
    directive,
  };
}

export function buildDraftPolishMessages(
  draftText,
  contextSnippet,
  customPolishPrompt,
  { decentralizeUser = false } = {},
) {
  const sys =
    typeof customPolishPrompt === 'string' && customPolishPrompt.trim()
      ? customPolishPrompt.trim()
      : DEFAULT_POLISH_PROMPT;

  const userParts = [];
  if (typeof contextSnippet === 'string' && contextSnippet.trim()) {
    userParts.push(`【最近剧情参考（用于核对场景、人名与情绪状态）】\n${contextSnippet.trim()}`);
  }
  if (decentralizeUser) {
    userParts.push('【群像护栏】\n若用户主角（{{user}}）不在所选视角内，请保持其退居幕后，不要强行安排其出场或插话。');
  }
  userParts.push(`【用户本轮选定的导演要素 / 草稿】\n${String(draftText || '').trim()}`);
  userParts.push(
    '请先在 <director_cot>...</director_cot> 内完成简短规划思考，然后在标签外直接输出精炼、适度完善行动节拍与引子台词但保留主叙事空间的【下轮导演分镜】纯文本（100～200字，不要用 Markdown 代码块包裹）。',
  );

  return {
    systemPrompt: sys,
    userPrompt: userParts.join('\n\n'),
  };
}

export function buildQuestionPolishMessages(directorQuestions, customPolishPrompt) {
  const sys =
    typeof customPolishPrompt === 'string' && customPolishPrompt.trim()
      ? customPolishPrompt.trim()
      : DEFAULT_POLISH_PROMPT;

  const payload = cloneDirectorQuestions(directorQuestions);
  const q1N = payload.q1.slots.length;
  const q2N = payload.q2.slots.length;
  const q3N = payload.q3.slots.length;

  const userPrompt = [
    '下面是我自定义的「群像导演台」Q1 / Q2 / Q3 问答规则配置（主AI和额外模型每轮都会按这三组槽位偏好动态生成具体剧情选项）：',
    '请完整保留我对每个问题标题和每个槽位的核心意图与风格倾向，把它们润色成更干练、明确、AI容易严格执行的中文短句描述。',
    `必须严格返回合法 JSON，结构与输入完全一致（q1 长度${q1N}、q2 长度${q2N}、q3 长度${q3N}，每项仅含 label 和 desc 字符串），不要输出任何额外文字或注释：`,
    JSON.stringify(payload, null, 2),
  ].join('\n\n');

  return {
    systemPrompt: sys,
    userPrompt,
  };
}

export function parsePolishedQuestionsJson(rawText, fallback = DEFAULT_DIRECTOR_QUESTIONS) {
  const cleaned = stripReasoningOutput(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('润色返回内容中未找到有效 JSON 对象');
  }
  const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  if (!parsed || typeof parsed !== 'object' || !parsed.q1 || !parsed.q2 || !parsed.q3) {
    throw new Error('润色返回的 JSON 缺少 q1 / q2 / q3 结构');
  }
  return cloneDirectorQuestions({
    q1: parsed.q1 || fallback.q1,
    q2: parsed.q2 || fallback.q2,
    q3: parsed.q3 || fallback.q3,
  });
}

export function cleanChatForGeneration(chat, stripEnabled) {
  if (!stripEnabled || !Array.isArray(chat)) {
    return 0;
  }
  let cleanedCount = 0;
  for (let i = 0; i < chat.length; i += 1) {
    const item = chat[i];
    if (!item || typeof item.mes !== 'string') continue;
    if (!hasDreamOptionTag(item.mes)) continue;
    const nextMes = stripDreamOptionsForPrompt(item.mes);
    if (nextMes !== item.mes) {
      chat[i] = { ...item, mes: nextMes };
      cleanedCount += 1;
    }
  }
  return cleanedCount;
}
