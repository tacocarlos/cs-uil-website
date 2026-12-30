CREATE TABLE "uil_act_as_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"actorId" text NOT NULL,
	"userId" text NOT NULL,
	"sessionId" text NOT NULL,
	"viewOnly" boolean NOT NULL,
	"startedAt" timestamp DEFAULT now() NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"endedAt" timestamp,
	CONSTRAINT "uil_act_as_log_sessionId_unique" UNIQUE("sessionId")
);
--> statement-breakpoint
ALTER TABLE "uil_act_as_log" ADD CONSTRAINT "act_as_log_actor_id_fk" FOREIGN KEY ("actorId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_act_as_log" ADD CONSTRAINT "act_as_log_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "act_as_log_started_idx" ON "uil_act_as_log" USING btree ("startedAt");