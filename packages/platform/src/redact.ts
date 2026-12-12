export function redact(value: string) {
  return value
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_)[\w-]+|\b[\w-]{75}AZDO[\w-]+|\beyJ[\w.-]+\.[\w.-]+/gi, '[redacted]')
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1[redacted]@')
    .replace(/\b(bearer|basic)\s+[\w.\-+/=]{8,}/gi, '$1=[redacted]')
    .replace(
      /\b(password|secret|(?:access[_-]?)?token|api[_-]?key|sig|pat)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s&"']+)/gi,
      '$1=[redacted]',
    )
    .replace(/\bsk-[\w-]{12,}/g, '[redacted]')
    .replace(/\b(?:cookie|set-cookie|authorization):[^\r\n]*/gi, '[redacted]')
}
