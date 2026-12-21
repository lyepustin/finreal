export function safeRedirectPath(value: string | null | undefined): string {
	if (!value) return '/';
	if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/auth')) {
		return '/';
	}
	return value;
}
