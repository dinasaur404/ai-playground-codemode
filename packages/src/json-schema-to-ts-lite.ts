/**
 * Lightweight JSON Schema to TypeScript converter that works in Cloudflare Workers.
 * This is a simplified version that doesn't depend on Node.js modules.
 */

type JSONSchema = {
  type?: string | string[];
  properties?: Record<string, JSONSchema>;
  items?: JSONSchema | JSONSchema[];
  required?: string[];
  enum?: unknown[];
  const?: unknown;
  oneOf?: JSONSchema[];
  anyOf?: JSONSchema[];
  allOf?: JSONSchema[];
  $ref?: string;
  additionalProperties?: boolean | JSONSchema;
  description?: string;
  default?: unknown;
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  [key: string]: unknown;
};

function toPascalCase(str: string): string {
  return str
    .replace(/[-_]([a-z])/g, (_, letter) => letter.toUpperCase())
    .replace(/^[a-z]/, (letter) => letter.toUpperCase());
}

function indent(str: string, spaces: number = 2): string {
  const pad = " ".repeat(spaces);
  return str
    .split("\n")
    .map((line) => (line.trim() ? pad + line : line))
    .join("\n");
}

function jsonSchemaToTsType(
  schema: JSONSchema,
  name?: string,
  definitions?: Record<string, JSONSchema>
): string {
  if (!schema || typeof schema !== "object") {
    return "unknown";
  }

  // Handle $ref
  if (schema.$ref) {
    const refName = schema.$ref.replace(/^#\/definitions\//, "");
    return toPascalCase(refName);
  }

  // Handle const
  if (schema.const !== undefined) {
    return JSON.stringify(schema.const);
  }

  // Handle enum
  if (schema.enum) {
    return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  }

  // Handle oneOf/anyOf
  if (schema.oneOf) {
    return schema.oneOf
      .map((s) => jsonSchemaToTsType(s, undefined, definitions))
      .join(" | ");
  }
  if (schema.anyOf) {
    return schema.anyOf
      .map((s) => jsonSchemaToTsType(s, undefined, definitions))
      .join(" | ");
  }

  // Handle allOf (intersection)
  if (schema.allOf) {
    return schema.allOf
      .map((s) => `(${jsonSchemaToTsType(s, undefined, definitions)})`)
      .join(" & ");
  }

  // Handle type
  const type = schema.type;

  if (Array.isArray(type)) {
    // Union of types
    return type
      .map((t) =>
        jsonSchemaToTsType({ ...schema, type: t }, undefined, definitions)
      )
      .join(" | ");
  }

  switch (type) {
    case "string":
      return "string";
    case "number":
    case "integer":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      if (schema.items) {
        if (Array.isArray(schema.items)) {
          // Tuple
          const tupleTypes = schema.items
            .map((item) => jsonSchemaToTsType(item, undefined, definitions))
            .join(", ");
          return `[${tupleTypes}]`;
        }
        return `${jsonSchemaToTsType(schema.items, undefined, definitions)}[]`;
      }
      return "unknown[]";
    case "object":
      return generateObjectType(schema, definitions);
    default:
      // No type specified, try to infer
      if (schema.properties) {
        return generateObjectType(schema, definitions);
      }
      return "unknown";
  }
}

function generateObjectType(
  schema: JSONSchema,
  definitions?: Record<string, JSONSchema>
): string {
  const properties = schema.properties || {};
  const required = new Set(schema.required || []);

  if (Object.keys(properties).length === 0) {
    if (schema.additionalProperties === false) {
      return "Record<string, never>";
    }
    if (
      schema.additionalProperties &&
      typeof schema.additionalProperties === "object"
    ) {
      return `Record<string, ${jsonSchemaToTsType(schema.additionalProperties, undefined, definitions)}>`;
    }
    return "Record<string, unknown>";
  }

  const props = Object.entries(properties).map(([key, propSchema]) => {
    const isRequired = required.has(key);
    const propType = jsonSchemaToTsType(propSchema, undefined, definitions);
    const optionalMark = isRequired ? "" : "?";
    const comment = propSchema.description
      ? `/** ${propSchema.description} */\n`
      : "";
    // Escape key if needed
    const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)
      ? key
      : JSON.stringify(key);
    return `${comment}${safeKey}${optionalMark}: ${propType}`;
  });

  return `{\n${indent(props.join(";\n"))};\n}`;
}

/**
 * Compile a JSON Schema to a TypeScript interface definition.
 */
export function compileJsonSchemaToTs(
  schema: JSONSchema,
  name: string,
  _options?: { format?: boolean; bannerComment?: string }
): string {
  const typeName = toPascalCase(name);
  const typeBody = jsonSchemaToTsType(schema, name);

  // If it's already an object type with braces, use interface
  if (typeBody.startsWith("{")) {
    return `interface ${typeName} ${typeBody}`;
  }

  // Otherwise use type alias
  return `type ${typeName} = ${typeBody};`;
}

/**
 * Convert a Zod schema's JSON representation to TypeScript.
 * This works with Zod schemas that have been converted to JSON Schema format.
 */
export function zodSchemaToTs(
  zodSchema: { _def?: { typeName?: string }; jsonSchema?: JSONSchema },
  name: string
): string {
  // If the Zod schema has a jsonSchema property (from zod-to-json-schema), use that
  if (zodSchema.jsonSchema) {
    return compileJsonSchemaToTs(zodSchema.jsonSchema, name);
  }

  // Fallback for basic Zod types based on _def.typeName
  const typeName = zodSchema._def?.typeName;

  switch (typeName) {
    case "ZodString":
      return `type ${toPascalCase(name)} = string;`;
    case "ZodNumber":
      return `type ${toPascalCase(name)} = number;`;
    case "ZodBoolean":
      return `type ${toPascalCase(name)} = boolean;`;
    case "ZodNull":
      return `type ${toPascalCase(name)} = null;`;
    case "ZodUndefined":
      return `type ${toPascalCase(name)} = undefined;`;
    case "ZodAny":
      return `type ${toPascalCase(name)} = any;`;
    case "ZodUnknown":
      return `type ${toPascalCase(name)} = unknown;`;
    case "ZodVoid":
      return `type ${toPascalCase(name)} = void;`;
    case "ZodNever":
      return `type ${toPascalCase(name)} = never;`;
    default:
      // For complex types, fall back to any
      return `interface ${toPascalCase(name)} { [key: string]: any }`;
  }
}
