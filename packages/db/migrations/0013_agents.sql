ALTER TABLE "api_keys" ADD COLUMN "mcp_client" text;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "mcp_last_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "mcp_calls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "last_tool" text;