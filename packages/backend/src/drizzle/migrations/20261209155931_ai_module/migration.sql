CREATE TYPE "llm_prompt_type" AS ENUM('SUPPORT_SYSTEM', 'SUPPORT_FIRST_CHAT', 'SUPPORT_QUERY_TRANSLATION');--> statement-breakpoint
CREATE TYPE "llm_text_feature" AS ENUM('PROMPT_TEST', 'SUPPORT_CHAT', 'SUPPORT_QUERY_TRANSLATION', 'SUPPORT_EMBEDDING');--> statement-breakpoint
CREATE TYPE "llm_text_usage_status" AS ENUM('completed', 'aborted', 'failed');--> statement-breakpoint
CREATE TABLE "llm_system_prompts" (
	"id" bigserial PRIMARY KEY,
	"type" "llm_prompt_type" NOT NULL UNIQUE,
	"topic" varchar(100),
	"content" text NOT NULL,
	"model" varchar(100),
	"temperature" real,
	"max_tokens" integer,
	"revision" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_text_usage" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint,
	"llm_system_prompt_id" bigint,
	"model" varchar(100) NOT NULL,
	"feature" "llm_text_feature" NOT NULL,
	"final_prompt" text DEFAULT '' NOT NULL,
	"prompt_sha256" varchar(64),
	"prompt_chars" integer,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"total_tokens" integer,
	"status" "llm_text_usage_status" DEFAULT 'completed'::"llm_text_usage_status" NOT NULL,
	"tokens_estimated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "llm_text_usage_user_id_fkey" ON "llm_text_usage" ("user_id");--> statement-breakpoint
CREATE INDEX "llm_text_usage_prompt_id_idx" ON "llm_text_usage" ("llm_system_prompt_id");--> statement-breakpoint
CREATE INDEX "llm_text_usage_created_at_idx" ON "llm_text_usage" ("created_at");--> statement-breakpoint
CREATE INDEX "llm_text_usage_prompt_text_created_at_idx" ON "llm_text_usage" ("created_at","id") WHERE "final_prompt" <> '';--> statement-breakpoint
ALTER TABLE "llm_text_usage" ADD CONSTRAINT "llm_text_usage_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "llm_text_usage" ADD CONSTRAINT "llm_text_usage_llm_system_prompt_id_llm_system_prompts_id_fkey" FOREIGN KEY ("llm_system_prompt_id") REFERENCES "llm_system_prompts"("id") ON DELETE SET NULL;