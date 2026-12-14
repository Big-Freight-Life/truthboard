type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void ? I : never;

/**
 * (SC1) Merge each domain's tables into one map for `defineSchema`, refusing a table name that two domains define: with
 * a plain object spread the later definition would silently win, so a domain could replace a protected table.
 */
export function composeTables<D extends Record<string, Record<string, unknown>>>(domains: D): UnionToIntersection<D[keyof D]> {
  const tables: Record<string, unknown> = {};
  const owner: Record<string, string> = {};
  for (const [domain, defined] of Object.entries(domains)) {
    for (const [name, table] of Object.entries(defined)) {
      if (Object.prototype.hasOwnProperty.call(tables, name)) throw new Error(`table "${name}" is defined by both ${owner[name]} and ${domain}`);
      tables[name] = table;
      owner[name] = domain;
    }
  }
  return tables as UnionToIntersection<D[keyof D]>;
}
