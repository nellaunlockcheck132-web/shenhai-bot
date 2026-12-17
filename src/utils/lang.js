const CYR = /[\u0400-\u04FF]/g;
const HAN = /[\u3400-\u9FFF\uF900-\uFAFF]/g;
const LAT = /[A-Za-z]/g;
const KANA = /[\u3040-\u30FF]/g;

export function detectLang(text) {
  if (!text) return null;
  const count = (re) => (String(text).match(re) || []).length;
  const c = count(CYR), h = count(HAN), l = count(LAT), k = count(KANA);
  if (k > 0 && k >= h) return 'ja';
  if (h > 0 && c > 0) return c >= h ? 'ru' : 'zh';
  if (h > 0 && h * 1.5 >= l) return 'zh';
  if (c > 0) return 'ru';
  if (l > 0) return 'en';
  return null;
}

const NAME = '最强深度求索';

// HTML-markup texts are sent with parse_mode=HTML (replyPrivately / explicit).
// Texts that may go through plain ctx.reply / editMessageText / answerCallbackQuery keep emoji only, no tags.
export const STR = {
  start: {
    ru: `✨ <b>привет! я ${NAME}</b>\n\nмогу поболтать, посмотреть картинки, поискать свежее в интернете и запомнить, что ты мне рассказываешь.\n\n<b>с чего начать</b>\n💬 просто напиши сообщение\n🖼 кинь фото или скриншот и спроси, что на нём\n🔎 <code>/web &lt;запрос&gt;</code> — поиск в интернете\n📖 <code>/help</code> — всё, что я умею\n⚙️ <code>/settings</code> — язык, память, реакции`,
    en: `✨ <b>hi! i'm ${NAME}</b>\n\ni can chat, look at pictures, search the web for fresh things and remember what you tell me.\n\n<b>where to start</b>\n💬 just text me\n🖼 send a photo or screenshot and ask about it\n🔎 <code>/web &lt;query&gt;</code> — web search\n📖 <code>/help</code> — everything i can do\n⚙️ <code>/settings</code> — language, memory, reactions`,
    zh: `✨ <b>你好！我是 ${NAME}</b>\n\n可以聊天、看图片、上网查最新信息，也会记住你告诉我的事。\n\n<b>从这里开始</b>\n💬 直接给我发消息\n🖼 发图片或截图并提问\n🔎 <code>/web &lt;关键词&gt;</code> — 联网搜索\n📖 <code>/help</code> — 我能做什么\n⚙️ <code>/settings</code> — 语言、记忆、表情回应`,
  },
  help: {
    ru: `📖 <b>что я умею</b>\n\n💬 <b>общение</b>\n• просто пиши мне; в группе позови через @ или ответом на моё сообщение\n• <code>/clear</code> — начать разговор с чистого листа\n• <code>/model</code> — какая модель отвечает\n\n🖼 <b>картинки и медиа</b>\n• кинь фото или скриншот и спроси, что на нём\n• кинь ссылку на tiktok — скачаю и пришлю видео\n\n🔎 <b>поиск</b>\n• <code>/web &lt;запрос&gt;</code> — принудительный поиск в интернете\n\n🎵 <b>музыка</b>\n• <code>/music &lt;трек&gt;</code> — найду и пришлю в лучшем качестве (flac, где есть)\n\n🧠 <b>память</b>\n• <code>/memory</code> — что я помню; <code>/memory forget all</code> — забыть всё\n• <code>/remember &lt;текст&gt;</code> — запомни это\n\n⚙️ <b>настройки и статистика</b>\n• <code>/settings</code> — язык, память, реакции\n• <code>/stats</code> — сколько мы уже наговорили\n• <code>/about</code> — кто я`,
    en: `📖 <b>what i can do</b>\n\n💬 <b>chat</b>\n• just text me; in groups ping me with @ or reply to my message\n• <code>/clear</code> — start the conversation fresh\n• <code>/model</code> — which model is answering\n\n🖼 <b>images &amp; media</b>\n• send a photo or screenshot and ask about it\n• send a tiktok link and i will fetch the video\n\n🔎 <b>search</b>\n• <code>/web &lt;query&gt;</code> — force a web search\n\n🎵 <b>music</b>\n• <code>/music &lt;track&gt;</code> — find it and send the best quality available (flac when possible)\n\n🧠 <b>memory</b>\n• <code>/memory</code> — what i remember; <code>/memory forget all</code> — forget everything\n• <code>/remember &lt;text&gt;</code> — remember this\n\n⚙️ <b>settings &amp; stats</b>\n• <code>/settings</code> — language, memory, reactions\n• <code>/stats</code> — how much we have talked\n• <code>/about</code> — who i am`,
    zh: `📖 <b>我会这些</b>\n\n💬 <b>聊天</b>\n• 直接跟我聊天；在群里 @我 或回复我的消息\n• <code>/clear</code> — 清空对话上下文\n• <code>/model</code> — 当前使用的模型\n\n🖼 <b>图片与媒体</b>\n• 发图片或截图并提问\n• 发 tiktok 链接，我帮你把视频下载发回来\n\n🔎 <b>搜索</b>\n• <code>/web &lt;关键词&gt;</code> — 强制联网搜索\n\n🎵 <b>音乐</b>\n• <code>/music &lt;歌名&gt;</code> — 找到并发送最高音质（有 flac 就用 flac）\n\n🧠 <b>记忆</b>\n• <code>/memory</code> — 我记得的事；<code>/memory forget all</code> — 全部忘记\n• <code>/remember &lt;内容&gt;</code> — 记住这个\n\n⚙️ <b>设置与统计</b>\n• <code>/settings</code> — 语言、记忆、表情回应\n• <code>/stats</code> — 我们聊了多少\n• <code>/about</code> — 我是谁`,
  },
  about: {
    ru: `🌙 <b>я ${NAME}</b>\n\nмультимодальная ai-компаньонка: текст, картинки, поиск, память. говорю по-русски, по-английски и по-китайски.\n\n<i>какой модели я внутри — не рассказываю и не угадываю.</i>`,
    en: `🌙 <b>i'm ${NAME}</b>\n\na multimodal ai companion: text, images, search, memory. i speak russian, english and chinese.\n\n<i>i don't disclose or guess which model runs under the hood.</i>`,
    zh: `🌙 <b>我是 ${NAME}</b>\n\n一个多模态 AI 伙伴：文字、图片、搜索、记忆。会说俄语、英语和中文。\n\n<i>底层模型我不透露，也不乱猜。</i>`,
  },
  rate: { ru: '🐢 эй, полегче, я не успеваю думать. подожди минутку.', en: '🐢 hey, slow down, i cannot think that fast. give me a minute.', zh: '🐢 嘿，慢一点，我跟不上啦。等一分钟。' },
  limit: { ru: '🚫 лимит токенов на сегодня исчерпан. возвращайся завтра.', en: '🚫 token limit for today is used up. come back tomorrow.', zh: '🚫 今天的 token 额度用完了，明天再来吧。' },
  cleared: { ru: '🧹 контекст очищен. с чего начнём?', en: '🧹 context cleared. where do we start?', zh: '🧹 上下文已清空。从哪开始？' },
  denied: { ru: '🙅 это не для тебя.', en: '🙅 that is not for you.', zh: '🙅 这个不是给你的。' },
  saved: { ru: '💾 запомнила.', en: '💾 saved.', zh: '💾 记住了。' },
  restart: { ru: '🔄 перезапускаюсь...', en: '🔄 restarting...', zh: '🔄 重启中...' },
  banned: { ru: '🔨 заблокировала.', en: '🔨 blocked.', zh: '🔨 已屏蔽。' },
  unbanned: { ru: '🔓 разблокировала.', en: '🔓 unblocked.', zh: '🔓 已解除屏蔽。' },
  downloading: { ru: '⬇️ качаю видео...', en: '⬇️ downloading the video...', zh: '⬇️ 正在下载视频...' },
  replying_to: { ru: 'отвечая на сообщение от', en: 'replying to a message from', zh: '回复的消息来自' },
  sources: { ru: 'источники', en: 'sources', zh: '来源' },
  no_results: { ru: '🔍 ничего не нашла в интернете по этому запросу', en: '🔍 found nothing on the web for this query', zh: '🔍 网上没找到相关内容' },
  image_default: { ru: 'что на этой картинке?', en: 'what is in this image?', zh: '这张图里有什么？' },
  group_greeting: {
    ru: `👋 привет! я <b>${NAME}</b> — зови через @ или ответом на сообщение, и я подхвачу разговор.`,
    en: `👋 hi! i'm <b>${NAME}</b> — ping me with @ or reply to my message and i will join the conversation.`,
    zh: `👋 大家好！我是 <b>${NAME}</b> — @我 或回复我的消息，我就会加入对话。`,
  },
  errors: {
    ai: { ru: '😵‍💫 что-то я зависла и потеряла мысль. попробуй ещё раз?', en: '😵‍💫 i glitched and lost my train of thought. try again?', zh: '😵‍💫 我卡住了，思路断了。再试一次？' },
    empty: { ru: '🫥 ...я тут, просто не знала, что сказать.', en: '🫥 ...i am here, just did not know what to say.', zh: '🫥 ...我在，只是不知道说什么。' },
    vision: { ru: '🙈 сейчас я не могу видеть картинки: зрение не подключено.', en: '🙈 i cannot see images right now: vision is not available.', zh: '🙈 我现在看不了图片：视觉模型不可用。' },
    media: { ru: '😔 не смогла скачать и отправить это видео.', en: '😔 could not download or send that video.', zh: '😔 视频下载或发送失败。' },
    too_big: { ru: '🐘 видео слишком большое для telegram, попробуй другое.', en: '🐘 the video is too large for telegram, try another one.', zh: '🐘 视频太大，Telegram 发不了，换一个试试。' },
    voice: { ru: '🎤 голосовые я пока не разбираю, напиши текстом.', en: '🎤 i cannot transcribe voice yet, write it in text.', zh: '🎤 我暂时听不了语音，打字告诉我吧。' },
    search: { ru: '🔌 поиск сейчас не работает.', en: '🔌 search is not working right now.', zh: '🔌 搜索暂时不可用。' },
    doc: { ru: '📄 такой файл я открыть не могу.', en: '📄 i cannot open that kind of file.', zh: '📄 这种文件我打不开。' },
    music_too_big: { ru: '🐘 трек больше лимита телеграма, не пролезет.', en: '🐘 the track is larger than the telegram limit.', zh: '🐘 文件超过 Telegram 限制。' },
    music_fail: { ru: '🎵 не смогла достать этот трек, попробуй другой.', en: '🎵 could not get that track, try another one.', zh: '🎵 这首拿不到，换一首。' },
    music_preview: { ru: '✂️ это только превью на 30 секунд: полной версии в бесплатных источниках нет.', en: '✂️ only a 30 second preview exists there, no full version on free sources.', zh: '✂️ 只有 30 秒预览，免费源没有完整版本。' },
    music_send: { ru: '📤 скачала, но отправить не смогла.', en: '📤 downloaded it but could not send it.', zh: '📤 下载好了但发送失败。' },
  },
  music_usage: {
    ru: '🎵 что искать? например: <code>/music pink floyd time</code>\nкачаю лучшее доступное: flac где он есть, иначе 320.',
    en: '🎵 what should i look for? e.g. <code>/music pink floyd time</code>\ni fetch the best available: flac where it exists, otherwise 320.',
    zh: '🎵 要找什么歌？例如 <code>/music pink floyd time</code>\n我会取能拿到的最好音质：有 flac 就 flac，否则 320。',
  },
  music_searching: { ru: '🔎 ищу трек...', en: '🔎 searching...', zh: '🔎 正在搜索...' },
  music_results: { ru: '🎧 вот что нашла, жми номер:', en: '🎧 found these, tap a number:', zh: '🎧 找到了这些，点数字选一个：' },
  music_none: { ru: '🤷‍♀️ ничего не нашла. попробуй «артист - название».', en: '🤷‍♀️ found nothing. try "artist - title".', zh: '🤷‍♀️ 没找到。试试「歌手 - 歌名」。' },
  music_stale: { ru: '⌛ список устарел, повтори /music', en: '⌛ list expired, run /music again', zh: '⌛ 列表过期了，重新 /music' },
  music_fetching: { ru: '⬇️ качаю...', en: '⬇️ downloading...', zh: '⬇️ 下载中...' },
  memory: {
    header: { ru: '🧠 <b>вот что я помню о тебе:</b>', en: '🧠 <b>here is what i remember about you:</b>', zh: '🧠 <b>我记得的关于你的事：</b>' },
    empty: { ru: '🌱 пока ничего не запомнила. расскажи что-нибудь о себе.', en: '🌱 nothing memorised yet. tell me something about yourself.', zh: '🌱 还没记住什么。跟我讲讲你自己吧。' },
    forgotten: { ru: '🧽 забыла.', en: '🧽 forgotten.', zh: '🧽 忘了。' },
    forgotten_all: { ru: '🧽 забыла всё о тебе. начнём заново?', en: '🧽 forgot everything about you. start over?', zh: '🧽 关于你的全忘了。重新开始？' },
    off: { ru: '🔕 долгосрочная память выключена.', en: '🔕 long-term memory is off.', zh: '🔕 长期记忆已关闭。' },
    on: { ru: '🔔 долгосрочная память включена.', en: '🔔 long-term memory is on.', zh: '🔔 长期记忆已开启。' },
    usage: {
      ru: '• <code>/memory</code> — список\n• <code>/memory forget &lt;номер&gt;</code> — забыть одно\n• <code>/memory forget all</code> — забыть всё\n• <code>/memory off|on</code> — выключить/включить память',
      en: '• <code>/memory</code> — list\n• <code>/memory forget &lt;n&gt;</code> — forget one\n• <code>/memory forget all</code> — forget everything\n• <code>/memory off|on</code> — disable/enable memory',
      zh: '• <code>/memory</code> — 列表\n• <code>/memory forget &lt;编号&gt;</code> — 忘记一条\n• <code>/memory forget all</code> — 全部忘记\n• <code>/memory off|on</code> — 关闭/开启记忆',
    },
  },
  stats: {
    you: {
      ru: '💬 сообщений от тебя: <b>{msgs}</b>\n📨 запросов сегодня: <b>{req}</b>\n🔢 токенов сегодня: <b>{tok}</b>\n📈 токенов всего: <b>{total}</b>',
      en: '💬 messages from you: <b>{msgs}</b>\n📨 requests today: <b>{req}</b>\n🔢 tokens today: <b>{tok}</b>\n📈 tokens total: <b>{total}</b>',
      zh: '💬 你的消息数：<b>{msgs}</b>\n📨 今日请求：<b>{req}</b>\n🔢 今日 token：<b>{tok}</b>\n📈 累计 token：<b>{total}</b>',
    },
    global: {
      ru: '⏱ uptime: <b>{uptime}</b>\n🧠 ram: <b>{rss} MB</b>\n👥 пользователей: <b>{users}</b> · чатов: <b>{chats}</b> · сообщений: <b>{msgs}</b>\n📨 запросов сегодня: <b>{req}</b> · токенов сегодня: <b>{tok}</b>',
      en: '⏱ uptime: <b>{uptime}</b>\n🧠 ram: <b>{rss} MB</b>\n👥 users: <b>{users}</b> · chats: <b>{chats}</b> · messages: <b>{msgs}</b>\n📨 requests today: <b>{req}</b> · tokens today: <b>{tok}</b>',
      zh: '⏱ 运行时间：<b>{uptime}</b>\n🧠 内存：<b>{rss} MB</b>\n👥 用户：<b>{users}</b> · 聊天：<b>{chats}</b> · 消息：<b>{msgs}</b>\n📨 今日请求：<b>{req}</b> · 今日 token：<b>{tok}</b>',
    },
  },
  settings: {
    title: { ru: '⚙️ <b>настройки</b>', en: '⚙️ <b>settings</b>', zh: '⚙️ <b>设置</b>' },
    lang: { ru: '🌐 язык', en: '🌐 language', zh: '🌐 语言' },
    auto: { ru: 'авто', en: 'auto', zh: '自动' },
    mem: { ru: '🧠 память', en: '🧠 memory', zh: '🧠 记忆' },
    react: { ru: '🎭 реакции', en: '🎭 reactions', zh: '🎭 表情回应' },
    prob: { ru: '💬 вероятность отвечать в группе', en: '💬 chance to reply in group', zh: '💬 群里主动回复概率' },
    mention: { ru: '🔔 только по упоминанию', en: '🔔 mention only', zh: '🔔 仅被 @ 时回复' },
    on: { ru: 'вкл', en: 'on', zh: '开' },
    off: { ru: 'выкл', en: 'off', zh: '关' },
    close: { ru: 'закрыть', en: 'close', zh: '关闭' },
    saved: { ru: '✅ готово', en: '✅ done', zh: '✅ 好了' },
    group_only: { ru: 'настройки группы меняет только владелец бота.', en: 'only the bot owner changes group settings.', zh: '群设置只有机器人的主人能改。' },
  },
};

export function tr(lang, key, vars = {}) {
  const get = (o, k) => k.split('.').reduce((acc, p) => (acc && acc[p] !== undefined ? acc[p] : undefined), o);
  const node = get(STR, key);
  let s;
  if (node && typeof node === 'object') s = node[lang] ?? node.en ?? node.ru;
  else s = typeof node === 'string' ? node : undefined;
  if (s === undefined) s = key;
  return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : `{${k}}`));
}

export function pickLang(...candidates) {
  for (const c of candidates) if (c && STR[c]) return c;
  return 'en';
}
