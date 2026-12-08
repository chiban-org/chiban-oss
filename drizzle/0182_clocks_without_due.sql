ALTER TABLE "clocks" ALTER COLUMN "length_value" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clocks" ALTER COLUMN "computed_due" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clocks" ALTER COLUMN "current_due" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "target_due" date;--> statement-breakpoint
ALTER TABLE "clocks" ADD CONSTRAINT "clocks_due_shape_check" CHECK (("clocks"."computed_due" is null) = ("clocks"."current_due" is null) and (("clocks"."length_unit" = 'none') = ("clocks"."current_due" is null)) and ("clocks"."length_value" is null) = ("clocks"."length_unit" in ('none', 'stated_date')));