CREATE TABLE "notice_set_members" (
	"notice_set_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	CONSTRAINT "notice_set_members_notice_set_id_application_id_pk" PRIMARY KEY("notice_set_id","application_id")
);
--> statement-breakpoint
ALTER TABLE "notice_set_members" ADD CONSTRAINT "notice_set_members_notice_set_id_notice_sets_id_fk" FOREIGN KEY ("notice_set_id") REFERENCES "public"."notice_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_set_members" ADD CONSTRAINT "notice_set_members_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO notice_set_members (notice_set_id, application_id) SELECT DISTINCT ns.id, cl.to_id FROM notice_sets ns JOIN case_links cl ON cl.from_kind = 'project_case' AND cl.from_id = ns.owner_case_id AND cl.to_kind = 'application' AND cl.created_at <= ns.created_at WHERE ns.owner_case_kind = 'project_case' AND ns.inherited_from IS NULL;
