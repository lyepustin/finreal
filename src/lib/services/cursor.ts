import { Agent, CursorAgentError } from '@cursor/sdk';
import { env } from '$env/dynamic/private';
import type { Category } from '$lib/types';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Predicts category/subcategory for a transaction via Cursor Agent (text-only).
 */
export async function predictTransactionCategory(
	description: string,
	categories: Category[]
): Promise<{ categoryId: number; subcategoryId: number | null }> {
	const apiKey = env.CURSOR_API_KEY?.trim();
	if (!apiKey) {
		throw new Error('CURSOR_API_KEY is not configured');
	}

	if (!categories.length) {
		throw new Error('No categories available to predict against');
	}

	const formattedCategories = categories.map((cat) => ({
		id: cat.id,
		name: cat.name,
		subcategories:
			cat.subcategories?.map((sub) => ({
				id: sub.id,
				name: sub.name
			})) || []
	}));

	const categoryList = formattedCategories
		.map((cat) => {
			const subcatList =
				cat.subcategories.length > 0
					? `\n    Subcategories:\n${cat.subcategories.map((sub) => `      - ${sub.name} (id: ${sub.id})`).join('\n')}`
					: '';
			return `- ${cat.name} (id: ${cat.id})${subcatList}`;
		})
		.join('\n');

	const prompt = `Classify this financial transaction. Choose exactly one category and optionally one subcategory from the list.

Rules:
1. Always respond with a valid category ID from the list
2. Only use subcategory IDs that belong to the chosen category
3. If no appropriate subcategory exists, return null for subcategoryId
4. Respond only with the JSON object, no explanation and no markdown

Transaction description: "${description}"

Available Categories:
${categoryList}

Respond with only a JSON object in this format:
{
  "categoryId": number,
  "subcategoryId": number or null
}`;

	const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'finreal-cursor-'));

	try {
		const result = await Agent.prompt(prompt, {
			apiKey,
			model: { id: 'composer-2.5' },
			local: { cwd, settingSources: [] },
			tools: []
		});

		if (result.status !== 'finished') {
			console.error('Cursor agent run failed:', result.status, result.error);
			throw new Error('Failed to predict category');
		}

		const content = result.result?.trim();
		if (!content) {
			throw new Error('No prediction received from AI');
		}

		const jsonText = extractJsonObject(content);
		const parsedResponse = JSON.parse(jsonText) as {
			categoryId: unknown;
			subcategoryId: unknown;
		};

		const categoryId = parseId(parsedResponse.categoryId);
		if (categoryId === null) {
			throw new Error('Invalid categoryId in AI response');
		}

		const subcategoryId =
			parsedResponse.subcategoryId === null ||
			parsedResponse.subcategoryId === undefined ||
			parsedResponse.subcategoryId === ''
				? null
				: parseId(parsedResponse.subcategoryId);

		if (parsedResponse.subcategoryId != null && parsedResponse.subcategoryId !== '' && subcategoryId === null) {
			throw new Error('Invalid subcategoryId in AI response');
		}

		const category = categories.find((c) => c.id === categoryId);
		if (!category) {
			throw new Error('Selected category ID does not exist');
		}

		if (subcategoryId !== null) {
			const subcategory = category.subcategories?.find((s) => s.id === subcategoryId);
			if (!subcategory) {
				throw new Error('Selected subcategory ID does not belong to the selected category');
			}
		}

		return { categoryId, subcategoryId };
	} catch (error) {
		if (error instanceof CursorAgentError) {
			console.error('Cursor agent startup failed:', error.message, {
				retryable: error.isRetryable
			});
			throw new Error('Failed to predict category');
		}
		console.error('Error predicting transaction category:', error);
		throw error;
	} finally {
		await fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
	}
}

function parseId(value: unknown): number | null {
	if (typeof value === 'number' && Number.isInteger(value)) {
		return value;
	}
	if (typeof value === 'string' && value.trim() !== '') {
		const parsed = Number(value);
		if (Number.isInteger(parsed)) {
			return parsed;
		}
	}
	return null;
}

function extractJsonObject(text: string): string {
	const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
	if (fenced?.[1]) {
		return fenced[1].trim();
	}

	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start !== -1 && end !== -1 && end > start) {
		return text.slice(start, end + 1);
	}

	return text;
}
