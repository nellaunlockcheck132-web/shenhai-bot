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

export const STR = {
  start: {
    ru: `привет! я ${NAME}. могу болтать, смотреть картинки, искать свежее в интернете и помнить, что ты мне рассказывал.\n\nполезное:\n/help - что я умею\n/settings - язык, память, реакции\n/memory - что я о тебе помню\n/web <запрос> - поиск в интернете`,
    en: `hi! i'm ${NAME}. i can chat, look at pictures, search the web for fresh things and remember what you tell me.\n\nuseful:\n/help - what i can do\n/settings - language, memory, reactions\n/memory - what i remember about you\n/web <query> - web search`,
    zh: `你好！我是 ${NAME}。可以聊天、看图片、上网查最新信息，也会记住你告诉我的事。\n\n常用命令：\n/help - 我能做什么\n/settings - 语言、记忆、表情回应\n/memory - 我记得的关于你的事\n/web <关键词> - 联网搜索`,
  },
  help: {
    ru: 'вот что я умею:\nпросто пиши мне, в группе позови через @ или ответом на моё сообщение.\nкинь фото или скриншот и спроси что на нём.\nкинь ссылку на tiktok - скачаю и пришлю видео.\n\n/settings - язык, память, реакции\n/model - какая модель отвечает\n/memory - что я помню; /memory forget all - забыть всё\n/remember <текст> - запомни это\n/clear - начать разговор с чистого листа\n/web <запрос> - принудительный поиск\n/music <трек> - найду и пришлю в лучшем качестве (flac где есть)\n/stats - сколько мы уже наговорили\n/about - кто я',
    en: 'here is what i can do:\njust text me; in groups ping me with @ or reply to my message.\nsend a photo or screenshot and ask about it.\nsend a tiktok link and i will fetch the video.\n\n/settings - language, memory, reactions\n/model - which model is answering\n/memory - what i remember; /memory forget all - forget everything\n/remember <text> - remember this\n/clear - start the conversation fresh\n/web <query> - force a web search\n/music <track> - find it and send the best quality available (flac when possible)\n/stats - how much we have talked\n/about - who i am',
    zh: '我会这些：\n直接跟我聊天；在群里 @我 或回复我的消息。\n发图片或截图并提问。\n发 tiktok 链接，我帮你把视频下载发回来。\n\n/settings - 语言、记忆、表情回应\n/model - 当前使用的模型\n/memory - 我记得的事；/memory forget all - 全部忘记\n/remember <内容> - 记住这个\n/clear - 清空对话上下文\n/web <关键词> - 强制联网搜索\n/music <歌名> - 找到并发送最高音质（有 flac 就用 flac）\n/stats - 我们聊了多少\n/about - 我是谁',
  },
  about: {
    ru: `я ${NAME}. мультимодальная ai-компаньонка: текст, картинки, поиск, память. говорю по-русски, по-английски и по-китайски. какой модели я внутри - не рассказываю и не угадываю.`,
    en: `i'm ${NAME}. a multimodal ai companion: text, images, search, memory. i speak russian, english and chinese. i don't disclose or guess which model runs under the hood.`,
    zh: `我是 ${NAME}。一个多模态 AI 伙伴：文字、图片、搜索、记忆。会说俄语、英语和中文。底层模型我不透露，也不乱猜。`,
  },
  rate: { ru: 'эй, полегче, я не успеваю думать. подожди минутку.', en: 'hey, slow down, i cannot think that fast. give me a minute.', zh: '嘿，慢一点，我跟不上啦。等一分钟。' },
  limit: { ru: 'лимит токенов на сегодня исчерпан. возвращайся завтра.', en: 'token limit for today is used up. come back tomorrow.', zh: '今天的 token 额度用完了，明天再来吧。' },
  cleared: { ru: 'контекст очищен. с чего начнём?', en: 'context cleared. where do we start?', zh: '上下文已清空。从哪开始？' },
  denied: { ru: 'это не для тебя.', en: 'that is not for you.', zh: '这个不是给你的。' },
  saved: { ru: 'запомнила.', en: 'saved.', zh: '记住了。' },
  restart: { ru: 'перезапускаюсь...', en: 'restarting...', zh: '重启中...' },
  banned: { ru: 'заблокировала.', en: 'blocked.', zh: '已屏蔽。' },
  unbanned: { ru: 'разблокировала.', en: 'unblocked.', zh: '已解除屏蔽。' },
  downloading: { ru: 'качаю видео...', en: 'downloading the video...', zh: '正在下载视频...' },
  replying_to: { ru: 'отвечая на сообщение от', en: 'replying to a message from', zh: '回复的消息来自' },
  sources: { ru: 'источники', en: 'sources', zh: '来源' },
  no_results: { ru: 'ничего не нашла в интернете по этому запросу', en: 'found nothing on the web for this query', zh: '网上没找到相关内容' },
  image_default: { ru: 'что на этой картинке?', en: 'what is in this image?', zh: '这张图里有什么？' },
  group_greeting: {
    ru: `привет! я ${NAME}. позовите через @ или ответом на сообщение, и я подхвачу разговор.`,
    en: `hi! i'm ${NAME}. ping me with @ or reply to my message and i will join the conversation.`,
    zh: `大家好！我是 ${NAME}。@我 或回复我的消息，我就会加入对话。`,
  },
  errors: {
    ai: { ru: 'что-то я зависла и потеряла мысль. попробуй ещё раз?', en: 'i glitched and lost my train of thought. try again?', zh: '我卡住了，思路断了。再试一次？' },
    empty: { ru: '...я тут, просто не знала, что сказать.', en: '...i am here, just did not know what to say.', zh: '...我在，只是不知道说什么。' },
    vision: { ru: 'сейчас я не могу видеть картинки: зрение не подключено.', en: 'i cannot see images right now: vision is not available.', zh: '我现在看不了图片：视觉模型不可用。' },
    media: { ru: 'не смогла скачать и отправить это видео.', en: 'could not download or send that video.', zh: '视频下载或发送失败。' },
    too_big: { ru: 'видео слишком большое для telegram, попробуй другое.', en: 'the video is too large for telegram, try another one.', zh: '视频太大，Telegram 发不了，换一个试试。' },
    voice: { ru: 'голосовые я пока не разбираю, напиши текстом.', en: 'i cannot transcribe voice yet, write it in text.', zh: '我暂时听不了语音，打字告诉我吧。' },
    search: { ru: 'поиск сейчас не работает.', en: 'search is not working right now.', zh: '搜索暂时不可用。' },
    doc: { ru: 'такой файл я открыть не могу.', en: 'i cannot open that kind of file.', zh: '这种文件我打不开。' },
    music_too_big: { ru: 'трек больше лимита телеграма, не пролезет.', en: 'the track is larger than the telegram limit.', zh: '文件超过 Telegram 限制。' },
    music_fail: { ru: 'не смогла достать этот трек, попробуй другой.', en: 'could not get that track, try another one.', zh: '这首拿不到，换一首。' },
    music_preview: { ru: 'это только превью на 30 секунд: полной версии в бесплатных источниках нет.', en: 'only a 30 second preview exists there, no full version on free sources.', zh: '只有 30 秒预览，免费源没有完整版本。' },
    music_send: { ru: 'скачала, но отправить не смогла.', en: 'downloaded it but could not send it.', zh: '下载好了但发送失败。' },
  },
  music_usage: {
    ru: 'что искать? /music pink floyd time\nкачаю лучшее доступное: flac где он есть, иначе 320.',
    en: 'what should i look for? /music pink floyd time\ni fetch the best available: flac where it exists, otherwise 320.',
    zh: '要找什么歌？/music pink floyd time\n我会取能拿到的最好音质：有 flac 就 flac，否则 320。',
  },
  music_searching: { ru: 'ищу трек...', en: 'searching...', zh: '正在搜索...' },
  music_results: { ru: 'вот что нашла, жми номер:', en: 'found these, tap a number:', zh: '找到了这些，点数字选一个：' },
  music_none: { ru: 'ничего не нашла. попробуй "артист - название".', en: 'found nothing. try "artist - title".', zh: '没找到。试试「歌手 - 歌名」。' },
  music_stale: { ru: 'список устарел, повтори /music', en: 'list expired, run /music again', zh: '列表过期了，重新 /music' },
  music_fetching: { ru: 'качаю...', en: 'downloading...', zh: '下载中...' },
  memory: {
    header: { ru: 'вот что я помню о тебе:', en: 'here is what i remember about you:', zh: '我记得的关于你的事：' },
    empty: { ru: 'пока ничего не запомнила. расскажи что-нибудь о себе.', en: 'nothing memorised yet. tell me something about yourself.', zh: '还没记住什么。跟我讲讲你自己吧。' },
    forgotten: { ru: 'забыла.', en: 'forgotten.', zh: '忘了。' },
    forgotten_all: { ru: 'забыла всё о тебе. начнём заново?', en: 'forgot everything about you. start over?', zh: '关于你的全忘了。重新开始？' },
    off: { ru: 'долгосрочная память выключена.', en: 'long-term memory is off.', zh: '长期记忆已关闭。' },
    on: { ru: 'долгосрочная память включена.', en: 'long-term memory is on.', zh: '长期记忆已开启。' },
    usage: { ru: '/memory - список\n/memory forget <номер> - забыть одно\n/memory forget all - забыть всё\n/memory off|on - выключить/включить память', en: '/memory - list\n/memory forget <n> - forget one\n/memory forget all - forget everything\n/memory off|on - disable/enable memory', zh: '/memory - 列表\n/memory forget <编号> - 忘记一条\n/memory forget all - 全部忘记\n/memory off|on - 关闭/开启记忆' },
  },
  stats: {
    you: { ru: 'сообщений от тебя: {msgs}\nзапросов сегодня: {req}\nтокенов сегодня: {tok}\nтокенов всего: {total}', en: 'messages from you: {msgs}\nrequests today: {req}\ntokens today: {tok}\ntokens total: {total}', zh: '你的消息数：{msgs}\n今日请求：{req}\n今日 token：{tok}\n累计 token：{total}' },
    global: { ru: 'uptime: {uptime}\nram: {rss} MB\nпользователей: {users}, чатов: {chats}, сообщений: {msgs}\nзапросов сегодня: {req}, токенов сегодня: {tok}', en: 'uptime: {uptime}\nram: {rss} MB\nusers: {users}, chats: {chats}, messages: {msgs}\nrequests today: {req}, tokens today: {tok}', zh: '运行时间：{uptime}\n内存：{rss} MB\n用户：{users}，聊天：{chats}，消息：{msgs}\n今日请求：{req}，今日 token：{tok}' },
  },
  settings: {
    title: { ru: 'настройки', en: 'settings', zh: '设置' },
    lang: { ru: 'язык', en: 'language', zh: '语言' },
    auto: { ru: 'авто', en: 'auto', zh: '自动' },
    mem: { ru: 'память', en: 'memory', zh: '记忆' },
    react: { ru: 'реакции', en: 'reactions', zh: '表情回应' },
    prob: { ru: 'вероятность отвечать в группе', en: 'chance to reply in group', zh: '群里主动回复概率' },
    mention: { ru: 'только по упоминанию', en: 'mention only', zh: '仅被 @ 时回复' },
    on: { ru: 'вкл', en: 'on', zh: '开' },
    off: { ru: 'выкл', en: 'off', zh: '关' },
    close: { ru: 'закрыть', en: 'close', zh: '关闭' },
    saved: { ru: 'готово', en: 'done', zh: '好了' },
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
