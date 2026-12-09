export class EditionError extends Error {
  constructor(location, description) {
    super(location + ' — ' + description);
    this.name = 'EditionError';
    this.location = location;
  }
}

export function record(value, location) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new EditionError(location, '需要一个对象');
  }
  return value;
}

export function fields(value, allowed, location) {
  record(value, location);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new EditionError(location + '.' + key, '没有登记这一字段');
    }
  }
}

export function line(value, location, limit = 200) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > limit) {
    throw new EditionError(location, '文字为空或超过 ' + limit + ' 字符');
  }
  if (/[\u0000-\u001f]/.test(value)) {
    throw new EditionError(location, '需要单行文字');
  }
  return value.trim();
}

export function keyOf(value, location) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(value)) {
    throw new EditionError(location, '标识需要小写拉丁字母开头');
  }
  return value;
}

export function sequence(value, location, {min = 1, max = 256} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new EditionError(location, '条数须在 ' + min + ' 至 ' + max + ' 之间');
  }
  return value;
}

export function oneOf(value, choices, location) {
  if (!choices.includes(value)) {
    throw new EditionError(location, '可选项为 ' + choices.join('、'));
  }
  return value;
}

export function unique(items, identity, location) {
  const seen = new Set();
  for (const item of items) {
    const key = identity(item);
    if (seen.has(key)) {
      throw new EditionError(location, '重复登记 ' + key);
    }
    seen.add(key);
  }
  return items;
}

export function integer(value, low, high, location) {
  if (!Number.isInteger(value) || value < low || value > high) {
    throw new EditionError(location, '整数必须在 ' + low + ' 至 ' + high + ' 之间');
  }
  return value;
}

export function cssFile(value, location) {
  const path = line(value, location);
  const parts = path.split('/');
  if (!parts.every(part => /^[a-z0-9][a-z0-9._-]*$/.test(part)) || !path.endsWith('.css')) {
    throw new EditionError(location, '需要版次目录内的 CSS 文件名');
  }
  return path;
}
