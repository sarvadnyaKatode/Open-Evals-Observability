import { z } from "zod";
import { jsonObjectSchema, projectIdSchema, timestampInputSchema } from "./common.js";

export const organizationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  metadata: jsonObjectSchema.default({}),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type Organization = z.infer<typeof organizationSchema>;

export const userSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: z.string().nullable().optional(),
  password_hash: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  is_admin: z.boolean().default(false),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type User = z.infer<typeof userSchema>;

export const membershipRoleSchema = z.enum(["OWNER", "ADMIN", "MEMBER", "VIEWER"]);
export type MembershipRole = z.infer<typeof membershipRoleSchema>;

export const organizationMembershipSchema = z.object({
  id: z.string().min(1),
  org_id: z.string().min(1),
  user_id: z.string().min(1),
  role: membershipRoleSchema,
  created_at: timestampInputSchema.optional(),
});
export type OrganizationMembership = z.infer<typeof organizationMembershipSchema>;

export const projectSchema = z.object({
  id: projectIdSchema,
  org_id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  retention_days: z.number().int().positive().nullable().optional(),
  high_throughput: z.boolean().default(false),
  metadata: jsonObjectSchema.default({}),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
  deleted_at: timestampInputSchema.nullable().optional(),
});
export type Project = z.infer<typeof projectSchema>;

export const publicKeySchema = z
  .string()
  .regex(/^pk-rea-[a-zA-Z0-9_-]{8,}$/, "public_key must start with pk-rea-");

export const secretKeySchema = z
  .string()
  .regex(/^sk-rea-[a-zA-Z0-9_-]{12,}$/, "secret_key must start with sk-rea-");

export const apiKeyScopeSchema = z.enum(["ingest", "read", "eval", "admin"]);
export type ApiKeyScope = z.infer<typeof apiKeyScopeSchema>;

export const apiKeySchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  name: z.string().min(1).default("Default Key"),
  public_key: publicKeySchema,
  secret_key_sha256: z.string().regex(/^[0-9a-f]{64}$/, "secret_key_sha256 must be 64-char hex"),
  display_secret_key: z.string().min(1),
  scopes: z.array(z.string().min(1)).default(["ingest", "read", "eval"]),
  last_used_at: timestampInputSchema.nullable().optional(),
  expires_at: timestampInputSchema.nullable().optional(),
  revoked_at: timestampInputSchema.nullable().optional(),
  created_by_user_id: z.string().nullable().optional(),
  created_at: timestampInputSchema.optional(),
});
export type ApiKey = z.infer<typeof apiKeySchema>;

export const llmProviderSchema = z.enum([
  "openai",
  "anthropic",
  "ollama",
  "azure_openai",
  "google",
  "custom",
]);
export type LlmProvider = z.infer<typeof llmProviderSchema>;

export const llmConnectionSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  provider: llmProviderSchema,
  name: z.string().min(1),
  base_url: z.string().nullable().optional(),
  encrypted_api_key: z.string().nullable().optional(),
  display_api_key: z.string().nullable().optional(),
  default_models: z.array(z.string()).default([]),
  extra_headers_json: jsonObjectSchema.default({}),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type LlmConnection = z.infer<typeof llmConnectionSchema>;
