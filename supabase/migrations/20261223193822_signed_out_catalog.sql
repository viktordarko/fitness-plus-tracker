SET local check_function_bodies = off;

ALTER POLICY "modalities: read" ON "public"."modalities" TO "anon", "authenticated";

ALTER POLICY "people: read" ON "public"."people" TO "anon", "authenticated";

ALTER POLICY "program_episodes: read" ON "public"."program_episodes" TO "anon", "authenticated";

ALTER POLICY "programs: read" ON "public"."programs" TO "anon", "authenticated";

ALTER POLICY "tags: read" ON "public"."tags" TO "anon", "authenticated";

ALTER POLICY "workout_tags: read" ON "public"."workout_tags" TO "anon", "authenticated";

ALTER POLICY "workouts: read" ON "public"."workouts" TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."count_workouts"(jsonb) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."count_workouts"(jsonb) TO "anon";

REVOKE ALL ON FUNCTION "public"."filter_options"() FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."filter_options"() TO "anon";

REVOKE ALL ON FUNCTION "public"."filter_workouts"(jsonb) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."filter_workouts"(jsonb) TO "anon";

REVOKE ALL ON FUNCTION "public"."search_workouts"(jsonb, date, uuid, integer) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."search_workouts"(jsonb, date, uuid, integer) TO "anon";

REVOKE ALL ON FUNCTION "public"."stats_completion"(text, jsonb) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."stats_completion"(text, jsonb) TO "anon";

REVOKE ALL ON FUNCTION "public"."stats_missing"(jsonb) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."stats_missing"(jsonb) TO "anon";

REVOKE ALL ON FUNCTION "public"."stats_release_weeks"(date, date, jsonb) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."stats_release_weeks"(date, date, jsonb) TO "anon";

REVOKE ALL ON FUNCTION "public"."stats_summary"(date) FROM "anon";

GRANT EXECUTE ON FUNCTION "public"."stats_summary"(date) TO "anon";

REVOKE ALL ON TABLE "public"."modalities" FROM "anon";

GRANT SELECT ON TABLE "public"."modalities" TO "anon";

REVOKE ALL ON TABLE "public"."people" FROM "anon";

GRANT SELECT ON TABLE "public"."people" TO "anon";

REVOKE ALL ON TABLE "public"."program_episodes" FROM "anon";

GRANT SELECT ON TABLE "public"."program_episodes" TO "anon";

REVOKE ALL ON TABLE "public"."programs" FROM "anon";

GRANT SELECT ON TABLE "public"."programs" TO "anon";

REVOKE ALL ON TABLE "public"."tags" FROM "anon";

GRANT SELECT ON TABLE "public"."tags" TO "anon";

REVOKE ALL ("difficulty") ON TABLE "public"."user_workouts" FROM "anon";

GRANT SELECT ("difficulty") ON TABLE "public"."user_workouts" TO "anon";

REVOKE ALL ("done_on") ON TABLE "public"."user_workouts" FROM "anon";

GRANT SELECT ("done_on") ON TABLE "public"."user_workouts" TO "anon";

REVOKE ALL ("is_done") ON TABLE "public"."user_workouts" FROM "anon";

GRANT SELECT ("is_done") ON TABLE "public"."user_workouts" TO "anon";

REVOKE ALL ("thumb") ON TABLE "public"."user_workouts" FROM "anon";

GRANT SELECT ("thumb") ON TABLE "public"."user_workouts" TO "anon";

REVOKE ALL ("user_id") ON TABLE "public"."user_workouts" FROM "anon";

GRANT SELECT ("user_id") ON TABLE "public"."user_workouts" TO "anon";

REVOKE ALL ("workout_id") ON TABLE "public"."user_workouts" FROM "anon";

GRANT SELECT ("workout_id") ON TABLE "public"."user_workouts" TO "anon";

REVOKE ALL ("user_id") ON TABLE "public"."workout_notes" FROM "anon";

GRANT SELECT ("user_id") ON TABLE "public"."workout_notes" TO "anon";

REVOKE ALL ("workout_id") ON TABLE "public"."workout_notes" FROM "anon";

GRANT SELECT ("workout_id") ON TABLE "public"."workout_notes" TO "anon";

REVOKE ALL ON TABLE "public"."workout_tags" FROM "anon";

GRANT SELECT ON TABLE "public"."workout_tags" TO "anon";

REVOKE ALL ON TABLE "public"."workouts" FROM "anon";

GRANT SELECT ON TABLE "public"."workouts" TO "anon";
