CREATE TABLE "jobs" (
	"id" bigserial PRIMARY KEY,
	"name" varchar(100) NOT NULL,
	"payload" jsonb,
	"sensitive" boolean DEFAULT false NOT NULL,
	"payload_key_id" varchar(16),
	"status" varchar(16) NOT NULL,
	"claim_token" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer NOT NULL,
	"timeout_ms" integer NOT NULL,
	"run_at" timestamp(6) NOT NULL,
	"locked_until" timestamp(6),
	"last_error" varchar(1000),
	"dedupe_key" varchar(200),
	"created_at" timestamp(6) NOT NULL,
	"finished_at" timestamp(6),
	CONSTRAINT "jobs_status_check" CHECK ("status" IN ('pending', 'running', 'done', 'dead')),
	CONSTRAINT "jobs_attempts_check" CHECK ("attempts" >= 0 AND "attempts" <= "max_attempts"),
	CONSTRAINT "jobs_max_attempts_check" CHECK ("max_attempts" >= 1),
	CONSTRAINT "jobs_timeout_ms_check" CHECK ("timeout_ms" > 0),
	CONSTRAINT "jobs_running_claim_check" CHECK (("status" = 'running') = ("claim_token" IS NOT NULL AND "locked_until" IS NOT NULL)),
	CONSTRAINT "jobs_payload_key_check" CHECK ("payload_key_id" IS NULL OR ("sensitive" AND "payload" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "jobs_pending_run_at_idx" ON "jobs" ("run_at") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "jobs_running_locked_until_idx" ON "jobs" ("locked_until") WHERE "status" = 'running';--> statement-breakpoint
CREATE INDEX "jobs_finished_at_idx" ON "jobs" ("finished_at") WHERE "status" IN ('done', 'dead');--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_name_dedupe_key_open_idx" ON "jobs" ("name","dedupe_key") WHERE "dedupe_key" IS NOT NULL AND "status" IN ('pending', 'running');