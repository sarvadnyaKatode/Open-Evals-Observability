import { z } from "zod";
import { decimalStringSchema, projectIdSchema, timestampInputSchema } from "./common.js";

export const modelPricingUnitSchema = z.enum(["TOKENS", "CHARACTERS", "SECONDS", "REQUESTS"]);
export type ModelPricingUnit = z.infer<typeof modelPricingUnitSchema>;

export const modelPricingSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema.nullable().optional(),
  model_name: z.string().min(1),
  match_pattern: z.string().min(1),
  provider: z.string().nullable().optional(),
  unit: modelPricingUnitSchema.default("TOKENS"),
  input_cost_per_token: decimalStringSchema.default("0.000000000000"),
  output_cost_per_token: decimalStringSchema.default("0.000000000000"),
  cache_read_cost_per_token: decimalStringSchema.default("0.000000000000"),
  cache_write_cost_per_token: decimalStringSchema.default("0.000000000000"),
  priority: z.number().int().default(100),
  effective_from: timestampInputSchema.optional(),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type ModelPricing = z.infer<typeof modelPricingSchema>;
