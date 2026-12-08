/** Parses raw Ayla datapoint payloads into an array of name/value properties. */
export function parseDatapointReport(data: unknown): Array<{ name: string; value: unknown }> {
  if (!data || typeof data !== 'object') {
    return [];
  }

  const result: Array<{ name: string; value: unknown }> = [];

  // Handle { properties: [{ property: { name, value } }] }
  if ('properties' in data && Array.isArray((data as { properties: unknown[] }).properties)) {
    for (const prop of (data as { properties: unknown[] }).properties) {
      if (prop && typeof prop === 'object' && 'property' in prop) {
        const inner = prop.property;
        if (inner && typeof inner === 'object' && 'name' in inner && 'value' in inner) {
          result.push({
            name: String(inner.name),
            value: inner.value,
          });
        }
      }
    }
    return result;
  }

  // Handle bare { property: { name, value } }
  if ('property' in data && data.property && typeof data.property === 'object') {
    const inner = (data as { property: Record<string, unknown> }).property;
    if ('name' in inner && 'value' in inner) {
      result.push({
        name: String(inner.name),
        value: inner.value,
      });
    }
    return result;
  }

  // The device pushes a flat { name, value } per property over the LAN session.
  if ('name' in data && 'value' in data) {
    const flat = data as { name: unknown; value: unknown };
    result.push({
      name: String(flat.name),
      value: flat.value,
    });
    return result;
  }

  return [];
}
