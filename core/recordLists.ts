// These collections are JSON in SQLite and arrays in the desktop API.
export type RecordList = 'tags' | 'subtasks' | 'links' | 'custom_fields' | 'remind_days' | 'notify_lead_days';

export function checkRecordList(field: RecordList, value: unknown): asserts value is unknown[] {
  if (!Array.isArray(value) || !value.every(item => {
    switch (field) {
      case 'tags': return typeof item === 'string';
      case 'subtasks': return item && typeof item.id === 'string' && typeof item.title === 'string' &&
        [true, false, 0, 1].includes(item.completed);
      case 'links': return item && typeof item.label === 'string' && typeof item.url === 'string';
      case 'custom_fields': return item && typeof item.key === 'string' && typeof item.value === 'string';
      default: return Number.isInteger(item) && item >= 0 && item <= 366;
    }
  })) throw new Error(`列表格式无效（${field}）`);
}

export function encodeRecordList(field: RecordList, value: unknown) {
  const list = value ?? [];
  checkRecordList(field, list);
  return JSON.stringify(list);
}
