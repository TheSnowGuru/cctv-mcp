const URL_CRED_PATTERN = /(\brtsps?:\/\/|https?:\/\/)[^@\s]*:[^@\s]*@/gi;
const PASSWORD_FIELD_PATTERN = /(\bpassword\s*=\s*)[^\s&"'<>]+/gi;
const PASSWORD_FIELD_PATTERN2 = /("(?:password|Password)"\s*:\s*")[^"]+"/gi;

export function redactCredentials(input: string, extraSecrets: string[] = []): string {
  let result = input
    .replace(URL_CRED_PATTERN, '$1[REDACTED]@')
    .replace(PASSWORD_FIELD_PATTERN, '$1[REDACTED]')
    .replace(PASSWORD_FIELD_PATTERN2, '$1[REDACTED]"');

  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) {
      result = result.split(secret).join('[REDACTED]');
    }
  }
  return result;
}

export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      parsed.username = '[REDACTED]';
      parsed.password = '[REDACTED]';
      return parsed.toString();
    }
    return url;
  } catch {
    return redactCredentials(url);
  }
}
