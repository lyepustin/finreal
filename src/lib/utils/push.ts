const CATCH_ALL_PREFIXES = ['uncategorized', 'no idea'];

const MONTH_NAMES_ES = [
	'enero',
	'febrero',
	'marzo',
	'abril',
	'mayo',
	'junio',
	'julio',
	'agosto',
	'septiembre',
	'octubre',
	'noviembre',
	'diciembre'
];

export function isCatchAllCategoryName(name: string): boolean {
	const normalized = name.trim().toLowerCase();
	return CATCH_ALL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function currentMonthRangeMadrid(now = new Date()): {
	from: string;
	to: string;
	monthName: string;
} {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Europe/Madrid',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(now);

	const year = Number(parts.find((part) => part.type === 'year')?.value);
	const month = Number(parts.find((part) => part.type === 'month')?.value);
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const monthPadded = String(month).padStart(2, '0');

	return {
		from: `${year}-${monthPadded}-01`,
		to: `${year}-${monthPadded}-${String(lastDay).padStart(2, '0')}`,
		monthName: MONTH_NAMES_ES[month - 1]
	};
}

export function uncategorizedMonthUrl(categoryId: number, categoryName: string, now = new Date()): string {
	const range = currentMonthRangeMadrid(now);
	const params = new URLSearchParams();
	params.set('dateFrom', range.from);
	params.set('dateTo', range.to);
	params.append('categories[]', String(categoryId));
	params.set('categoriesNegative', 'false');
	params.set('category', String(categoryId));
	params.set('categoryName', categoryName);
	params.set('type', 'all');
	params.set('sort.column', 'amount');
	params.set('sort.direction', 'desc');
	params.set('page', '1');
	return `/transactions?${params.toString()}`;
}

export function uncategorizedSummaryBody(count: number, monthName: string): string {
	const noun = count === 1 ? 'movimiento' : 'movimientos';
	return `Tienes ${count} ${noun} sin categorizar en ${monthName}`;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
	const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
	const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
	const raw = atob(base64);
	const output = new Uint8Array(raw.length);
	for (let i = 0; i < raw.length; i += 1) {
		output[i] = raw.charCodeAt(i);
	}
	return output;
}
