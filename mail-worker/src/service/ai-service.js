import emailUtils from '../utils/email-utils';
import { settingConst } from '../const/entity-const';


// 按段落/句子切块，控制单块长度，避免单次生成被截断
function splitForTranslate(text, maxLen = 2000) {
	const blocks = text.split(/\n{1,}/).map(item => item.trim()).filter(Boolean);
	const chunks = [];
	let current = '';

	const flush = () => {
		if (current.trim()) {
			chunks.push(current.trim());
			current = '';
		}
	};

	for (const block of blocks) {
		if (block.length > maxLen) {
			flush();
			splitLongBlock(block, maxLen).forEach(piece => chunks.push(piece));
			continue;
		}
		if (current.length + block.length + 1 > maxLen) {
			flush();
		}
		current += (current ? '\n' : '') + block;
	}
	flush();
	return chunks;
}

function splitLongBlock(block, maxLen) {
	const sentences = block.match(/[^.!?。！？\n]+[.!?。！？]*/g) || [block];
	const out = [];
	let current = '';

	for (const sentence of sentences) {
		if (sentence.length > maxLen) {
			if (current.trim()) {
				out.push(current.trim());
				current = '';
			}
			for (let i = 0; i < sentence.length; i += maxLen) {
				out.push(sentence.slice(i, i + maxLen));
			}
			continue;
		}
		if (current.length + sentence.length > maxLen) {
			out.push(current.trim());
			current = '';
		}
		current += sentence;
	}
	if (current.trim()) {
		out.push(current.trim());
	}
	return out;
}

const aiService = {
	async extractCode(c, email, options = {}) {
		if (!this.shouldExtractCode(options.aiCode, options.aiCodeFilter, email)) {
			return '';
		}

		const ai = c.env.ai;

		try {
			const subject = email.subject || '';
			const text = emailUtils.formatText(email.text || '');
			const htmlText = emailUtils.htmlToText(email.html || '');
			const body = (htmlText || text).slice(0, 6000);

			if (!subject && !body) {
				return '';
			}

			const result = await ai.run(c.env.ai_model || '@cf/meta/llama-3.1-8b-instruct-fast', {
				messages: [
					{
						role: 'system',
						content: 'You extract verification codes from emails. Return only JSON like {"code":"12345678"} or {"code":""}. The code must be 8 characters or fewer and must not contain spaces. If the code is longer than 8 characters or contains spaces, return {"code":""}. Do not explain.'
					},
					{
						role: 'user',
						content: `Subject: ${subject}\n\n${body}`
					}
				],
				temperature: 0,
				max_tokens: 32
			});

			const content = typeof result === 'string' ? result : result?.response || '';
			const json = typeof content === 'string' ? JSON.parse(content) : content;
			if (typeof json.code !== 'string') {
				return '';
			}

			if (json.code.length > 8 || /\s/.test(json.code)) {
				return '';
			}

			return json.code;
		} catch (e) {
			console.error('验证码提取失败: ', e);
			return '';
		}
	},

	shouldExtractCode(aiCode, aiCodeFilterStr, email) {
		if (aiCode !== settingConst.aiCode.OPEN) {
			return false;
		}

		const filterList = aiCodeFilterStr ? aiCodeFilterStr.split(',').map(item => item.trim().toLowerCase()).filter(Boolean) : [];

		if (filterList.length === 0) {
			return true;
		}

		const fromEmail = (email.from?.address || '').trim().toLowerCase();
		const fromDomain = emailUtils.getDomain(fromEmail).toLowerCase();

		return filterList.some(item => item === fromEmail || item === fromDomain);
	},

	// 将邮件正文翻译为简体中文，原文过长时截断，避免超出模型上下文
	async translate(c, text) {
		const raw = String(text || '').replace(/\r\n/g, '\n').trim().slice(0, 40000);
		if (!raw) {
			return '';
		}

		const chunks = splitForTranslate(raw);
		if (!chunks.length) {
			return '';
		}

		const ai = c.env.ai;
		const model = c.env.ai_model || '@cf/meta/llama-3.1-8b-instruct-fast';
		const parts = new Array(chunks.length);
		const CONCURRENCY = 4;

		for (let i = 0; i < chunks.length; i += CONCURRENCY) {
			const batch = chunks.slice(i, i + CONCURRENCY);
			await Promise.all(batch.map(async (chunk, offset) => {
				const index = i + offset;
				try {
					const result = await ai.run(model, {
						messages: [
							{
								role: 'system',
								content: 'You are a professional translator. Translate the given email fragment into Simplified Chinese. This may be one part of a longer email, so do not add any opening, closing, summary or explanation. Keep line breaks, names, brand names, numbers and code unchanged. Every hyperlink must stay in Markdown form [anchor text](url): translate the anchor text but never change the URL, and never drop a link. Output only the translation.'
							},
							{
								role: 'user',
								content: chunk
							}
						],
						temperature: 0,
						max_tokens: 2600
					});
					const out = typeof result === 'string' ? result : result?.response || '';
					parts[index] = String(out).trim() || chunk;
				} catch (e) {
					parts[index] = chunk;
				}
			}));
		}

		return parts.filter(Boolean).join('\n\n');
	}
};

export default aiService;
