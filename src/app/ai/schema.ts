/**
 * A small subset of JSON Schema, used twice: sent to Ollama as `format` so the model can only
 * produce this shape (constrained decoding), and checked again here, because a schema-shaped answer
 * can still be wrong and a model or server can ignore `format`.
 */
export type Schema =
  | { type: 'string'; enum?: readonly string[]; maxLength?: number }
  | { type: 'integer'; minimum?: number; maximum?: number }
  | { type: 'boolean' }
  | { type: 'array'; items: Schema; minItems?: number; maxItems?: number }
  | { type: 'object'; properties: Record<string, Schema>; required: readonly string[] };

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

/** Checks `value` against `schema`. Unknown object keys are dropped, strings are trimmed. */
export function validate<T>(schema: Schema, value: unknown): Validation<T> {
  try {
    return { ok: true, value: check(schema, value, '$') as T };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Parses model output as JSON, then validates it. */
export function parseAndValidate<T>(schema: Schema, text: string): Validation<T> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'the answer was not JSON' };
  }
  return validate<T>(schema, data);
}

function check(schema: Schema, value: unknown, path: string): unknown {
  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') throw new Error(`${path} should be text`);
      const text = value.trim();
      if (schema.enum && !schema.enum.includes(text)) {
        throw new Error(`${path} should be one of ${schema.enum.join(', ')}`);
      }
      return schema.maxLength ? text.slice(0, schema.maxLength) : text;
    }
    case 'integer': {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        throw new Error(`${path} should be a whole number`);
      }
      if (schema.minimum !== undefined && value < schema.minimum)
        throw new Error(`${path} is too small`);
      if (schema.maximum !== undefined && value > schema.maximum)
        throw new Error(`${path} is too large`);
      return value;
    }
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`${path} should be true or false`);
      return value;
    case 'array': {
      if (!Array.isArray(value)) throw new Error(`${path} should be a list`);
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        throw new Error(`${path} has fewer than ${schema.minItems} items`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        throw new Error(`${path} has more than ${schema.maxItems} items`);
      }
      return value.map((item, i) => check(schema.items, item, `${path}[${i}]`));
    }
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error(`${path} should be an object`);
      }
      const input = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of schema.required) {
        if (!(key in input)) throw new Error(`${path}.${key} is missing`);
      }
      for (const [key, sub] of Object.entries(schema.properties)) {
        if (key in input) out[key] = check(sub, input[key], `${path}.${key}`);
      }
      return out;
    }
  }
}

/**
 * The schema in the form Ollama's `format` expects (plain JSON Schema). Limits are included: Ollama
 * turns the schema into a grammar, so the model cannot even produce a list that is too long.
 */
export function toJsonSchema(schema: Schema): object {
  switch (schema.type) {
    case 'string':
      return {
        type: 'string',
        ...(schema.enum ? { enum: schema.enum } : {}),
        ...(schema.maxLength ? { maxLength: schema.maxLength } : {}),
      };
    case 'integer':
      return {
        type: 'integer',
        ...(schema.minimum !== undefined ? { minimum: schema.minimum } : {}),
        ...(schema.maximum !== undefined ? { maximum: schema.maximum } : {}),
      };
    case 'boolean':
      return { type: 'boolean' };
    case 'array':
      return {
        type: 'array',
        items: toJsonSchema(schema.items),
        ...(schema.minItems !== undefined ? { minItems: schema.minItems } : {}),
        ...(schema.maxItems !== undefined ? { maxItems: schema.maxItems } : {}),
      };
    case 'object':
      return {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(schema.properties).map(([k, v]) => [k, toJsonSchema(v)]),
        ),
        required: schema.required,
      };
  }
}
