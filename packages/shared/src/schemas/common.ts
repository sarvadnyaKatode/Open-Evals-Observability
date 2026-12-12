import { z } from "zod";

export const SEED_ORG_ID = "org_seed_default";
export const SEED_USER_ID = "usr_seed_admin";
export const SEED_PROJECT_ID = "proj_seed_default";
export const SEED_DATASET_ID = "dataset_support_rag_v1";
export const SEED_PUBLIC_KEY = "pk-rea-seed00000000000000000001";
export const SEED_SECRET_KEY = "sk-rea-seed0000000000000000000000000001";

export const projectIdSchema = z.string().min(1);
export type ProjectId = z.infer<typeof projectIdSchema>;

export const orgIdSchema = z.string().min(1);
export type OrgId = z.infer<typeof orgIdSchema>;

export const isoDateTimeSchema = z.string().datetime({ offset: true });
export type IsoDateTime = z.infer<typeof isoDateTimeSchema>;

export const timestampInputSchema = z.union([isoDateTimeSchema, z.date()]);

/**
 * Decimal string with optional sign and up to 12 fractional digits,
 * matching ClickHouse Decimal64(12) and PostgreSQL NUMERIC(18, 12).
 */
export const decimalStringSchema = z
  .union([
    z.string().regex(/^-?\d+(?:\.\d{1,12})?$/, "Invalid decimal(12) string"),
    z.number().finite(),
  ])
  .transform((val) => (typeof val === "number" ? val.toFixed(12) : val));

export const traceIdSchema = z
  .string()
  .regex(/^[0-9a-f]{32}$/, "trace_id must be 32 lowercase hex characters");

export const spanIdSchema = z
  .string()
  .regex(/^[0-9a-f]{16}$/, "span_id must be 16 lowercase hex characters");

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

export const jsonObjectSchema = z.record(z.string(), jsonValueSchema);
export type JsonObject = z.infer<typeof jsonObjectSchema>;
