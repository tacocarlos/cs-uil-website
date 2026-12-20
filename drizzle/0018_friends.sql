CREATE TABLE "uil_friendship" (
	"id" text PRIMARY KEY NOT NULL,
	"requesterId" text NOT NULL,
	"addresseeId" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requestedAt" timestamp DEFAULT now() NOT NULL,
	"respondedAt" timestamp,
	CONSTRAINT "friendship_not_self" CHECK ("uil_friendship"."requesterId" <> "uil_friendship"."addresseeId")
);
--> statement-breakpoint
ALTER TABLE "uil_friendship" ADD CONSTRAINT "friendship_requester_id_fk" FOREIGN KEY ("requesterId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_friendship" ADD CONSTRAINT "friendship_addressee_id_fk" FOREIGN KEY ("addresseeId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "friendship_pair_unique" ON "uil_friendship" USING btree (least("requesterId", "addresseeId"),greatest("requesterId", "addresseeId"));--> statement-breakpoint
CREATE INDEX "friendship_addressee_idx" ON "uil_friendship" USING btree ("addresseeId","status");--> statement-breakpoint
CREATE INDEX "friendship_requester_idx" ON "uil_friendship" USING btree ("requesterId","requestedAt");