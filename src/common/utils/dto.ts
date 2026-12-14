/**
 * Turn a lean Mongo document into an API object: `_id` becomes `id` and
 * `__v` is dropped. Nested ObjectIds serialize to strings via JSON.
 */
export function toDto<T extends { _id?: unknown }>(doc: T): Omit<T, '_id' | '__v'> & { id: string } {
  const { _id, __v: _v, ...rest } = doc as T & { __v?: unknown };
  return { id: String(_id), ...(rest as Omit<T, '_id' | '__v'>) };
}

export function toDtos<T extends { _id?: unknown }>(docs: T[]) {
  return docs.map((d) => toDto(d));
}
