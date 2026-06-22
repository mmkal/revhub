export function getRequestOrigin(headerList: Headers): string {
  const forwardedHost = firstForwardedValue(headerList.get('x-forwarded-host'));
  const host = forwardedHost || headerList.get('host');
  const envOrigin = process.env.APP_BASE_URL;
  if (!host) {
    return envOrigin || 'http://localhost:5173';
  }

  const forwardedProto = firstForwardedValue(
    headerList.get('x-forwarded-proto'),
  );
  const proto =
    forwardedProto ||
    (host.startsWith('localhost') || host.startsWith('127.0.0.1')
      ? 'http'
      : 'https');
  return `${proto}://${host}`;
}

function firstForwardedValue(value: string | null): string {
  if (!value) return '';
  const first = value.split(',')[0];
  return first ? first.trim() : '';
}
