CREATE TABLE "uil_collab_submission" (
	"id" text PRIMARY KEY NOT NULL,
	"roomId" text NOT NULL,
	"problemId" integer NOT NULL,
	"submittedById" text NOT NULL,
	"languageId" text NOT NULL,
	"accepted" boolean NOT NULL,
	"status" jsonb NOT NULL,
	"compileOutput" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNLOGGED TABLE "uil_run_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"result" jsonb NOT NULL,
	"expiresAt" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "uil_submission" ADD COLUMN "collabSubmissionId" text;--> statement-breakpoint
ALTER TABLE "uil_submission" ADD COLUMN "submittedById" text;--> statement-breakpoint
ALTER TABLE "uil_collab_submission" ADD CONSTRAINT "collab_submission_room_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."uil_collab_room"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_collab_submission" ADD CONSTRAINT "collab_submission_submitted_by_fk" FOREIGN KEY ("submittedById") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collab_submission_room_idx" ON "uil_collab_submission" USING btree ("roomId","createdAt");--> statement-breakpoint
CREATE INDEX "run_cache_expires_at_idx" ON "uil_run_cache" USING btree ("expiresAt");--> statement-breakpoint
ALTER TABLE "uil_submission" ADD CONSTRAINT "submission_collab_submission_id_fk" FOREIGN KEY ("collabSubmissionId") REFERENCES "public"."uil_collab_submission"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_submission" ADD CONSTRAINT "submission_submitted_by_id_fk" FOREIGN KEY ("submittedById") REFERENCES "public"."uil_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "submission_collab_submission_idx" ON "uil_submission" USING btree ("collabSubmissionId");