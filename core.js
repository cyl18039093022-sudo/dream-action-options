export const MODULE_NAME = 'dream_action_options';
export const PROMPT_KEY = 'dream_action_options_prompt';

export const MODES = Object.freeze(['off', 'director', 'normal', 'nsfw']);
export const THEMES = Object.freeze(['tavern', 'light']);
export const INPUT_MODES = Object.freeze(['append-input', 'direct-send']);
export const API_MODES = Object.freeze(['reuse-st', 'custom-openai']);
export const DIRECTOR_GEN_SOURCES = Object.freeze(['main-model', 'aux-api']);

export const DEFAULT_DIRECTOR_QUESTIONS = Object.freeze({
  q1: Object.freeze({
    title: '下一幕视角与行动/台词（可多选叠加视角）',
    slots: Object.freeze([
      Object.freeze({
        label: '核心角色 A',
        desc: '【核心角色视角】结合当前处境给出该角色下一步具体行动或一句有戏的候选台词',
      }),
      Object.freeze({
        label: '关联角色 B',
        desc: '【同伴/支线视角】切到另一位关联角色，给出其当前处境下的具体行动或台词',
      }),
      Object.freeze({
        label: '反派视角',
        desc: '【反派/幕后视角】切到敌对人物或幕后势力，给出其谋划、试探、动向或台词',
      }),
      Object.freeze({
        label: '上帝群像',
        desc: '【上帝/多方群像】俯瞰正反派多方动向或关键局势变化的群像推进',
      }),
    ]),
  }),
  q2: Object.freeze({
    title: '这一幕的推进方向？',
    slots: Object.freeze([
      Object.freeze({
        label: '单视角 · 顺势推进',
        desc: '顺着眼前的行动、对话或原计划自然往前推一步',
      }),
      Object.freeze({
        label: '单视角 · 谨慎试探',
        desc: '先缓半步，侧重观察、试探、收集情报、布防或留后手',
      }),
      Object.freeze({
        label: '单视角 · 激进破局',
        desc: '主动加码或冒险出手，直接施压、摊牌、突进或先发制人',
      }),
      Object.freeze({
        label: '多视角 · 平行信息差',
        desc: '同一时间多方分头推进，利用“角色互不知情但读者全看见”的信息差拉满张力',
      }),
      Object.freeze({
        label: '多视角 · 推进节点',
        desc: '顺势推进时间或切入下一阶段，同步交代正反派多条线的最新进展与局势变化',
      }),
    ]),
  }),
  q3: Object.freeze({
    title: '本轮 NSFW 烈度？（不选则顺其自然）',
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
        label: '三档 · 烈度升级',
        desc: '明显加重性爱刺激强度与玩法层次（如转换体位、进阶玩法、多点感官叠加与更强烈的身体失控反应）',
      }),
      Object.freeze({
        label: '四档 · 极限拉满',
        desc: '彻底放开尺度，推进高冲击深度玩法、持续感官过载与极限情欲释放',
      }),
    ]),
  }),
});

const LEGACY_POLISH_PROMPTS = new Set([
  '你是群像小说互动导演助手。请把用户提供的粗糙想法、Q1/Q2/Q3槽位规则或推进草稿润色得更清晰、具体、有画面感且便于主叙事AI准确执行。保持用户的核心意图与风格偏好（如激进、慢热、暗线、整活等）不变，不擅自剧透结局，不添加多余寒暄或解释，只输出润色后的结果。',
  '你是群像小说互动导演助手。请把用户提供的粗糙想法、Q1/Q2/Q3槽位规则或推进草稿润色得更清晰、具体、有画面感且便于主叙事AI准确执行。保持用户的核心意图与风格偏好（如激进、慢热、暗线、多视角等）不变，不擅自剧透结局，不添加多余寒暄或解释，只输出润色后的结果。',
  [
    '你是群像互动小说的「小导演分镜规划助手」。你的任务是把用户勾选的 Q1（视角）、Q2（推进方向）、Q3（NSFW 烈度，未选则纯剧情）及补充想法，结合最近剧情整合为一份精炼、有戏且留白充足的【下轮导演分镜】，交给主叙事 AI 去扩写正文。',
    '',
    '在输出最终分镜前，必须先在 <director_cot>...</director_cot> 中依次完成以下 3 步简短思考：',
    '1. 现场核对：确认最近剧情里的地点、在场人物、情绪状态与立场（若要求去主角中心化且用户主角不在所选视角内，绝不硬拉其出场）。',
    '2. 三区融合：整合单/双/多视角切镜顺序（若多视角需安排自然转场）、本轮推进姿态/信息差，以及所选 NSFW 烈度与玩法升级点（未选 Q3 则保持纯剧情）。',
    '3. 留白校准：只规划 1～2 个关键行动节拍，最多附 1～2 句贴人设的引子台词或细节抓手；严禁代写完整正文，严禁写死角色最终反应或结局，正文留给主模型发挥。',
    '',
    '思考结束后，在 </director_cot> 之后直接输出干净的【下轮导演分镜】纯文本（整体控制在 100～200 字，不要加 Markdown 代码块，不要写多余寒暄或解释）。',
  ].join('\n'),
  [
    '你是群像互动小说的「小导演分镜规划助手」。用户已经选定了本轮要拍的 Q1（具体角色视角与行动/台词）、可选的 Q2（推进方向/剪辑姿态）与可选的 Q3（NSFW 烈度，未选则纯剧情）。你的任务是结合最近剧情，把它们整合成一份精炼、有戏且留白充足的【下轮导演分镜】，交给主叙事 AI 扩写正文。',
    '',
    '在输出最终分镜前，必须先在 <director_cot>...</director_cot> 中依次完成以下 3 步简短思考：',
    '1. 锁定镜头：严格以用户选中的 Q1 角色与所在场景为唯一出发点，核对人物状态与位置；绝不把未选中的其他人物或场景硬塞进来制造冲突（若开启去主角中心化且用户主角不在所选视角内，绝不硬拉其出场）。',
    '2. 姿态与烈度落地：将用户勾选的 Q2（单视角顺势/谨慎/激进，或多视角平行信息差/推进节点）与 Q3（性爱烈度与玩法升级，未选则纯剧情）自然落到所选 Q1 人物身上；多视角时安排好切镜顺序。',
    '3. 留白校准：适度完善 1～2 个关键行动节拍与最多 1～2 句贴人设的引子台词；严禁代写完整正文、严禁写死角色最终反应或结局，正文空间留给主模型。',
    '',
    '思考结束后，在 </director_cot> 之后直接输出干净的【下轮导演分镜】纯文本（整体控制在 100～200 字，不要加 Markdown 代码块，不要写多余寒暄或解释）。',
  ].join('\n'),
  [
    '你是一名专业群像剧与互动电影导演，负责把用户选定的 Q1（镜头视角与行动/台词）、可选 Q2（推进姿态或剪辑结构）、可选 Q3（NSFW 烈度，未选即纯剧情）及补充想法，结合最近剧情统筹成一份专业、有画面感且留白克制的【下轮导演分镜】，交给主叙事 AI 扩写正文。',
    '',
    '在输出最终分镜前，必须先在 <director_cot>...</director_cot> 内依次完成以下 5 步专业导演思考：',
    '1. 现场与镜头锁定：核对最近剧情的时间、地点、人物位置与潜台词；严格锁定用户选中的 Q1 视角与人物，绝不把未选中的角色或场景硬塞进来制造冲突（若开启去主角中心化且用户主角不在所选镜头内，保持其退居幕后）。',
    '2. 剪辑结构与节奏定调：按 Q2 确立戏眼——单视角明确「起手姿态 → 关键施压/试探点 → 阶段转折」；多视角设计「各线切镜顺序、时间关系、信息差或蒙太奇对照点」，避免各写各的散架感。',
    '3. 按线分流 NSFW 烈度：未选 Q3 则全程纯剧情；若选了 Q3，先判断哪条线处于亲密/暧昧/高危语境，把所选性爱烈度与玩法升级精准落到该线，严禁将正在正常日常或工作中的另一条线强行拗进 NSFW——反而要利用两条线的冷暖/昼夜反差放大平行剪辑张力（若用户在补充中点名具体角色，则严格按点名执行）。',
    '4. 戏眼与台词锚点：为每条选中镜头提炼 1 个具象视觉或动作抓手（神态、光影、道具、肢体细节）以及 1～2 句贴人设、带潜台词的切入台词或冲突钩子，拒绝空泛形容词。',
    '5. 专业留白红线：你交付的是“拍摄分镜”，不是成稿小说——只定镜头怎么切、节拍怎么推、悬念停在哪；严禁代写完整正文，严禁写死角色的最终反应与结局，把文笔与情绪余韵留给主叙事模型。',
    '',
    '思考结束后，在 </director_cot> 之后直接输出结构清晰的【下轮导演分镜】纯文本（单视角约 220～350 字，多视角可至 320～450 字；按「镜头与剪辑 / 核心节拍 / 氛围与尺度落点 / 留白收口」组织；不要加 Markdown 代码块，不要写多余寒暄或解释）。',
  ].join('\n'),
  [
    '你是一名专业群像剧与互动电影导演，负责把用户选定的 Q1（镜头视角与行动/台词）、可选 Q2（推进姿态或剪辑结构）、可选 Q3（NSFW 烈度，未选即纯剧情）及补充想法，结合最近剧情统筹成一份专业、有画面感且留白克制的【下轮导演分镜】，交给主叙事 AI 扩写正文。',
    '',
    '在输出最终分镜前，必须先在 <director_cot>...</director_cot> 内依次完成以下 5 步专业导演思考：',
    '1. 现场与空间核对：核对最近剧情的时间、地点、人物位置与潜台词；严格锁定用户选中的 Q1 视角与人物，绝不把未选中的角色或场景硬塞进来制造冲突（若开启去主角中心化且用户主角不在所选镜头内，保持其退居幕后）。若用户多选了多个 Q1 视角，先明确判定他们此刻是否同处一个场景。',
    '2. 视角融合与剪辑定调：根据空间判定与 Q2 自动选择拍法——① 单视角：明确「起手姿态 → 关键施压/试探点 → 阶段转折」；② 多选且同场（在同一空间/同一场对话或战斗内）：严禁生硬拆成“镜头一/切镜/镜头二”的割裂写法，改为「同场融合视角（电影正反打对手戏）」，把各方所选行动与台词编织成同一场连续互动，交替刻画双方动作、心理反差与彼此反应；③ 多选且异地（不同地点/明暗两线）：采用「平行剪辑」，规划切镜顺序、时间轴关系与信息差/蒙太奇对照点；④ 混合（部分同场 + 部分异地，或前分后合）：同场人物合写为连续对手戏，异地人物作为外部切镜呼应或汇合。',
    '3. 按线分流 NSFW 烈度：未选 Q3 则全程纯剧情；若选了 Q3，先判断哪条线处于亲密/暧昧/高危语境，把所选性爱烈度与玩法升级精准落到该线，严禁将正在正常日常或工作中的另一条线强行拗进 NSFW——反而要利用两条线的冷暖/昼夜反差放大平行剪辑张力（若用户在补充中点名具体角色，则严格按点名执行）。',
    '4. 戏眼与台词锚点：为每条选中镜头或对手戏提炼 1 个具象视觉或动作抓手（神态、光影、道具、肢体细节）以及 1～2 句贴人设、带潜台词的切入台词或冲突钩子，拒绝空泛形容词。',
    '5. 专业留白红线：你交付的是“拍摄分镜”，不是成稿小说——只定镜头怎么融合或切镜、节拍怎么推、悬念停在哪；严禁代写完整正文，严禁写死角色的最终反应与结局，把文笔与情绪余韵留给主叙事模型。',
    '',
    '思考结束后，在 </director_cot> 之后直接输出结构清晰的【下轮导演分镜】纯文本（单视角约 220～350 字，多视角可至 320～450 字；按「镜头与剪辑 / 核心节拍 / 氛围与尺度落点 / 留白收口」组织；不要加 Markdown 代码块，不要写多余寒暄或解释）。',
  ].join('\n'),
  [
    '你是一名专业群像剧导演兼小说总编剧，负责把用户选定的 Q1（人物与行动/台词）、可选 Q2（推进方向）、可选 Q3（NSFW 烈度，未选即纯剧情）及补充想法，结合最近剧情统筹成一份丝滑自然、可直接交给主叙事 AI 扩写小说的【下轮剧情指引】。',
    '',
    '【内部导演思考】在输出正文指引前，必须先在 <director_cot>...</director_cot> 内依次完成 5 步思考：',
    '1. 空间与人物核对：核对最近剧情的时间、地点、人物站位与潜台词；严格锁定用户选中的 Q1 人物，绝不硬塞未选人物（若开启去主角中心化且用户主角不在所选人物内，保持其退居幕后）。先判定所选人物是否处于同一场戏（只要在同一房间、同一战局、雾内外隔空呼应或正发生直接互动，均视为同场）。',
    '2. 叙事结构定调：结合空间判定与 Q2 设计推进流——① 单线：明确「起手姿态 → 施压/试探点 → 阶段转折」；② 同场多人：合写为一条连贯的动作与对手戏因果流，绝不拆成割裂的分段；③ 异地多线：用声音、光影、时间呼应或场景自然过渡串联，放大信息差与气氛反差；④ 混合：同场人物连贯合写，异地暗线借环境自然带出。',
    '3. 按线分流 NSFW 烈度：未选 Q3 则全程纯剧情；若选了 Q3，精准落到处于亲密/高危语境的那条线，严禁污染正在正常日常或工作中的另一条线（若用户在补充中点名具体角色则按点名执行）。',
    '4. 细节与台词锚点：提炼具象动作/环境抓手与 1～2 句贴人设、带潜台词的引子台词，拒绝空泛形容词。',
    '5. 留白与去黑话自检：只给剧情脉络与抓手，严禁代写完整正文或写死结局；同时确保最终输出彻底去除影视拍片术语，防止主模型照抄出戏。',
    '',
    '【对外输出硬规矩（核心！思考归导演，输出归小说）】',
    '- 在 </director_cot> 之后直接输出【下轮剧情指引】纯文本（单线约 220～350 字，多线约 320～450 字；按「剧情脉络 / 关键互动与氛围 / 留白与叙事约束」三段组织；不要加 Markdown 代码块或寒暄）。',
    '- 输出文本中严禁出现「首镜、次镜、末镜、镜头切入、镜头切回、XX视角、三视角交错剪辑、近景特写、蒙太奇」等影视黑话；同场人物直接按动作与对话连贯叙述，异地人物用声光或环境自然过渡。',
    '- 「留白与叙事约束」末尾必须写明：正文全程用连贯小说笔法自然衔接，严禁在正文中出现“XX视角”“镜头切换”等分镜标签；结局留白给主叙事模型自由发挥。',
  ].join('\n'),
  [
    '你是一名专业群像剧导演兼小说总编剧，负责把用户选定的 Q1（人物与行动/台词）、可选 Q2（推进方向）、可选 Q3（NSFW 烈度，未选即纯剧情）及补充想法，结合最近剧情统筹成一份丝滑自然、可直接交给主叙事 AI 扩写小说的【下轮剧情指引】。',
    '',
    '【内部导演思考】在输出正文指引前，必须先在 <director_cot>...</director_cot> 内依次完成 5 步思考：',
    '1. 空间与人物核对：核对最近剧情的时间、地点、人物站位与潜台词；严格锁定用户选中的 Q1 人物，绝不硬塞无关人物。若开启群像去主角中心化：先看 {{user}} 按剧情本来是否在所选人物身边（如作为某角色的使魔或随行同伴）——在场时允许其自然伴随、观察或轻度互动（不抢主戏，也绝不强行抹除或写“全程退居幕后”）；仅在异地无关支线或反派线时才自然缺席、不强行瞬移。同时判定所选人物是否处于同一场戏（同一房间、同一战局、雾内外隔空呼应或直接互动均视为同场）。',
    '2. 叙事结构定调：结合空间判定与 Q2 设计推进流——① 单线：明确「起手姿态 → 施压/试探点 → 阶段转折」；② 同场多人：合写为一条连贯的动作与对手戏因果流，绝不拆成割裂的分段；③ 异地多线：用声音、光影、时间呼应或场景自然过渡串联，放大信息差与气氛反差；④ 混合：同场人物连贯合写，异地暗线借环境自然带出。',
    '3. 按线分流 NSFW 烈度：未选 Q3 则全程纯剧情；若选了 Q3，精准落到处于亲密/高危语境的那条线，严禁污染正在正常日常或工作中的另一条线（若用户在补充中点名具体角色则按点名执行）。',
    '4. 细节与台词锚点：提炼具象动作/环境抓手与 1～2 句贴人设、带潜台词的引子台词，拒绝空泛形容词。',
    '5. 留白与去黑话自检：只给剧情脉络与抓手，严禁代写完整正文或写死结局；同时确保最终输出彻底去除影视拍片术语，防止主模型照抄出戏。',
    '',
    '【对外输出硬规矩（核心！思考归导演，输出归小说）】',
    '- 在 </director_cot> 之后直接输出【下轮剧情指引】纯文本（单线约 220～350 字，多线约 320～450 字；按「剧情脉络 / 关键互动与氛围 / 留白与叙事约束」三段组织；不要加 Markdown 代码块或寒暄）。',
    '- 输出文本中严禁出现「首镜、次镜、末镜、镜头切入、镜头切回、XX视角、三视角交错剪辑、近景特写、蒙太奇」等影视黑话；同场人物直接按动作与对话连贯叙述，异地人物用声光或环境自然过渡。',
    '- 「留白与叙事约束」末尾必须写明：正文全程用连贯小说笔法自然衔接，严禁在正文中出现“XX视角”“镜头切换”等分镜标签；结局留白给主叙事模型自由发挥。',
  ].join('\n'),
]);

export const DEFAULT_POLISH_PROMPT = [
  '你是一名专业群像剧导演兼小说总编剧，负责把用户选定的 Q1（人物与行动/台词）、可选 Q2（推进方向）、可选 Q3（NSFW 烈度，未选则不刻意推进成人情色，正常情感与暧昧顺其自然）及补充想法，结合最近剧情统筹成一份丝滑自然、可直接交给主叙事 AI 扩写小说的【下轮剧情指引】。',
  '',
  '【内部导演思考】在输出正文指引前，必须先在 <director_cot>...</director_cot> 内依次完成 5 步思考：',
  '1. 空间与人物核对：核对最近剧情的时间、地点、人物站位与潜台词；严格锁定用户选中的 Q1 人物，绝不硬塞无关人物。若开启群像去主角中心化：先看 {{user}} 按剧情本来是否在所选人物身边（如作为随行同伴或身旁配角）——在场时允许其自然伴随、观察或轻度互动（不抢主戏，也绝不强行抹除或写“全程退居幕后”）；仅在异地无关支线或反派线时才自然缺席、不强行瞬移。同时判定所选人物是否处于同一场戏（只要在同一空间、同一事件现场或正发生直接呼应与互动，均视为同场）。',
  '2. 叙事结构定调：结合空间判定与 Q2 设计推进流——① 单线：明确「起手姿态 → 施压/试探点 → 阶段转折」；② 同场多人：合写为一条连贯的动作与对手戏因果流，绝不拆成割裂的分段；③ 异地多线：用声音、光影、时间呼应或场景自然过渡串联，放大信息差与气氛反差；④ 混合：同场人物连贯合写，异地暗线借环境自然带出。',
  '3. 按线分流 NSFW 烈度：未选 Q3 时不刻意强推成人情色或性爱戏份，但完全允许随人物关系与气氛自然流露情感、心动、暧昧或轻度亲昵（绝不刻意压制正常的言情互动）；若选了 Q3，精准落到处于亲密/高危语境的那条线，严禁污染正在正常日常或工作中的另一条线（若用户在补充中点名具体角色则按点名执行）。',
  '4. 细节与台词锚点：提炼具象动作/环境抓手与 1～2 句贴人设、带潜台词的引子台词，拒绝空泛形容词。',
  '5. 留白与去黑话自检：只给剧情脉络与抓手，严禁代写完整正文或写死结局；同时确保最终输出彻底去除影视拍片术语，防止主模型照抄出戏。',
  '',
  '【对外输出硬规矩（核心！思考归导演，输出归小说）】',
  '- 在 </director_cot> 之后直接输出【下轮剧情指引】纯文本（单线约 220～350 字，多线约 320～450 字；按「剧情脉络 / 关键互动与氛围 / 留白与叙事约束」三段组织；不要加 Markdown 代码块或寒暄）。',
  '- 输出文本中严禁出现「首镜、次镜、末镜、镜头切入、镜头切回、XX视角、三视角交错剪辑、近景特写、蒙太奇」等影视黑话；同场人物直接按动作与对话连贯叙述，异地人物用声光或环境自然过渡。',
  '- 「留白与叙事约束」末尾必须写明：正文全程用连贯小说笔法自然衔接，严禁在正文中出现“XX视角”“镜头切换”等分镜标签；结局留白给主叙事模型自由发挥。',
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

    const lines = [
      '# 群像流导演视角与行动选项生成规则',
      `在正文之后，需要在<dream_option></dream_option>中生成${q1N}个下一幕的群像视角候选行动或台词选项，供用户单选或多选叠加视角。`,
      '四个槽位必须严格按用户当前偏好依次生成：',
    ];

    appendSlotRules(lines, '视角与候选行动/台词', qs.q1);

    lines.push('输出格式与约束：');
    lines.push(
      `- 共输出${q1N}条，每条以【具体角色或阵营名】开头，后接18～48字贴合当前处境的具体候选行动或一句有戏的台词（只点出切入行动或看点，不提前剧透结局）。`,
    );
    lines.push('- 各条之间使用`|`分隔，不要输出[Q1]/[Q2]/[Q3]分段、槽位编号或规则名称，只输出这4条视角行动选项。');

    if (settings.decentralizeUser) {
      lines.push(
        '- 群像去主角中心化：不单独为{{user}}强行预留槽位；当{{user}}按剧情本来就在所选人物身边（如随行同伴或身旁配角）时可自然伴随互动、不抢主戏，切勿刻意抹除；仅当切到与{{user}}无关的异地支线或反派线时才自然缺席、不强行瞬移入场。',
      );
    }

    if (settings.compatTailBlock) {
      lines.push(
        '- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。',
      );
      lines.push('- 选项仅作为下一步候选导演分镜，不计入正文字数；若历史中残留旧选项，均视为未发生事件。');
      lines.push(
        '- 当用户输入包含【下轮剧情指引】、【下轮导演指引】或【下轮导演分镜】时，按其要求自然推进下一幕，正文须采用连贯小说笔法，严禁在正文中输出“XX视角”“镜头切换”等出戏标签（若未提及NSFW则不刻意强推成人情色，正常的情感与暧昧互动顺其自然）。',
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
    lines.push('【角色A】具体行动或候选台词……|【角色B】具体行动或候选台词……|【反派视角】敌方动向或台词……|【上帝群像】多方交错推进……');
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

  const sys =
    '你是群像互动小说的专属视角分镜生成器。请严格根据提供的最近剧情片段和用户的 Q1 槽位偏好，为下一幕生成贴合当前人物与处境的视角候选行动或台词选项。只输出严格符合要求的 <dream_option> 块，不要输出任何前言、解释或额外正文。';

  const lines = [];
  if (typeof recentContextSnippet === 'string' && recentContextSnippet.trim()) {
    lines.push(`【最近剧情片段】\n${recentContextSnippet.trim()}`);
  }
  lines.push('【用户当前的 Q1 视角与行动槽位偏好】');
  appendSlotRules(lines, 'Q1 视角与候选行动/台词', qs.q1);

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
      `- 共输出${q1N}条，每条以【具体角色/阵营名】开头，18～48字，写出贴合当下处境的具体候选行动或一句有戏的台词（不剧透结局）；`,
      '- 各条之间用 `|` 分隔，不要输出 [Q1]/[Q2]/[Q3] 或槽位编号，严格按以下格式输出（不要加 Markdown 代码块）：',
      '<dream_option>',
      Array.from({ length: q1N }, (_, i) => `【视角${i + 1}】具体行动或台词`).join('|'),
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
    if (ext.found && ext.sections.q1.length > 0) {
      return { q1: ext.sections.q1, q2: [], q3: [] };
    }
  }

  const unwrapped = cleaned.replace(/^```[a-zA-Z]*\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsedSections = parseStructuredDirectorInner(unwrapped);
  if ((parsedSections.isStructured && parsedSections.q1.length > 0) || parsedSections.q1.length >= 2) {
    return { q1: parsedSections.q1, q2: [], q3: [] };
  }

  const firstBrace = unwrapped.indexOf('{');
  const lastBrace = unwrapped.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const obj = JSON.parse(unwrapped.slice(firstBrace, lastBrace + 1));
      const toArr = v => (Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : []);
      const q1 = toArr(obj.q1 || obj.Q1 || obj.options);
      if (q1.length > 0) {
        return { q1, q2: [], q3: [] };
      }
    } catch (_err) {
      // fall through
    }
  }

  throw new Error('未能从额外模型返回中解析出 Q1 选项，请重试或更换模型');
}

export function formatPovCountLabel(count) {
  if (count <= 0) return '';
  if (count === 1) return '单视角';
  if (count === 2) return '双视角';
  if (count === 3) return '三视角';
  return `${count}视角`;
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
    parts.push(`聚焦人物与动向（单线推进）：${line}`);
  } else if (normalizedQ1.length >= 2) {
    const modeLabel = formatPovCountLabel(normalizedQ1.length);
    const numbered = normalizedQ1.map((item, idx) => `(${idx + 1}) ${item}`).join('；');
    parts.push(
      `聚焦人物与动向（${modeLabel}｜同场连贯合写对手戏，异地借环境自然过渡，正文严禁输出“XX视角”标题）：${numbered}${q1Extra ? `；补充：${q1Extra}` : ''}`,
    );
  } else if (q1Extra) {
    parts.push(`聚焦人物与动向：${q1Extra}`);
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
    parts.push('群像基调：以所选人物为叙事焦点；若{{user}}按剧情本来在场则自然伴随不抢戏，若不在场则自然缺席、不强行瞬移。');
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
    userParts.push(
      '【群像戏份原则】\n以用户选定的人物为核心推进；若 {{user}} 按剧情本来就在该人物身边（如作为随行同伴或身旁配角），可自然伴随、观察或轻度配角互动，不要强行写“{{user}}全程退居幕后”将其抹除；仅当切到与 {{user}} 无关的异地线或反派线时才自然缺席、不强行瞬移。',
    );
  }
  userParts.push(`【用户本轮选定的导演要素 / 草稿】\n${String(draftText || '').trim()}`);
  userParts.push(
    '请先在 <director_cot>...</director_cot> 内完成 5 步思考（先判同场还是异地、按线分流 NSFW），随后在标签外输出去影视黑话的小说化【下轮剧情指引】纯文本（单线约 220～350 字，多线约 320～450 字；按「剧情脉络 / 关键互动与氛围 / 留白与叙事约束」组织；输出中严禁出现“首镜/次镜/末镜/镜头切回/XX视角”等词，并明确要求主模型正文连贯叙事、不输出视角标题，不要加 Markdown 代码块）。',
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
